import { afterAll, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../test-tmp'
import { createAgent, db, setDataDir, setSetting, updateAgent } from '../../main/store/db'
import { runGroupTurnJob } from '../group-runner'
import { scheduleTurnsForMessage, createGroup, addGroupMessage, addGroupMember, removeGroupMember, groupMessages } from '../../main/store/groups'
import { missionCommand, teamMissions } from '../../main/store/missions'
import { currentMission, inMission, missionDispatchBlocked } from '../../main/store/mission-context'
import { enqueueJob } from '../../main/store/jobs'
import { insertSubagent, getSubagent, newSubagentId, newSubagentBatchId } from '../../main/store/subagents'
import { summarizeWithLlm } from '../../main/agent/compaction'
import { JobWorker } from '../worker'
import { makeJobRunner } from '../run-job'
import { sealTurnBatch } from '../subagent-ops'
import { runMissionDelegate } from '../mission-delegate'
import { llmStream } from '../../main/agent/llm'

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

function fixture() {
  setSetting('providers',[local,fake])
  const lead = createAgent('Ada','Lead')
  const member = createAgent('Max','Private role')
  updateAgent(lead.id,{providerId:'offline',model:'fixture'})
  updateAgent(member.id,{providerId:local.id, model})
  const {id} = createGroup('Studio','',lead.id,[],lead.id)
  addGroupMember(id, member.id)
  const root = missionCommand(id,{ action:'start', objective:'Private brief', criteria:['Review'] })
  const info = () => teamMissions(id).get(root)!
  const post = (text:string, summary=false) => addGroupMessage({groupId:id,rootId:root,authorKind:'agent',
    authorId:lead.id,authorName:'Ada',text,summary,depth:1})
  return {id, root, lead, member, info, post, close() {
    db().prepare("UPDATE jobs SET status='done' WHERE json_extract(payload_json,'$.missionId')=?").run(root)
  }}
}

it('links compaction, a real queued child, recovery and local inspection once across wake-up', async () => {
  const {id,root,lead,info,post,close} = fixture()
  try {
    const child = createAgent('Child','',{ id:newSubagentId(), parentId:lead.id })
    updateAgent(child.id,{providerId:fake.id,model:'fixture'})
    const batchId = newSubagentBatchId()
    const real = makeJobRunner(db())
    const now = Date.now()+1000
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
      [expect.objectContaining({role:'system'}),{role:'user',content:'@Max check the total'}],[],expect.any(AbortSignal),{maxRetries:0})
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

it('returns the local reply to exactly one closing coordinator turn', async () => {
  const {root,member,lead,info,post,close} = fixture()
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
            post('Verified',true)
          }
        }
      },job,emit)
    }},()=>{})
    for (let i=0;i<4;i++) { worker.tick(); await worker.drain() }
    expect(ran).toEqual([lead.id,member.id,lead.id])
    expect(info()).toMatchObject({root,calls:1,charges:[{source:'mission-delegate'}],state:'review',result:'Verified'})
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
