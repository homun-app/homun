import { afterAll, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../test-tmp'
import { createAgent, db, setDataDir, setSetting, updateAgent } from '../../main/store/db'
import { runGroupTurnJob } from '../group-runner'
import { scheduleTurnsForMessage, createGroup, addGroupMessage, addGroupMember, removeGroupMember, groupMemberIds, groupMessages } from '../../main/store/groups'
import { missionCommand, teamMissions } from '../../main/store/missions'
import { currentMission, inMission, missionDispatchBlocked } from '../../main/store/mission-context'
import { enqueueJob } from '../../main/store/jobs'
import { openSubagentsOf, insertSubagent, getSubagent, newSubagentId, newSubagentBatchId } from '../../main/store/subagents'
import { summarizeWithLlm } from '../../main/agent/compaction'
import { JobWorker } from '../worker'
import { makeJobRunner } from '../run-job'
import { sealTurnBatch } from '../subagent-ops'
import { runMissionDelegate } from '../mission-delegate'
import { llmStream } from '../../main/agent/llm'
import { teamModelsKey } from '../../shared/team-models'

const local = { id:'homun-local', name:'Local', enabled:true, kind:'homun-local' as const }
const fake = { id:'offline', name:'Offline',baseUrl:'http://127.0.0.1:9',apiKey:'', enabled:true, kind:'openai' as const }
const model = 'qwen3.5-4b'
const reply = vi.hoisted(() => vi.fn(async () => ({
  text:'Local finding', finishReason:'stop', toolCalls:[], usage:{ input: 5, output: 1, costUsd:0 }
})))
vi.mock('../local-model', async original => ({
  ...await original<typeof import('../local-model')>(),
  localModelInstalledPathOf: () => 'fixture', ensureLocalTurnProvider: async (p: unknown) => p
}))
vi.mock('../../main/agent/llm', async original => ({
  ...await original<typeof import('../../main/agent/llm')>(),
  llmStream: vi.fn((_provider, _model, _messages, tools) => ({
    drain: reply,
    async *[Symbol.asyncIterator]() {
      yield { textDelta: 'Summary', finishReason:'stop', usage:{ input: 5, output: 1, cacheRead:2,
        costUsd: tools.length ? null : 0.125 } }
    }
  }))
}))

const dir = mkdtempSync(join(TEST_TMP_BASE,'sandbot-consuntivo-'))
setDataDir(dir)
afterAll(() => { db().close(); rmSync(dir,{recursive:true,force:true}) })

function fixture(withPeer = false) {
  setSetting('providers',[local,fake])
  const lead = createAgent('Ada','Lead')
  const member = createAgent('Max','Private role')
  updateAgent(lead.id,{providerId:'offline',model:'fixture'})
  updateAgent(member.id,{providerId:local.id, model})
  const {id} = createGroup('Studio','',lead.id,[],lead.id)
  addGroupMember(id, member.id)
  if (withPeer) {
    const peer = createAgent('Peer','Secondary')
    updateAgent(peer.id,{providerId:local.id, model})
    addGroupMember(id,peer.id)
  }
  const root = missionCommand(id,{ action:'start', objective:'Private brief', criteria:['Review'] })
  const info = () => teamMissions(id).get(root)!
  const post = (text:string, summary=false) => addGroupMessage({groupId:id,rootId:root,authorKind:'agent',
    authorId:lead.id,authorName:'Ada',text,summary,depth:1})
  return {id, root, lead, member, info, post, close() {
    db().prepare("UPDATE jobs SET status='done' WHERE json_extract(payload_json,'$.missionId')=?").run(root)
  }}
}

it('limits list_agents to the current mission and rechecks membership on every call', async () => {
  const { id, root, lead, member, close } = fixture()
  try {
    const { listAgentsTool } = await import('../../main/agent/tools/agents')
    const list = (agent = lead.id) => listAgentsTool(agent, 'list_agents', {}, {}).then(r => r.output)
    const late = createAgent('LateJoiner', 'Private description')
    addGroupMember(id, late.id)
    createGroup('OtherProject', '', lead.id, [], lead.id)
    expect(await list()).toContain('OtherProject')
    expect(await list()).toContain('LateJoiner')
    await inMission(root, async () => {
      const first = await list()
      expect(first).toContain('Studio')
      expect(first).toContain('Max')
      expect(first).not.toContain('OtherProject')
      expect(first).not.toContain('LateJoiner')
      expect(await list(late.id)).not.toContain('Max')
      db().prepare('UPDATE agents SET archived_at = ? WHERE id = ?').run(Date.now(), member.id)
      expect(await list()).not.toContain('Max')
      expect(await list(member.id)).not.toContain('Studio')
      db().prepare('UPDATE agents SET archived_at = NULL WHERE id = ?').run(member.id)
      removeGroupMember(id, member.id)
      addGroupMember(id, member.id)
      expect(await list()).not.toContain('Max')
    })
    expect(await inMission(-1, () => list())).not.toContain('OtherProject')
  } finally { close() }
})

it.each([[null, 615], [615, null], [615, 616]] as const)(
  'keeps child results and controls in their originating scope (%s vs %s)', async (owner, other) => {
    const { runSubagentTool } = await import('../../main/agent/turn/turn-helpers')
    const parent = createAgent('Owner', '')
    const id = newSubagentId()
    const batchId = newSubagentBatchId()
    const now = Date.now()
    const tool = (scope: number | null, name: string) => inMission(scope ?? undefined, () =>
      runSubagentTool(parent.id, { name }, { id, text: 'Follow up' }, {
        emit: () => {}, inGroupTurn: scope !== null, inSubagent: false, untrustedTurn: false,
        automatic: false, spawnsInTurn: 0, batchIdOf: newSubagentBatchId
      }))
    inMission(owner ?? undefined, () => insertSubagent(db(), {
      id, parentId: parent.id, parentTaskId: null, batchId, title: 'Private child', brief: 'Details',
      createdAt: now, deadlineAt: now + 60000
    }))
    try {
      expect(openSubagentsOf(db(), parent.id)).toBe(1)
      expect(openSubagentsOf(db(), parent.id, owner)).toBe(1)
      expect.soft(openSubagentsOf(db(), parent.id, other)).toBe(0)
      expect.soft((await tool(other, 'stop_subagent')).output).toContain('Subagent not found')
      expect.soft(getSubagent(db(), id)?.status).toBe('queued')
      db().prepare("UPDATE subagents SET status='done',summary='private-result-615' WHERE id=?").run(id)
      expect((await tool(owner, 'check_subagent')).output).toContain('private-result-615')
      expect.soft((await tool(other, 'check_subagent')).output).toContain('Subagent not found')
      expect.soft((await tool(other, 'message_subagent')).output).toContain('Subagent not found')
      expect(getSubagent(db(), id)?.status).toBe('done')
      db().prepare("UPDATE subagents SET status='stopped-loop' WHERE id=?").run(id)
      expect((await tool(owner, 'check_subagent')).output).toContain('private-result-615')
      expect((await tool(owner, 'message_subagent')).output).toContain('does not reopen')
      expect(db().prepare('SELECT id FROM jobs WHERE agent_id=?').get(id)).toBeUndefined()
    } finally {
      db().prepare('DELETE FROM jobs WHERE agent_id=?').run(id)
      db().prepare('DELETE FROM subagents WHERE id=?').run(id)
    }
  }
)

it('links compaction, a real queued child, recovery and local inspection once across wake-up', async () => {
  const {id,root,lead,info,post,close} = fixture()
  try {
    const child = createAgent('Child','',{ id:newSubagentId(), parentId:lead.id })
    updateAgent(child.id,{providerId:fake.id,model:'fixture'})
    const batchId = newSubagentBatchId()
    const real = makeJobRunner(db())
    // Fixed clock: jobs queued in real time during a slow run must still be due.
    const now = Date.now()+30_000
    const worker = new JobWorker(db(),{now:()=>now,runJob:async (job,emit)=>{
      expect(currentMission()).toBe(root)
      if (job.kind==='group-turn') {
        await summarizeWithLlm(fake, 'fixture', 'digest', t=>t, lead.id)
        insertSubagent(db(),{id:child.id, parentId:lead.id, parentTaskId:null, batchId, title:'Check',
          brief:'Summarize', deadlineAt:now+60000, createdAt:now})
        enqueueJob(db(),{kind:'subagent-run',agentId:child.id,now,runAt:now,payload:{subagentId:child.id,first:true}})
        sealTurnBatch(db(),batchId,emit)
      } else if (job.kind==='user-message') {
        expect(job.payload.initiator).toBe('SUBAGENTS_DONE')
        post('Proof',true)
      } else await real(job,emit)
    }},()=>{})
    const run = async () => {worker.tick();await worker.drain()}
    await run()
    await run()
    await run()
    expect(getSubagent(db(),child.id)?.status).toBe('done')
    expect(info().state).toBe('review')
    reply.mockResolvedValueOnce({ text:'[{"criterion":0,"status":"supported","evidence":"Proof","reason":"Present"}]',
      finishReason:'stop', toolCalls:[], usage:{input:10,output:1,costUsd:0} })
    missionCommand(id,{action:'inspect',root,version:info().version})
    await run()
    await run()
    expect(info().charges.map(c=>c.source)).toEqual(['compaction','subagent','wake','mission-quality'])
    expect(info()).toMatchObject({state:'review',calls:4,cost:0.125,unknown:2,quality:{mode:'model'}})
    expect(info().charges[0]).toMatchObject({cacheRead:2,agent:lead.id})
    expect(currentMission()).toBeUndefined()
    missionCommand(id,{action:'approve',root,version:info().version,checked:[true]})
    expect(info().calls).toBe(4)
  } finally { close() }
})

it('only shares the addressed assignment once and cannot delegate another action', async () => {
  const {id,root,member,info,post,close} = fixture()
  try {
    vi.mocked(llmStream).mockClear()
    const message = post('@Max check the total').id
    const run = () => inMission(root,()=>runMissionDelegate(member.id,{root,group:id,message,expires:Date.now()+5000}))
    await Promise.all([run(),run()])
    expect(llmStream).toHaveBeenCalledOnce()
    expect(llmStream).toHaveBeenCalledWith(expect.objectContaining({kind:'homun-local'}),model,
      [expect.objectContaining({role:'system'}),{role:'user',content:'@Max check the total'}],[],expect.any(AbortSignal),{maxRetries:0,direct:true})
    expect(info()).toMatchObject({calls:1,cost:0,delegations:[{status:'delivered',message}]})
    expect(groupMessages(id).at(-1)).toMatchObject({text:'Local finding',summary:0,root_id:root})
    for (const name of ['send_to_agent','create_task','message_subagent','spawn_subagent']) expect(missionDispatchBlocked(name)).toBe(true)
  } finally { close() }
})

it.each(['expired','revoked','cloud','oversize','late'])('rejects %s assignments without publishing', async reason => {
  const {id,root,member,info,post,close} = fixture()
  try {
    vi.mocked(llmStream).mockClear()
    const message = post(reason === 'oversize' ? 'x'.repeat(4001) : '@Max check').id
    if (reason==='revoked') removeGroupMember(id,member.id)
    if (reason==='cloud') updateAgent(member.id,{providerId:fake.id,model:'fixture'})
    if (reason==='late') reply.mockImplementationOnce(async () => {
      removeGroupMember(id,member.id)
      return {text:'Stale',finishReason:'stop',toolCalls:[],usage:{input:1,output:1,costUsd:0}}
    })
    await inMission(root,()=>runMissionDelegate(member.id,{root,group:id,message,expires:Date.now()+(reason==='expired' ? -1 : 5000)}))
    expect(llmStream).toHaveBeenCalledTimes(reason==='late' ? 1 : 0)
    expect(info().delegations[0].status).toBe(reason==='expired' ? 'expired' : 'denied')
    expect(groupMessages(id).at(-1)?.id).toBe(message)
  } finally { close() }
})

it('tells the coordinator to finish alone when no specialist can answer, and names only those who can', async () => {
  const opened = async (ready: boolean[]) => {
    const { root, lead, close, id } = fixture(true)
    let opening = ''
    const name = (m: string) => String(db().prepare('SELECT name FROM agents WHERE id=?').get(m)!.name)
    const others = groupMemberIds(id).filter(m => m !== lead.id).sort((x, y) => name(x).localeCompare(name(y)))
    others.forEach((m, i) => { if (!ready[i]) updateAgent(m, { providerId: 'offline', model: 'fixture' }) })
    try {
      const worker = new JobWorker(db(), { now: Date.now, runJob: async (job, emit) => {
        await runGroupTurnJob(db(), { now: Date.now, interrupt: () => {}, armTimeout: () => () => {},
          runTurn: async (_, text) => { if (job.agent_id === lead.id) opening ||= text } }, job, emit)
      } }, () => {})
      worker.tick(); await worker.drain()
      expect(opening).toContain('Private brief')
      return opening
    } finally { close(); db().prepare("UPDATE team_missions SET state='cancelled' WHERE root=?").run(root) }
  }
  const alone = await opened([false, false])
  expect(alone).toContain('"specialistTurnsAllowed":false')
  expect(alone).toMatch(/complete the draft yourself/)
  const one = await opened([true, false])
  expect(one).toContain('"specialistTurnsAllowed":true')
  expect(one).toContain('"unavailableSpecialists":["Peer"]')
  expect(await opened([true, true])).not.toContain('"unavailableSpecialists"')
})

it('asks the coordinator to finish when every addressed specialist fails and nobody can replace them', async () => {
  const { lead, info, post, close } = fixture(true)
  try {
    const real = makeJobRunner(db())
    reply.mockRejectedValueOnce(Error('private diagnostic')).mockRejectedValueOnce(Error('private diagnostic'))
    const closings: string[] = []
    const worker = new JobWorker(db(), { now: Date.now, runJob: async (job, emit) => {
      if (job.agent_id !== lead.id) return real(job, emit)
      await runGroupTurnJob(db(), { now: Date.now, interrupt: () => {}, armTimeout: () => () => {},
        runTurn: async (_, opening) => {
          if (!job.payload.closing) scheduleTurnsForMessage(post('@Max @Peer verify'), emit)
          else { closings.push(opening); post('Done alone', true) }
        } }, job, emit)
    } }, () => {})
    for (let i = 0; i < 5; i++) { worker.tick(); await worker.drain() }
    expect(closings).toHaveLength(1)
    expect(closings[0]).toContain('"unreturnedSpecialists":2')
    expect(info()).toMatchObject({ state: 'review', result: 'Done alone' })
  } finally { close() }
})

it('gives a new mission the corrections the user made to earlier ones of the same team, and no other team', async () => {
  const { id, root, lead, info, post, close } = fixture()
  const opened = async (group: number, mission: number) => {
    let opening = ''
    const worker = new JobWorker(db(), { now: Date.now, runJob: async (job, emit) => {
      await runGroupTurnJob(db(), { now: Date.now, interrupt: () => {}, armTimeout: () => () => {},
        runTurn: async (_, text) => { if (job.payload.missionId === mission) opening ||= text } }, job, emit)
    } }, () => {})
    worker.tick(); await worker.drain()
    return opening
  }
  try {
    expect(await opened(id, root)).not.toContain('"earlierCorrections"')
    post('First draft', true)
    const revised = missionCommand(id, { action: 'revise', root, version: info().version, feedback: 'Amounts always exclude VAT' })
    const correcting = await opened(id, revised)
    expect(correcting).toContain('"correction":"Amounts always exclude VAT"')
    expect(correcting).not.toContain('"earlierCorrections"')
    db().prepare("UPDATE jobs SET status='done' WHERE json_extract(payload_json,'$.missionId')=?").run(revised)
    const next = missionCommand(id, { action: 'start', objective: 'Another quote', criteria: ['Review'] })
    expect(await opened(id, next)).toContain('"earlierCorrections":["Amounts always exclude VAT"]')
    const other = createGroup('Elsewhere', '', lead.id, [], lead.id)
    const elsewhere = missionCommand(other.id, { action: 'start', objective: 'Unrelated', criteria: ['Review'] })
    const text = await opened(other.id, elsewhere)
    expect(text).toContain('Unrelated')
    expect(text).not.toContain('exclude VAT')
  } finally {
    close(); db().prepare("UPDATE jobs SET status='done' WHERE kind='group-turn'").run()
  }
})

it('returns the local reply to exactly one closing coordinator turn', async () => {
  const {root,member,lead,info,post,close} = fixture()
  const apps = vi.spyOn(await import('../../main/mcp'), 'appsForAgent').mockResolvedValue(['PRIVATE_PEER_APP'])
  try {
    const real = makeJobRunner(db())
    const ran: string[] = []
    const worker = new JobWorker(db(),{ now:Date.now, runJob:async (job,emit) => {
      ran.push(job.agent_id)
      if (job.agent_id === member.id) return real(job,emit)
      await runGroupTurnJob(db(),{
        now:Date.now, interrupt:()=>{}, armTimeout:()=>()=>{},
        runTurn:async (_,opening) => {
          if (!job.payload.closing) scheduleTurnsForMessage(post('@Max verify'),emit)
          else {
            expect(opening).toContain('Local finding')
            expect(opening).not.toContain('"unreturnedSpecialists":')
            post('Verified',true)
          }
        }
      },job,emit)
    }},()=>{})
    for (let i=0;i<4;i++) { worker.tick(); await worker.drain() }
    expect(ran).toEqual([lead.id,member.id,lead.id])
    expect(apps).not.toHaveBeenCalled()
    expect(info()).toMatchObject({root,calls:1,charges:[{source:'mission-delegate'}],state:'review',result:'Verified'})
  } finally { apps.mockRestore(); close() }
})

it.each([false,true])('keeps failure private and reports the gap when another specialist replied (%s)', async partial => {
  const {lead,info,post,close} = fixture(partial)
  try {
    const real = makeJobRunner(db())
    reply.mockRejectedValueOnce(Error('private diagnostic'))
    const worker = new JobWorker(db(),{now:Date.now, runJob:async (job, emit) => {
      if (job.agent_id !== lead.id) return real(job,emit)
      await runGroupTurnJob(db(),{
        now:Date.now, interrupt:()=>{}, armTimeout:()=>()=>{},
        runTurn:async (_,opening) => {
          if (!job.payload.closing) scheduleTurnsForMessage(post(partial ? '@Max @Peer verify' : '@Max verify'),emit)
          else {
            expect(opening).toContain('"unreturnedSpecialists":1')
            expect(opening).not.toContain('private diagnostic')
            post('Not verified',true)
          }
        }
      },job,emit)
    }},()=>{})
    for (let i=0;i<4;i++) { worker.tick(); await worker.drain() }
    expect(info().delegations.map(d=>d.status).sort()).toEqual(partial ? ['delivered','failed'] : ['failed'])
    // With nobody else to ask, the coordinator closes with the gap in view instead of leaving nothing.
    expect(info()).toMatchObject({calls:partial?2:1,state:'review',result:'Not verified'})
  } finally { close() }
})

it('counts an interrupted call once and never repeats a reserved assignment', async () => {
  const {root,id,member,post,info,close} = fixture()
  try {
    const message = post('@Max check').id
    reply.mockRejectedValueOnce(Error('interrupted'))
    const run = () => inMission(root,()=>runMissionDelegate(member.id,{root,group:id,message,expires:Date.now()+5000}))
    await run()
    await run()
    expect(info()).toMatchObject({calls:1,unknown:1,cost:null,delegations:[{status:'failed'}]})
  } finally { close() }
})

const squadWorker = (lead: string, post: (text: string, summary?: boolean) => { id: number }, closings: string[], now = Date.now, emit: (e: { type: string }) => void = () => {}) => {
  const real = makeJobRunner(db())
  return new JobWorker(db(), { now, runJob: async (job, emit) => {
    if (job.agent_id !== lead) return real(job, emit)
    await runGroupTurnJob(db(), { now, interrupt: () => {}, armTimeout: () => () => {},
      runTurn: async (_, opening) => {
        if (!job.payload.closing) scheduleTurnsForMessage(post('@Max verify') as never, emit)
        else { closings.push(opening); post('Report', true) }
      } }, job, emit)
  } }, emit)
}

it('stops a specialist at once on pause and lets the same assignment finish after resuming', async () => {
  const { id, root, lead, post, info, close } = fixture()
  const closings: string[] = []
  try {
    const worker = squadWorker(lead.id, post, closings)
    worker.tick(); await worker.drain()
    vi.mocked(llmStream).mockClear()
    // The call only ends when it is aborted, like a model still generating.
    reply.mockImplementationOnce(() => new Promise((_, reject) => {
      const signal = vi.mocked(llmStream).mock.calls.at(-1)![4] as AbortSignal
      signal.addEventListener('abort', () => reject(signal.reason))
    }))
    worker.tick()
    await vi.waitFor(() => expect(llmStream).toHaveBeenCalledOnce())
    const paused = Date.now()
    missionCommand(id, { action: 'pause', root })
    await worker.drain()
    expect(Date.now() - paused).toBeLessThan(1500)
    expect(info()).toMatchObject({ state: 'paused', delegations: [{ status: 'pending' }] })
    for (let i = 0; i < 3; i++) { worker.tick(); await worker.drain() }
    expect(llmStream).toHaveBeenCalledOnce()
    expect(closings).toHaveLength(0)
    missionCommand(id, { action: 'resume', root })
    for (let i = 0; i < 4; i++) { worker.tick(); await worker.drain() }
    expect(info()).toMatchObject({ state: 'review', delegations: [{ status: 'delivered' }] })
    expect(groupMessages(id).filter(m => m.root_id === root && m.text === 'Local finding')).toHaveLength(1)
    expect(closings).toHaveLength(1)
  } finally { close() }
})

it.each([true, false])('on pause cuts the coordinator short only when its message is already out (%s)', async posted => {
  const { id, root, lead, post, info, close } = fixture()
  const interrupt = vi.fn()
  try {
    let end = () => {}
    const running = new Promise<void>(resolve => { end = resolve })
    interrupt.mockImplementation(() => end())
    const worker = new JobWorker(db(), { now: Date.now, runJob: async (job, emit) => {
      await runGroupTurnJob(db(), { now: Date.now, interrupt, armTimeout: () => () => {},
        runTurn: async () => {
          if (posted) scheduleTurnsForMessage(post('@Max verify') as never, emit)
          await running
        } }, job, emit)
    } }, () => {})
    worker.tick()
    missionCommand(id, { action: 'pause', root })
    await new Promise(r => setTimeout(r, 500))
    expect(interrupt.mock.calls).toEqual(posted ? [[lead.id]] : [])
    end()
    await worker.drain()
    expect(info().state).toBe('paused')
    const turn = db().prepare('SELECT outcome FROM group_turns WHERE group_id=? AND member_id=?').get(id, lead.id)
    expect(turn?.outcome).toBe(posted ? 'SENT' : 'PASS')
  } finally { close() }
})

it('gives a specialist full time again when the pause lasted longer than its assignment', async () => {
  const { id, root, lead, post, info, close } = fixture()
  try {
    const worker = squadWorker(lead.id, post, [])
    worker.tick(); await worker.drain()
    missionCommand(id, { action: 'pause', root })
    db().prepare("UPDATE jobs SET created_at=created_at-600000 WHERE status='queued' AND json_extract(payload_json,'$.missionId')=?").run(root)
    missionCommand(id, { action: 'resume', root })
    for (let i = 0; i < 4; i++) { worker.tick(); await worker.drain() }
    expect(info().delegations).toMatchObject([{ status: 'delivered' }])
  } finally { close() }
})

const paid = { id: 'cloud', name: 'Cloud', baseUrl: 'https://cloud.example/v1', apiKey: 'k', enabled: true, kind: 'openai-compatible' as const }
const strong = { providerId: 'cloud', model: 'strong' }

/** One specialist whose bot approves `strong`, at a price per million tokens. */
function ladder(cap: number, price: number | null, routes = [strong]) {
  const f = fixture()
  setSetting('providers', [local, fake, paid])
  setSetting('providers.modelPrices', price === null ? {} : { cloud: { strong: { input: price, output: price } } })
  setSetting(teamModelsKey(f.member.id), { routes, cap })
  vi.mocked(llmStream).mockClear()
  const closings: string[] = []
  const events: { type: string }[] = []
  const worker = squadWorker(f.lead.id, f.post, closings, Date.now, e => events.push(e))
  const run = async (n = 4) => { for (let i = 0; i < n; i++) { worker.tick(); await worker.drain() } }
  const used = () => vi.mocked(llmStream).mock.calls.filter(c => c[1] === model || c[1] === 'strong').map(c => c[1])
  return { ...f, closings, events, run, used }
}

it('climbs to an approved model only after the local one fails, and records why and how much', async () => {
  const { member, info, run, used, closings, close } = ladder(0.2, 1)
  try {
    reply.mockRejectedValueOnce(Error('private diagnostic'))
      .mockResolvedValueOnce({ text: 'Cloud finding', finishReason: 'stop', toolCalls: [], usage: { input: 5, output: 1, costUsd: 0.01 } })
    await run()
    expect(used()).toEqual([model, 'strong'])
    expect(info().delegations).toMatchObject([{ status: 'delivered' }])
    expect(info().escalations).toMatchObject([{ member: member.id, ...strong, reason: 'failed', status: 'used', cost: 0.01 }])
    // The output is bounded, so the amount announced before the call is a real maximum.
    const call = vi.mocked(llmStream).mock.calls.find(c => c[1] === 'strong')!
    expect(call[5]).toMatchObject({ maxRetries: 0, limits: { maxTokens: 8192 } })
    expect(closings).toHaveLength(1)
  } finally { close() }
})

it.each([[0.35, [model]], [0.75, [model, 'strong']]])('with a limit of %s dollars written by the person, it goes on or stops and asks', async (cap, expected) => {
  // 8192 tokens at 50 dollars per million: about 0.41
  const { info, run, used, close } = ladder(cap, 50)
  try {
    reply.mockRejectedValueOnce(Error('x'))
      .mockResolvedValueOnce({ text: 'Cloud finding', finishReason: 'stop', toolCalls: [], usage: { input: 5, output: 1, costUsd: 0.01 } })
    await run()
    expect(used()).toEqual(expected)
    expect(info().escalations).toMatchObject([{ ...strong, status: expected.length > 1 ? 'used' : 'asked' }])
    // the assignment waits for the answer, it is not given up
    expect(info().delegations).toMatchObject([{ status: expected.length > 1 ? 'delivered' : 'pending' }])
  } finally { reply.mockReset(); close() }
})

it('asks before a remote model listed as free: the text still leaves the Mac', async () => {
  const { info, run, used, close } = ladder(0, 0)
  try {
    reply.mockRejectedValueOnce(Error('x'))
    await run()
    expect(used()).toEqual([model])
    expect(info().escalations).toMatchObject([{ status: 'asked', estimate: 0 }])
  } finally { close() }
})

it('gives the local model its own time even when the assignment waited in the queue', async () => {
  const { info, run, used, close } = ladder(0.2, 1)
  try {
    await run(1)
    db().prepare("UPDATE jobs SET created_at=created_at-600000 WHERE status='queued'").run()
    await run()
    expect(used()).toEqual([model])
    expect(info().escalations).toEqual([])
  } finally { close() }
})

it('withdraws the question when the specialist leaves or the mission is cancelled', async () => {
  const f = ladder(0, 1)
  try {
    reply.mockRejectedValueOnce(Error('x'))
    await f.run()
    missionCommand(f.id, { action: 'cancel', root: f.root })
    expect(f.info().escalations).toEqual([])
  } finally { f.close() }
  const g = ladder(0, 1)
  try {
    reply.mockRejectedValueOnce(Error('x'))
    await g.run()
    db().prepare("UPDATE mission_delegations SET status='denied' WHERE root=?").run(g.root)
    expect(g.info().escalations).toEqual([])
    expect(() => missionCommand(g.id, { action: 'escalate', root: g.root, member: g.member.id, ...strong, allow: true })).toThrow()
  } finally { g.close() }
})

it('stops a paid call at once when the bot is archived', async () => {
  const { member, info, run, close } = ladder(0.2, 1)
  try {
    let signal: AbortSignal | undefined
    reply.mockRejectedValueOnce(Error('x')).mockImplementationOnce(() => new Promise((_, reject) => {
      signal = vi.mocked(llmStream).mock.calls.at(-1)![4]
      signal.addEventListener('abort', () => reject(Error('aborted')))
      db().prepare('UPDATE agents SET archived_at=? WHERE id=?').run(Date.now(), member.id)
    }))
    await run()
    expect(signal!.aborted).toBe(true)
    expect(info().delegations).toMatchObject([{ status: 'denied' }])
  } finally { close() }
})

it('says the local model is unavailable instead of blaming its answer', async () => {
  const { info, run, used, close } = ladder(0.2, 1)
  try {
    setSetting('providers', [fake, paid])
    await run()
    expect(used()).toEqual(['strong'])
    expect(info().escalations).toMatchObject([{ reason: 'unavailable', status: 'used' }])
  } finally { close() }
})

it('stays on the local model when it answers, and never uses a model that was not approved', async () => {
  const fine = ladder(0.2, 1)
  try {
    await fine.run()
    expect(fine.used()).toEqual([model])
    expect(fine.info().escalations).toEqual([])
  } finally { fine.close() }
  const closed = ladder(0.2, 1, [])
  try {
    reply.mockRejectedValueOnce(Error('x'))
    await closed.run()
    expect(closed.used()).toEqual([model])
    expect(closed.info().delegations).toMatchObject([{ status: 'failed' }])
  } finally { closed.close() }
})

it('climbs when the arithmetic of the local answer is wrong', async () => {
  const { info, run, used, id, close } = ladder(0.2, 1)
  try {
    reply.mockResolvedValueOnce({ text: '500 × 3,20 € = 1.500,00 €', finishReason: 'stop', toolCalls: [], usage: { input: 5, output: 1, costUsd: 0 } })
      .mockResolvedValueOnce({ text: '500 × 3,20 € = 1.600,00 €', finishReason: 'stop', toolCalls: [], usage: { input: 5, output: 1, costUsd: 0.01 } })
    await run()
    expect(used()).toEqual([model, 'strong'])
    expect(info().escalations).toMatchObject([{ reason: 'check' }])
    expect(groupMessages(id).some(m => m.text.includes('1.500'))).toBe(false)
  } finally { close() }
})

it.each([['always ask', 0, 1], ['over the limit', 0.1, 100], ['unknown price', 0.5, null]] as const)(
  'asks before paying (%s): nothing leaves until the user allows it', async (_, cap, price) => {
    const { id, root, member, info, run, used, closings, events, close } = ladder(cap, price)
    try {
      reply.mockRejectedValueOnce(Error('x'))
      await run()
      expect(used()).toEqual([model])
      expect(info()).toMatchObject({ state: 'working', escalations: [{ status: 'asked', reason: 'failed' }] })
      expect(events.filter(e => e.type === 'agent-notify')).toMatchObject([{ kind: 'needs-input', openGroupId: id, preview: expect.stringContaining('strong') }])
      expect(closings).toHaveLength(0)
      missionCommand(id, { action: 'escalate', root, member: member.id, ...strong, allow: true })
      expect(() => missionCommand(id, { action: 'escalate', root, member: member.id, ...strong, allow: true })).toThrow()
      await run()
      expect(used()).toEqual([model, 'strong'])
      expect(info()).toMatchObject({ state: 'review', delegations: [{ status: 'delivered' }], escalations: [{ status: 'used' }] })
    } finally { close() }
  })

it('goes on without the specialist when the user refuses the paid model', async () => {
  const { id, root, member, info, run, used, closings, close } = ladder(0, 1)
  try {
    reply.mockRejectedValueOnce(Error('x'))
    await run()
    missionCommand(id, { action: 'escalate', root, member: member.id, ...strong, allow: false })
    await run()
    expect(used()).toEqual([model])
    expect(info()).toMatchObject({ delegations: [{ status: 'failed' }], escalations: [{ status: 'denied' }] })
    expect(closings).toHaveLength(1)
  } finally { close() }
})

it('does not use a model whose approval was removed while the question was open', async () => {
  const { id, root, member, info, run, used, close } = ladder(0, 1)
  try {
    reply.mockRejectedValueOnce(Error('x'))
    await run()
    setSetting(teamModelsKey(member.id), { routes: [], cap: 0 })
    missionCommand(id, { action: 'escalate', root, member: member.id, ...strong, allow: true })
    await run()
    expect(used()).toEqual([model])
    expect(info().delegations).toMatchObject([{ status: 'failed' }])
  } finally { close() }
})

it('asks again for a reply that a crash cut off, and publishes it once', async () => {
  const { id, root, member, post, info, close } = fixture()
  try {
    vi.mocked(llmStream).mockClear()
    const message = post('@Max check').id
    db().prepare("INSERT INTO mission_delegations(root,member,message,expires,status) VALUES(?,?,?,?,'pending')")
      .run(root, member.id, message, Date.now() - 1000)
    const run = () => inMission(root, () => runMissionDelegate(member.id, { root, group: id, message, expires: Date.now() - 1000 }))
    await run()
    await run()
    expect(llmStream).toHaveBeenCalledOnce()
    expect(info().delegations).toMatchObject([{ status: 'delivered' }])
    expect(groupMessages(id).filter(m => m.root_id === root && m.text === 'Local finding')).toHaveLength(1)
  } finally { close() }
})

it('records an interrupted local action review as one unpriced call without losing scope', async () => {
  const { root, info, close } = fixture()
  try {
    const { reviewWithConfiguredModel } = await import('../../main/agent/auto-review')
    setSetting('approvals.mode', 'auto')
    setSetting('autoReview', { enabled: true, providerId: local.id, model, allowRules: ['List files'], blockRules: [] })
    reply.mockRejectedValueOnce(new Error('interrupted'))
    const result = await inMission(root, () => reviewWithConfiguredModel({
      tool: 'run-command', args: { command: 'ls' }, neverAuto: false, untrustedTurn: false
    }))
    expect(result?.outcome.ok).toBe(false)
    expect(info()).toMatchObject({ calls: 1, cost: null, unknown: 1,
      charges: [{ source: 'review', root, provider: local.id, model, calls: 1 }] })
  } finally {
    setSetting('approvals.mode', 'ask')
    setSetting('autoReview', null)
    close()
  }
})

it.each(['direct','shared'])('collects three Competitoor findings in one version after worker replacement (%s)', async mode => {
  setSetting('providers',[local,fake])
  const lead = createAgent('Chief','Coordinator')
  updateAgent(lead.id,{providerId:'offline',model:'fixture'})
  const {id} = createGroup('Catalog','',lead.id,[],lead.id)
  const roles = ['Prices','Stock','Issues']
  const specialists = roles.map(name => {
    const member = createAgent(name,name)
    updateAgent(member.id,{providerId:local.id, model})
    addGroupMember(id,member.id)
    return member
  })
  vi.mocked(llmStream).mockClear()
  const acquire = vi.fn(() => 'SKU1 100->106 EUR, stock 0, SKU2 conflicting prices')
  const data = acquire()
  const root = missionCommand(id,{action:'start',objective:'Review catalog',criteria:['Price','Stock','Issues']})
  const post = (text:string, summary=false) => addGroupMessage({groupId:id,rootId:root,authorKind:'agent',
    authorId:lead.id,authorName:lead.name,text,summary,depth:1})
  const real = makeJobRunner(db())
  const findings = ['SKU1 +6 EUR','SKU1 unavailable','SKU2 conflict']
  const sources: number[] = []
  const report = findings.join(' / ')
  const makeWorker = () => new JobWorker(db(),{now:Date.now, runJob:async (job,emit) => {
    if (job.agent_id !== lead.id) {
      const index = specialists.findIndex(m=>m.id===job.agent_id)
      reply.mockResolvedValueOnce({text:findings[index], finishReason:'stop',toolCalls:[],usage:{input:10,output:2,costUsd:0}})
      return real(job,emit)
    }
    await runGroupTurnJob(db(),{now:Date.now,interrupt:()=>{},armTimeout:()=>()=>{},
      runTurn:async (_,opening) => {
        if (job.payload.closing) {
          expect(opening).toContain('"specialistTurnsAllowed":false')
          expect(opening).toContain('using send_to_user once')
          expect(opening).not.toContain('Delegate via post_to_group')
          if (findings.every(f=>opening.includes(f))) post(report,true)
          return
        }
        expect(opening).toContain('"specialistTurnsAllowed":true')
        expect(opening).toContain('one shared post')
        const addresses = roles.map(name=>'@'+name)
        for (const address of mode==='shared' ? [addresses.join(' ')] : addresses) {
          const message = post(address+' '+data)
          sources.push(message.id)
          scheduleTurnsForMessage(message,emit)
          scheduleTurnsForMessage(message,emit)
        }
      }
    },job,emit)
  }},()=>{})
  try {
    for(let i=0;i<8;i++) { const worker=makeWorker(); worker.tick(); await worker.drain() }
    const result = teamMissions(id).get(root)!
    expect(acquire).toHaveBeenCalledOnce()
    const prompts = vi.mocked(llmStream).mock.calls.map(call=>String(call[2][0]?.content))
    expect(prompts).toHaveLength(3)
    if (mode === 'shared') {
      for (const n of [1,2,3]) expect(prompts.filter(s=>s.includes('recipient '+n+' of 3'))).toHaveLength(1)
    } else {
      expect(prompts.some(s=>s.includes('recipient '))).toBe(false)
    }
    expect(result.delegations.map(d=>d.status)).toEqual(['delivered','delivered','delivered'])
    expect(result).toMatchObject({state:'review',result:report,calls:3,unknown:0,cost:0})
    const messages = groupMessages(id).filter(m=>m.root_id===root)
    expect(messages.filter(m=>m.summary)).toHaveLength(1)
    for (const finding of findings) {
      const replyTo = messages.find(m=>m.text===finding)?.reply_to
      expect(sources).toContain(replyTo)
      expect(messages.find(m=>m.id===replyTo)?.text).toContain(data)
    }
  } finally {
    db().prepare("UPDATE jobs SET status='done' WHERE json_extract(payload_json,'$.missionId')=?").run(root)
  }
})

it('retains the cost gap before an interrupted completion and finalizes another attempt once',async()=>{
  const { beginCall } = await import('../../main/agent/call-usage')
  const {root,lead,info,close} = fixture()
  try {
    const route = {agentId:lead.id,providerId:'offline',providerKind:'openai',model:'test',source:'review'}
    inMission(root,()=>beginCall(route))
    const finish = inMission(root,()=>beginCall(route))
    expect(info()).toMatchObject({calls:2,unknown:2,cost:null})
    finish({input:10,output:2,cacheRead:3,cacheWrite:4,costUsd:0.03})
    finish({input:20,output:4,costUsd:0.06})
    expect(info()).toMatchObject({calls:2,unknown:1,cost:0.03,charges:[{input:10,output:2,cacheRead:3,cacheWrite:4}]})
  } finally { close() }
})

it('rolls back the post, both turn records and all jobs when the second assignment fails', async () => {
  const { postGroupMessage, scopedTurns } = await import('../../main/store/groups')
  const { id, root, lead, close } = fixture(true)
  try {
    const post = () => postGroupMessage({ groupId:id, rootId:root, authorKind:'agent', authorId:lead.id,
      authorName:'Ada', text:'@Max @Peer verify', depth:1 })
    const pending = () => db().prepare("SELECT id FROM jobs WHERE json_extract(payload_json,'$.missionId')=?").all(root)
    const before = [groupMessages(id), scopedTurns(id, root), pending()]
    db().exec(`CREATE TEMP TRIGGER fail_second BEFORE INSERT ON jobs WHEN NEW.kind='group-turn'
      AND (SELECT COUNT(*) FROM jobs WHERE json_extract(payload_json,'$.sourceMessageId') =
        json_extract(NEW.payload_json,'$.sourceMessageId'))=1
      BEGIN SELECT RAISE(ABORT,'second job rejected'); END`)
    try { expect(post).toThrow('second job rejected') } finally { db().exec('DROP TRIGGER fail_second') }
    expect([groupMessages(id), scopedTurns(id,root), pending()]).toEqual(before)
    post()
    expect(groupMessages(id)).toHaveLength(2)
    expect(scopedTurns(id,root)).toHaveLength(3)
    expect(pending()).toHaveLength(3)
  } finally { close() }
})

it('allows exactly one closing turn after a failed queue write without a premature notification', async () => {
  const { scheduleClosingTurn, scopedTurns } = await import('../../main/store/groups')
  const { id, root, lead, post, close } = fixture()
  try {
    const sourceMessageId = post('@Max verify').id
    const emit = vi.fn()
    const schedule = () => scheduleClosingTurn({groupId:id, coordinatorId:lead.id, rootId:root, sourceMessageId, emit})
    const before = scopedTurns(id,root)
    db().exec("CREATE TEMP TRIGGER fail_close BEFORE INSERT ON jobs BEGIN SELECT RAISE(ABORT,'closing rejected'); END")
    try { expect(schedule).toThrow('closing rejected') } finally { db().exec('DROP TRIGGER fail_close') }
    expect(emit).not.toHaveBeenCalled()
    expect(scopedTurns(id,root)).toEqual(before)
    expect(schedule()).toBe(true)
    expect(schedule()).toBe(false)
    expect(emit).toHaveBeenCalledOnce()
  } finally { close() }
})

it.each(['removed', 'queue-error', 'completed', 'published', 'provider-removed', 'recorded-error'])('reconciles the last specialist once after %s', async mode => {
  const { id, root, lead, member, post, info, close } = fixture(true)
  const { listJobs } = await import('../../main/store/jobs')
  const { groupTurnByNonce } = await import('../../main/store/groups')
  const real = makeJobRunner(db())
  const openings: string[] = []
  let now = Date.now()+1000
  const worker = new JobWorker(db(), { now:()=>now, runJob:async (job,emit) => {
    if (job.agent_id !== lead.id) return real(job,emit)
    await runGroupTurnJob(db(),{
      now:Date.now, interrupt:()=>{}, armTimeout:()=>()=>{},
      runTurn:async (_,opening) => {
        if (!job.payload.closing) scheduleTurnsForMessage(post('@Max @Peer verify'),emit)
        else { openings.push(opening); post('Report',true) }
      }
    },job,emit)
  }},()=>{})
  const run = async () => { worker.tick(); await worker.drain() }
  const jobs = () => listJobs(db()).filter(j=>j.payload.missionId===root)
  try {
    await run()
    const peer = jobs().find(j=>j.agent_id!==lead.id && j.agent_id!==member.id)!
    db().prepare('UPDATE jobs SET run_at=? WHERE id=?').run(now+5000,peer.id)
    await run()
    expect(info().calls).toBe(1)
    expect(jobs().some(j=>j.payload.closing)).toBe(false)
    now += 5000
    if (mode==='removed') removeGroupMember(id,peer.agent_id)
    if (mode==='queue-error') db().exec(`CREATE TEMP TRIGGER fail_last BEFORE INSERT ON jobs
      WHEN json_extract(NEW.payload_json,'$.closing')=1 BEGIN SELECT RAISE(ABORT,'no space'); END`)
    try { await run() } finally { db().exec('DROP TRIGGER IF EXISTS fail_last') }
    if (mode==='queue-error') {
      expect(jobs().find(j=>j.id===peer.id)?.last_error).toContain('no space')
      now += 30000
      await run()
    }
    await run()
    const closing = jobs().filter(j=>j.payload.closing)
    expect(closing).toHaveLength(1)
    if (closing.length && mode !== 'removed' && mode !== 'queue-error') {
      // The daemon died after the summary, before or after recording SENT.
      if (mode==='published' || mode==='provider-removed') db().prepare('UPDATE group_turns SET outcome=NULL, ended_at=NULL WHERE nonce=?')
        .run(String(closing[0]!.payload.nonce))
      if (mode==='provider-removed') setSetting('providers', [])
      if (mode==='recorded-error') db().prepare("UPDATE group_turns SET outcome='ERROR' WHERE nonce=?")
        .run(String(closing[0]!.payload.nonce))
      db().prepare("UPDATE jobs SET status='queued' WHERE id=?").run(closing[0]!.id)
      await run()
      expect(groupTurnByNonce(String(closing[0]!.payload.nonce))?.outcome).toBe(mode==='recorded-error' ? 'ERROR' : 'SENT')
    }
    expect(openings).toHaveLength(1)
    expect(openings[0]).toContain('Local finding')
    expect(openings[0]!.includes('"unreturnedSpecialists":1')).toBe(mode==='removed')
    expect(groupTurnByNonce(String(peer.payload.nonce))?.outcome).toBe(mode==='removed'?'CANCELLED':'SENT')
    expect(info()).toMatchObject({state:'review',calls:mode==='removed'?1:2})
    expect(groupMessages(id).filter(m=>m.summary)).toHaveLength(1)
  } finally { close() }
})

it.each(['archive','delete','paused','restored','rollback','group'])('finishes a partial mission once after a specialist is retired (%s)', async mode => {
  const { agentsMethods } = await import('../api/agents')
  const { listJobs } = await import('../../main/store/jobs')
  const { groupTurnByNonce } = await import('../../main/store/groups')
  const { id, root, lead, member, post, info, close } = fixture(true)
  const real = makeJobRunner(db())
  const openings: string[] = []
  let now = Date.now()+1000
  const worker = new JobWorker(db(), { now:()=>now, runJob:async (job,emit) => {
    if (job.agent_id !== lead.id) return real(job,emit)
    await runGroupTurnJob(db(),{
      now:Date.now, interrupt:()=>{}, armTimeout:()=>()=>{},
      runTurn:async (_,opening) => {
        if (!job.payload.closing) scheduleTurnsForMessage(post('@Max @Peer verify'),emit)
        else { openings.push(opening); post('Partial report',true) }
      }
    },job,emit)
  }},()=>{})
  const emit = vi.fn()
  const { createApiContext } = await import('../api/context')
  const context = createApiContext(emit,worker)
  const api = agentsMethods(context)
  const run = async () => { worker.tick(); await worker.drain() }
  const jobs = () => listJobs(db()).filter(j=>j.payload.missionId===root)
  try {
    await run()
    const peer = jobs().find(j=>j.agent_id!==lead.id && j.agent_id!==member.id)!
    db().prepare('UPDATE jobs SET run_at=? WHERE id=?').run(now+5000,peer.id)
    await run()
    expect(info().calls).toBe(1)
    now += 5000
    const retire = () => api[mode==='delete'?'agents:delete':'agents:archive']!([peer.agent_id])
    if (mode==='paused') missionCommand(id,{action:'pause',root})
    if (mode==='rollback') {
      db().exec("CREATE TEMP TRIGGER fail_archive BEFORE INSERT ON jobs BEGIN SELECT RAISE(ABORT,'no space'); END")
      try { expect(retire).toThrow('no space') } finally { db().exec('DROP TRIGGER fail_archive') }
      expect(emit).not.toHaveBeenCalled()
      expect(jobs().find(j=>j.id===peer.id)?.status).toBe('queued')
      expect(groupTurnByNonce(String(peer.payload.nonce))?.outcome).toBeNull()
      expect(db().prepare('SELECT archived_at FROM agents WHERE id=?').get(peer.agent_id)?.archived_at).toBeNull()
    }
    if (mode==='restored') {
      reply.mockImplementationOnce(async()=>{
        retire()
        api['agents:unarchive']!([peer.agent_id])
        return {text:'Stale response',finishReason:'stop',toolCalls:[],usage:{input:7,output:1,costUsd:0}}
      })
      await run()
      expect(groupMessages(id).some(m=>m.text==='Stale response')).toBe(false)
      expect(info().delegations.find(d=>d.member===peer.agent_id)?.status).toBe('denied')
    } else if (mode==='group') {
      const { groupsMethods } = await import('../api/groups')
      await groupsMethods(context)['groups:update']!([id,{removeMemberIds:[peer.agent_id]}])
    } else await retire()
    expect(groupTurnByNonce(String(peer.payload.nonce))?.outcome).toBe('CANCELLED')
    expect(jobs().some(j=>j.agent_id===peer.agent_id)).toBe(false)
    if (mode==='paused') {
      await run()
      expect(openings).toHaveLength(0)
      missionCommand(id,{action:'resume',root})
    }
    await run()
    await run()
    expect(openings).toHaveLength(1)
    expect(openings[0]).toContain('"unreturnedSpecialists":1')
    expect(openings[0]).not.toContain('Stale response')
    expect(info()).toMatchObject({state:'review',calls:mode==='restored'?2:1,unknown:0})
  } finally { close() }
})

it('accepts a late mission cost only on the reserved call with matching counters', async () => {
  const { beginCall } = await import('../../main/agent/call-usage')
  const { root, lead, info, close } = fixture()
  try {
    const route = { agentId: lead.id, providerId: 'offline', providerKind: 'openai', model: 'test', source: 'review' }
    const finish = inMission(root, () => beginCall(route))
    const counts = { input: 10, output: 2, cacheRead: 3, cacheWrite: 4 }
    finish({ ...counts, costUsd: null })
    for (const key of Object.keys(counts)) finish({ ...counts, [key]: 99, costUsd: 0.90 })
    expect(info()).toMatchObject({ calls: 1, unknown: 1, cost: null })
    finish({ ...counts, costUsd: 0.03 })
    finish({ ...counts, costUsd: 0.90 })
    finish({ ...counts, costUsd: null })
    expect(info()).toMatchObject({ calls: 1, unknown: 0, cost: 0.03, charges: [counts] })
  } finally { close() }
})

it('keeps an absent receipt open and preserves a confirmed zero after retrying a failed write', async () => {
  const { beginCall } = await import('../../main/agent/call-usage')
  const { root, lead, info, close } = fixture()
  try {
    const finish = inMission(root, () => beginCall({ agentId: lead.id, providerId: 'offline',
      providerKind: 'openai', model: 'test', source: 'review' }))
    finish(undefined)
    expect(info()).toMatchObject({ calls: 1, unknown: 1, cost: null })
    const receipt = { input: 2, output: 1, costUsd: 0 }
    db().exec("CREATE TEMP TRIGGER fail_cost BEFORE UPDATE ON model_usage BEGIN SELECT RAISE(ABORT,'write failure'); END")
    try { expect(() => finish(receipt)).toThrow('write failure') }
    finally { db().exec('DROP TRIGGER fail_cost') }
    finish(receipt)
    finish({ ...receipt, costUsd: 0.08 })
    expect(info()).toMatchObject({ calls: 1, unknown: 0, cost: 0 })
  } finally { close() }
})

it.each(['error', 'aborted'] as const)('retains terminal Pi counters on %s without accepting a partial answer', async reason => {
  const { fauxProvider } = await import('@earendil-works/pi-ai')
  const { streamPi, LlmProviderError, PiUserAbortError } = await import('../../main/agent/llm-pi')
  const { drainMissionCall, beginCall } = await import('../../main/agent/call-usage')
  const { root, lead, info, close } = fixture()
  const route = { agentId: lead.id, providerId: 'offline', providerKind: 'openai', model: 'test', source: 'review' }
  const model = fauxProvider().getModel()
  const failed = (input: number) => streamPi({
    async *streamSimple() {
      yield { type: 'text_delta', delta: 'partial' }
      yield { type: 'error', reason, error: { errorMessage: '503 interrupted',
        usage: { input, output: 0, cacheRead: 0, cacheWrite: 0, cost: { total: 0 } } } }
    }
  } as never, model as never, { fromCatalog: false, local: false, customPrice: { input: 2, output: 3 } },
  [{ role: 'user', content: 'Alfa' }], [], new AbortController().signal)
  const error = reason === 'error' ? LlmProviderError : PiUserAbortError
  try {
    await inMission(root, async () => {
      await expect(drainMissionCall(route, failed(10))).rejects.toBeInstanceOf(error)
      await expect(drainMissionCall(route, failed(0))).rejects.toBeInstanceOf(error)
      const stream = failed(20)
      const finish = beginCall(route)
      const chunks: unknown[] = []
      try {
        await expect((async () => { for await (const chunk of stream) chunks.push(chunk) })()).rejects.toBeInstanceOf(error)
      } finally { finish(undefined, stream) }
      expect(chunks).toEqual([{ textDelta: 'partial' }])
    })
    expect(info()).toMatchObject({ calls: 3, unknown: 1, charges: [{ input: 30, output: 0 }] })
    expect(info().cost).toBeCloseTo(0.00006, 10)
  } finally { close() }
})

it.each(['finished', 'offline', 'changed', 'ERROR', 'TIMEOUT', 'SKIPPED', 'pending', 'unclosed', 'stopped', 'later-opening', 'other-root'])(
  'checks the original mission post before replaying a coordinator turn (%s)', async mode => {
    const { appendEntry } = await import('../../main/store/db')
    const { postGroupMessage, groupTurnByNonce, startGroupTurn } = await import('../../main/store/groups')
    const { listJobs, setJobEntryId, getJobById } = await import('../../main/store/jobs')
    const { root, id, lead, member, info, close } = fixture()
    if (mode !== 'pending') removeGroupMember(id, member.id)
    try {
      const job = listJobs(db()).find(j => j.payload.missionId === root)!
      const nonce = String(job.payload.nonce)
      startGroupTurn(nonce, Date.now())
      const post = inMission(root, () => {
        const opening = () => appendEntry({ agentId: lead.id, kind: 'message', role: 'user', content: 'Alfa',
          meta: { groupId: id, groupTurnNonce: nonce } })
        const entry = opening()
        setJobEntryId(db(), job.id, entry.id)
        const message = postGroupMessage({ groupId: id, rootId: root, authorKind: 'agent', authorId: lead.id,
          authorName: 'Ada', text: 'Proposta Alfa 400 EUR', depth: 1 }, { entryId: entry.id, nonce })
        if (mode === 'later-opening') opening()
        const end = () => appendEntry({ agentId: lead.id, kind: 'event', role: 'system', content: '',
          meta: { turnEnd: mode === 'stopped' ? 'STOPPED' : 'FINISHED' } })
        if (mode === 'other-root') inMission(root + 100, end)
        else if (mode !== 'unclosed') end()
        return message
      })
      if (mode === 'offline') setSetting('providers', [])
      const previous = ['ERROR', 'TIMEOUT', 'SKIPPED'].includes(mode)
      if (previous) db().prepare("UPDATE group_turns SET outcome=?, reason='original' WHERE nonce=?").run(mode, nonce)
      if (mode === 'changed' || previous) {
        const { coordinatorRoute } = await import('../../main/store/mission-route')
        const route = coordinatorRoute(lead.id)
        expect(route).toBeTruthy()
        db().prepare('UPDATE team_missions SET proposal_route=? WHERE root=?').run(route, root)
        updateAgent(lead.id, { model: 'replacement' })
      }
      const complete = ['finished', 'offline', 'changed'].includes(mode)
      const runTurn = vi.fn(async () => {})
      await runGroupTurnJob(db(), { now: Date.now, interrupt: () => {}, armTimeout: () => () => {}, runTurn },
        getJobById(db(), job.id)!, () => {})
      expect(runTurn).not.toHaveBeenCalled()
      if (previous) expect(groupTurnByNonce(nonce)).toMatchObject({ outcome: mode, reason: 'original' })
      else expect(groupTurnByNonce(nonce)?.outcome).toBe(complete || mode === 'pending' ? 'SENT' : 'CANCELLED')
      db().prepare("UPDATE jobs SET status='done' WHERE id=?").run(job.id)
      if (mode === 'pending') expect(info().state).toBe('working')
      expect(info().candidate?.message).toBe(complete ? post.id : undefined)
      expect(info().result).toBeNull()
      expect(groupMessages(id).filter(m => m.author_id === lead.id)).toHaveLength(1)
    } finally { close() }
  })

it('rolls back mission posts that cannot be bound to the exact opening', async () => {
  const { appendEntry } = await import('../../main/store/db')
  const { postGroupMessage } = await import('../../main/store/groups')
  const { listJobs } = await import('../../main/store/jobs')
  const { root, id, lead, close } = fixture()
  try {
    const job = listJobs(db()).find(j => j.payload.missionId === root)!
    const nonce = String(job.payload.nonce)
    const entry = inMission(root, () => appendEntry({ agentId: lead.id, kind: 'message', role: 'user',
      content: 'Alfa', meta: { groupId: id, groupTurnNonce: nonce } }))
    const publish = (key: string) => postGroupMessage({ groupId: id, rootId: root, authorKind: 'agent',
      authorId: lead.id, authorName: 'Ada', text: 'Alfa', depth: 1 }, { entryId: entry.id, nonce: key })
    expect(() => publish('other')).toThrow('Mission opening')
    expect(groupMessages(id)).toHaveLength(1)
    publish(nonce)
    const jobs = listJobs(db()).length
    expect(() => publish(nonce)).toThrow('Mission opening')
    expect(groupMessages(id)).toHaveLength(2)
    expect(listJobs(db())).toHaveLength(jobs)
  } finally { close() }
})

it.each(['delivered', 'wrong-parent', 'wrong-root', 'wrong-author', 'pending', 'summary'])(
  'reconciles only a committed specialist reply for this exact assignment (%s)', async mode => {
    const { groupTurnByNonce, startGroupTurn } = await import('../../main/store/groups')
    const { listJobs } = await import('../../main/store/jobs')
    const { id, root, lead, member, post, close } = fixture()
    try {
      const source = post('@Max inspect')
      scheduleTurnsForMessage(source, () => {})
      const job = listJobs(db()).find(j => j.payload.missionId === root && j.agent_id === member.id)!
      const nonce = String(job.payload.nonce)
      startGroupTurn(nonce, Date.now())
      db().prepare('INSERT INTO mission_delegations(root,member,message,expires,status) VALUES(?,?,?,?,?)')
        .run(root, member.id, source.id, Date.now() + 60000, mode === 'pending' ? 'pending' : 'delivered')
      addGroupMessage({ groupId: id, rootId: mode === 'wrong-root' ? root + 999 : root,
        authorKind: 'agent', authorId: mode === 'wrong-author' ? lead.id : member.id, authorName: 'Max',
        text: 'Local finding', replyTo: mode === 'wrong-parent' ? root : source.id,
        depth: source.depth + 1, summary: mode === 'summary' })
      const runTurn = vi.fn(async () => {})
      const resume = () => runGroupTurnJob(db(), { now: Date.now, interrupt: () => {},
        armTimeout: () => () => {}, runTurn }, job, () => {})
      await resume()
      await resume()
      expect(groupTurnByNonce(nonce)?.outcome).toBe(mode === 'delivered' ? 'SENT' : 'PASS')
      if (mode === 'delivered') expect(runTurn).not.toHaveBeenCalled()
      expect(groupMessages(id).filter(m => m.text === 'Local finding')).toHaveLength(1)
    } finally { close() }
  })

it.each(['model_usage', 'mission_usage'])('blocks dispatch when SQLite silently skips %s', async table => {
  const { drainMissionCall } = await import('../../main/agent/call-usage')
  const { recordModelUsage } = await import('../../main/store/db')
  const { root, lead, info, close } = fixture()
  const route = { agentId: lead.id, providerId: 'offline', providerKind: 'openai', model: 'test', source: 'review' }
  const count = () => db().prepare('SELECT count(*) AS n FROM model_usage').get()!.n
  // Leave an unrelated lastInsertRowid that could otherwise be attributed to this mission.
  recordModelUsage({ ...route, input: 1, output: 1, costUsd: 9 })
  const before = count()
  const calls = reply.mock.calls.length
  db().exec(`CREATE TEMP TRIGGER skip_usage BEFORE INSERT ON ${table} BEGIN SELECT RAISE(IGNORE); END`)
  try {
    const stream = llmStream(fake, model, [], [], new AbortController().signal)
    await expect(inMission(root, () => drainMissionCall(route, stream))).rejects.toThrow(/mission usage/i)
    expect(reply.mock.calls).toHaveLength(calls)
    expect(count()).toBe(before)
    expect(info()).toMatchObject({ calls: 0, unknown: 0 })
  } finally {
    db().exec('DROP TRIGGER skip_usage')
    close()
  }
})

it.each([
  { costUsd: -0.5 }, { costUsd: Infinity }, { costUsd: NaN }, { input: -1 }, { output: 1.5 },
  { cacheRead: Number.MAX_SAFE_INTEGER + 1 }, { cacheWrite: -2 },
  { input: 0, output: 0, costUsd: 0 }, { input: 0, output: 0, costUsd: null }
])('leaves a mission call open after an invalid or empty receipt %j', async patch => {
  const { beginCall } = await import('../../main/agent/call-usage')
  const { root, lead, info, close } = fixture()
  try {
    const finish = inMission(root, () => beginCall({ agentId: lead.id, providerId: 'offline',
      providerKind: 'openai', model: 'test', source: 'review' }))
    finish({ input: 1, output: 2, costUsd: 0.1, ...patch })
    expect(info()).toMatchObject({ calls: 1, unknown: 1, cost: null, charges: [{ input: 0, output: 0 }] })
    finish({ input: 8, output: 4, costUsd: 0.03 })
    finish({ input: 8, output: 4, costUsd: 0.04 })
    expect(info()).toMatchObject({ calls: 1, unknown: 0, cost: 0.03, charges: [{ input: 8, output: 4 }] })
  } finally { close() }
})

it('preserves a positive catalog charge without token counters', async () => {
  const { beginCall } = await import('../../main/agent/call-usage')
  const { root, lead, info, close } = fixture()
  try {
    const finish = inMission(root, () => beginCall({ agentId: lead.id, providerId: 'offline',
      providerKind: 'openai', model: 'test', source: 'review' }))
    finish({ input: 0, output: 0, costUsd: 0.02 })
    expect(info()).toMatchObject({ calls: 1, unknown: 0, cost: 0.02 })
  } finally { close() }
})

it('rolls back both reservation and direct usage when the mission no longer exists', async () => {
  const { beginCall } = await import('../../main/agent/call-usage')
  const { recordModelUsage } = await import('../../main/store/db')
  const { root, lead, close } = fixture()
  try {
    const route = { agentId: lead.id, providerId: 'offline', providerKind: 'openai', model: 'test', source: 'review' }
    const count = () => db().prepare('SELECT count(*) AS n FROM model_usage').get()!.n
    const before = count()
    db().prepare('DELETE FROM team_missions WHERE root=?').run(root)
    expect(() => inMission(root, () => beginCall(route))).toThrow(/mission usage/i)
    expect(() => inMission(root, () => recordModelUsage({ ...route, input: 1, output: 1, costUsd: 1 }))).toThrow(/mission usage/i)
    expect(count()).toBe(before)
    expect(db().isTransaction).toBe(false)
  } finally { close() }
})

it.each(['priced', 'missing', 'abort', 'terminal', 'blocked'] as const)(
  'accounts for observable Pi attempts before any content (%s)', async mode => {
    const { fauxProvider } = await import('@earendil-works/pi-ai')
    const { streamPi, LlmProviderError, PiUserAbortError } = await import('../../main/agent/llm-pi')
    const { drainMissionCall } = await import('../../main/agent/call-usage')
    const { root, lead, info, close } = fixture()
    const signal = new AbortController()
    const route = { agentId: lead.id, providerId: 'offline', providerKind: 'mistral', model: 'test', source: 'group' }
    let attempts = 0
    const stream = streamPi({
      async *streamSimple() {
        attempts++
        if (attempts === 1) {
          if (mode === 'blocked') db().exec("CREATE TEMP TRIGGER no_retry BEFORE INSERT ON mission_usage BEGIN SELECT RAISE(IGNORE); END")
          yield { type: 'error', reason: 'error', error: { errorMessage: '503 unavailable',
            usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: { total: mode === 'missing' ? 0 : 0.02 } } } }
          if (mode === 'abort') queueMicrotask(() => signal.abort())
          return
        }
        yield { type: 'done', reason: 'stop', message: { usage: {
          input: 10, output: 2, cacheRead: 0, cacheWrite: 0, cost: { total: 0.03 }
        } } }
      }
    } as never, { ...fauxProvider().getModel(), api: 'mistral-conversations' } as never,
    { fromCatalog: true, local: false }, [{ role: 'user', content: 'Alfa' }], [], signal.signal,
    mode === 'terminal' ? { maxRetries: 0 } : {})
    try {
      const result = inMission(root, () => drainMissionCall(route, stream))
      if (mode === 'terminal') await expect(result).rejects.toBeInstanceOf(LlmProviderError)
      else if (mode === 'abort') await expect(result).rejects.toBeInstanceOf(PiUserAbortError)
      else if (mode === 'blocked') await expect(result).rejects.toThrow(/mission usage/i)
      else await expect(result).resolves.toMatchObject({ usage: { input: 10, costUsd: 0.03 } })
      const success = mode === 'priced' || mode === 'missing'
      expect(attempts).toBe(success ? 2 : 1)
      expect(info()).toMatchObject({ calls: attempts, unknown: mode === 'missing' ? 1 : 0,
        cost: !success ? 0.02 : mode === 'missing' ? 0.03 : 0.05 })
    } finally {
      db().exec('DROP TRIGGER IF EXISTS no_retry')
      close()
    }
  })

it.each(['before', 'during', 'truncated'])('limits local checks to the current draft: %s', async mode => {
  const { id, root, post, info, close } = fixture()
  try {
    post('Alfa in June', true)
    close()
    const version = info().version
    missionCommand(id, { action: 'inspect', root, version })
    if (mode === 'before') post('Alfa in July', true)
    vi.mocked(llmStream).mockClear()
    reply.mockImplementationOnce(async () => {
      if (mode === 'during') post('Alfa in July', true)
      return { text: '[{"criterion":0,"status":"supported","evidence":"June","reason":"OK"}]',
        finishReason: mode === 'truncated' ? 'length' : 'stop', toolCalls: [], usage: { input: 10, output: 3, costUsd: 0 } }
    })
    const worker = new JobWorker(db(), { now: () => Date.now() + 1000, runJob: makeJobRunner(db()) }, () => {})
    for (let i = 0; i < 2; i++) { worker.tick(); await worker.drain() }
    const calls = mode === 'before' ? 0 : 1
    expect(llmStream).toHaveBeenCalledTimes(calls)
    expect(info().calls).toBe(calls)
    if (calls) {
      expect(info().charges).toMatchObject([{ source: 'mission-quality', calls: 1, cost: 0, unknown: 0 }])
      expect(vi.mocked(llmStream).mock.calls[0]![5]).toMatchObject({ maxRetries: 0 })
    }
    if (mode === 'truncated') {
      expect(info()).toMatchObject({ quality: { mode: 'failed' }, requiredDecisions: ['manual'] })
    } else {
      expect(info()).toMatchObject({ result: 'Alfa in July', quality: null, needsInspection: true })
      expect(db().prepare('SELECT report FROM mission_quality WHERE root=? AND version=?').get(root, version)?.report).toBeNull()
    }
  } finally { reply.mockReset(); close() }
})
