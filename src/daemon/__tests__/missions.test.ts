import { inspectMissionDocument } from '../../main/store/mission-document'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { TEST_TMP_BASE } from '../../test-tmp'
import { appendEntry, createAgent, db, setDataDir, recordModelUsage, setSetting, updateAgent } from '../../main/store/db'
import { groupMemberIds, removeGroupMember, addGroupMember, addGroupMessage, createGroup, deleteGroup, scheduleTurnsForMessage } from '../../main/store/groups'
import { enqueueJob, listJobs } from '../../main/store/jobs'
import { currentMission, inMission } from '../../main/store/mission-context'
import { missionCommand, teamMissions } from '../../main/store/missions'
import { readWindow, runGroupTurnJob } from '../group-runner'
import { proposeMissionPlan } from '../mission-plan'
import type { llmStream } from '../../main/agent/llm'
import { JobWorker } from '../worker'

const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-missions-'))
beforeAll(() => {
  setDataDir(dir)
  setSetting('providers', [{ id: 'fake', name: 'Offline', kind: 'openai', baseUrl: 'http://127.0.0.1:9', enabled: true }])
})
afterAll(() => {
  db().close()
  rmSync(dir, { recursive: true, force: true })
})

function team() {
  const agent = createAgent('Ada', 'Coordinator')
  updateAgent(agent.id, { providerId: 'fake', model: 'offline' })
  const { id } = createGroup('Studio', '', agent.id, [], agent.id)
  const start = (objective: string, criteria = ['source', 'draft']) =>
    missionCommand(id, { action: 'start', objective, criteria })
  const summary = (root: number, text: string) => addGroupMessage({
    groupId: id, rootId: root, authorKind: 'agent', authorId: agent.id, authorName: 'Ada', text, summary: true
  })
  const info = (root: number) => teamMissions(id).get(root)!
  return { id, agent, start, summary, info }
}

function usage(costUsd: number | null) {
  recordModelUsage({ agentId: null, model: 'fake', providerId: 'fake', providerKind: 'local',
    input: 20, output: 5, costUsd, source: 'test' })
}

describe('missioni locali', () => {
  it('uses the live integrated endpoint for a plan and sends nothing if startup fails', async () => {
    const { id, agent, info } = team()
    const providers = await import('../../main/agent/providers')
    const local = await import('../local-model')
    const stored = { ...providers.getProvider('fake')!, id: 'homun-local', kind: 'homun-local' as const }
    updateAgent(agent.id, { providerId: stored.id, model: 'offline' })
    const lookup = vi.spyOn(providers, 'getProvider').mockReturnValue(stored)
    const endpoint = vi.spyOn(local, 'ensureLocalTurnProvider')
      .mockRejectedValueOnce(Error('Not ready'))
      .mockResolvedValueOnce({ ...stored, baseUrl: 'http://127.0.0.1:8431', apiKey: 'fixture' })
    try {
      const request = vi.fn(() => ({ drain: async () => ({ text: 'Read brief', finishReason: 'stop', toolCalls: [] }) }))
      for (const ready of [false, true]) {
        const root = missionCommand(id, { action: 'propose', objective: 'Proposal', criteria: ['Total'] })
        const job = listJobs(db()).find(j => j.payload.missionId === root)!
        await proposeMissionPlan(db(), job, request as unknown as typeof llmStream)
        db().prepare("UPDATE jobs SET status='done' WHERE id=?").run(job.id)
        expect(request).toHaveBeenCalledTimes(ready ? 1 : 0)
        expect(info(root).plan).toBe(ready ? 'Read brief' : null)
        updateAgent(agent.id, { providerId: 'fake' })
        expect(() => missionCommand(id, { action: 'confirm-plan', root, plan: 'Read brief' })).toThrow('Mission model changed')
        updateAgent(agent.id, { providerId: stored.id })
        missionCommand(id, { action: 'cancel', root })
      }
      expect(request.mock.calls[0]).toMatchObject({ 0: { baseUrl: 'http://127.0.0.1:8431', apiKey: 'fixture' } })
    } finally {
      endpoint.mockRestore()
      lookup.mockRestore()
    }
  })

  it('preserves a brief without borrowing a newly configured model for an unbound proposal', async () => {
    const { id, agent, info } = team()
    updateAgent(agent.id, { providerId: null, model: null })
    const root = missionCommand(id, { action: 'propose', objective: 'Saved brief', criteria: ['Total'] })
    const job = listJobs(db()).find(j => j.payload.missionId === root)!
    updateAgent(agent.id, { providerId: 'fake', model: 'offline' })
    const request = vi.fn()
    await proposeMissionPlan(db(), job, request)
    expect(request).not.toHaveBeenCalled()
    db().prepare("UPDATE jobs SET status='done' WHERE id=?").run(job.id)
    expect(info(root)).toMatchObject({ state: 'plan-review', unboundPlan: true })
    expect(() => missionCommand(id, { action: 'confirm-plan', root, plan: 'Read brief' })).toThrow('Mission model changed')
    missionCommand(id, { action: 'cancel', root })
  })

  it('binds a proposal to its original coordinator route before planning, confirmation and dispatch', async () => {
    const { id, agent, info } = team()
    const root = missionCommand(id, { action: 'propose', objective: 'Private brief', criteria: ['Total'] })
    const job = listJobs(db()).find(j => j.payload.missionId === root)!
    const request = vi.fn()
    updateAgent(agent.id, { model: 'changed' })
    await proposeMissionPlan(db(), job, request)
    expect(request).not.toHaveBeenCalled()
    db().prepare("UPDATE jobs SET status='done' WHERE id=?").run(job.id)
    const confirm = { action: 'confirm-plan' as const, root, plan: 'Read brief' }
    expect(() => missionCommand(id, confirm)).toThrow()
    expect(info(root).state).toBe('plan-review')
    updateAgent(agent.id, { model: 'offline' })
    missionCommand(id, confirm)
    updateAgent(agent.id, { providerId: 'other' })
    setSetting('models.main', { providerId: 'fake', model: 'other' })
    try {
      await expectBlocked(root)
    } finally {
      setSetting('models.main', null)
    }
  })

  it('blocks a different endpoint under the same provider id throughout a reviewed plan', async () => {
    const { id } = team()
    const { getProvider } = await import('../../main/agent/providers')
    const original = getProvider('fake')!
    const change = () => setSetting('providers', [{ ...original, baseUrl: original.baseUrl + '/other' }])
    const restore = () => setSetting('providers', [original])
    const root = missionCommand(id, { action: 'propose', objective: 'Private brief', criteria: ['Total'] })
    const job = listJobs(db()).find(j => j.payload.missionId === root)!
    const request = vi.fn()
    try {
      change()
      await proposeMissionPlan(db(), job, request)
      db().prepare("UPDATE jobs SET status='done' WHERE id=?").run(job.id)
      expect(request).not.toHaveBeenCalled()
      const confirm = { action: 'confirm-plan' as const, root, plan: 'Read brief' }
      expect(() => missionCommand(id, confirm)).toThrow('Mission model changed')
      restore()
      missionCommand(id, confirm)
      change()
      await expectBlocked(root)
    } finally {
      restore()
    }
  })

  it('requires a new proposal for legacy plans that never recorded their destination', async () => {
    const { id, info } = team()
    const root = missionCommand(id, { action: 'propose', objective: 'Saved brief', criteria: ['Total'] })
    const job = listJobs(db()).find(j => j.payload.missionId === root)!
    db().prepare('UPDATE team_missions SET proposal_route=? WHERE root=?').run(JSON.stringify(['fake', 'offline']), root)
    const request = vi.fn()
    await proposeMissionPlan(db(), job, request)
    expect(request).not.toHaveBeenCalled()
    db().prepare("UPDATE jobs SET status='done' WHERE id=?").run(job.id)
    expect(info(root)).toMatchObject({ state: 'plan-review', unboundPlan: true })
    expect(() => missionCommand(id, { action: 'confirm-plan', root, plan: 'Read' })).toThrow('Mission model changed')
    missionCommand(id, { action: 'cancel', root })
  })

  async function expectBlocked(root: number) {
    const runTurn = vi.fn()
    const worker = new JobWorker(db(), { now: Date.now, runJob: async (job, emit) => {
      await runGroupTurnJob(db(), { now: Date.now, interrupt: () => {}, armTimeout: () => () => {}, runTurn }, job, emit)
    } }, () => {})
    worker.tick()
    await worker.drain()
    expect(runTurn).not.toHaveBeenCalled()
    expect(listJobs(db()).find(j => j.payload.missionId === root && j.kind === 'group-turn')?.status).toBe('done')
  }

  it('keeps an interrupted unmarked legacy turn for manual recovery without replaying it', async () => {
    const { agent, start, info } = team()
    const root = start('Interrupted')
    const job = listJobs(db()).find(j => j.payload.missionId === root)!
    const entry = appendEntry({ agentId: agent.id, role: 'user', kind: 'message', content: 'Legacy', meta: { groupTurnNonce: job.payload.nonce } })
    const { setJobEntryId } = await import('../../main/store/jobs')
    setJobEntryId(db(), job.id, entry.id)
    await expectBlocked(root)
    expect(info(root).state).toBe('incomplete')
  })

  it('resumes a marked opening with the same mission and turn nonce', async () => {
    const { agent, start } = team()
    const root = start('Recover')
    const job = listJobs(db()).find(j => j.payload.missionId === root)!
    const entry = inMission(root, () => appendEntry({ agentId: agent.id, role: 'user', kind: 'message',
      content: 'Recover', meta: { groupTurnNonce: job.payload.nonce } }))
    const { setJobEntryId } = await import('../../main/store/jobs')
    setJobEntryId(db(), job.id, entry.id)
    const resumed: number[] = []
    const worker = new JobWorker(db(), { now: Date.now, runJob: async (job, emit) => {
      await runGroupTurnJob(db(), { now: Date.now, interrupt: () => {}, armTimeout: () => () => {},
        runTurn: async (_, _text, _emit, _images, opts) => {
          if (currentMission() === root && opts?.resume) resumed.push(opts.resume.entryId)
        }
      }, job, emit)
    } }, () => {})
    worker.tick()
    await worker.drain()
    expect(resumed).toEqual([entry.id])
  })

  it('propone senza strumenti, attende il piano modificato e avvia il lavoro una volta sola', async () => {
    const { id, info } = team()
    const root = missionCommand(id, { action: 'propose', objective: 'Verifica listino', criteria: ['Cita riga'] })
    const confirm = { action: 'confirm-plan' as const, root, plan: 'Verifica anche la valuta' }
    expect(info(root).state).toBe('planning')
    expect(() => missionCommand(id, confirm)).toThrow()
    const request = vi.fn(() => ({ drain: async () => ({ text: 'Leggi la riga', finishReason: 'stop', toolCalls: [],
      usage: { input: 10, output: 5, costUsd: 0.01 } }) }))
    const worker = new JobWorker(db(), { now: Date.now, runJob: async job => {
      await proposeMissionPlan(db(), job, request as unknown as typeof llmStream)
    } }, () => {})
    worker.tick()
    await worker.drain()
    expect(request).toHaveBeenCalledOnce()
    expect(request).toHaveBeenCalledWith(expect.anything(), 'offline', [
      expect.objectContaining({ role: 'system' }),
      { role: 'user', content: JSON.stringify({ objective: 'Verifica listino', criteria: ['Cita riga'] }) }
    ], [], expect.any(AbortSignal), expect.objectContaining({ maxRetries: 0 }))
    expect(info(root)).toMatchObject({ state: 'plan-review', cost: 0.01, calls: 1, plan: 'Leggi la riga' })
    expect(listJobs(db()).filter(j => j.payload.missionId === root).map(j => j.kind)).toEqual(['mission-plan'])
    expect(() => missionCommand(id, { ...confirm, plan: ' ' })).toThrow()
    missionCommand(id, confirm)
    expect(() => missionCommand(id, confirm)).toThrow()
    expect(info(root)).toMatchObject({ state: 'working', plan: confirm.plan, cost: 0.01 })
    expect(listJobs(db()).filter(j => j.payload.missionId === root && j.kind === 'group-turn')).toHaveLength(1)
    missionCommand(id, { action: 'cancel', root })
  })

  it('rifiuta un piano troncato e consente di annullare senza deleghe automatiche', async () => {
    const { id, info } = team()
    const root = missionCommand(id, { action: 'propose', objective: 'Proposta', criteria: ['Fonti'] })
    const stream = () => ({ drain: async () => ({ text: 'Testo incompleto', finishReason: 'length', toolCalls: [] }) })
    const worker = new JobWorker(db(), { now: Date.now, runJob: async job => {
      await proposeMissionPlan(db(), job, stream as unknown as typeof llmStream)
    } }, () => {})
    worker.tick()
    await worker.drain()
    expect(info(root)).toMatchObject({ state: 'plan-review', plan: null, cost: null, unknown: 1 })
    missionCommand(id, { action: 'cancel', root })
    expect(info(root).state).toBe('cancelled')
  })

  it('somma due figli simultanei e il nuovo tentativo senza duplicare le chiamate già registrate', async () => {
    const { id, start, info, summary } = team()
    const root = start('Verifica due fonti')
    const left = createAgent('Prima', 'Fonte A')
    const right = createAgent('Seconda', 'Fonte B')
    let now = Date.now() + 100
    let parallel = 0
    const worker = new JobWorker(db(), { now: () => now, maxSubagentLeases: () => 2, runJob: async job => {
      if (job.kind === 'group-turn') {
        for (const agent of [left, right]) {
          enqueueJob(db(), { agentId: agent.id, kind: 'subagent-run', payload: {}, now, runAt: now })
        }
        summary(root, 'Risultato da verificare')
        return
      }
      parallel++
      await Promise.resolve()
      if (currentMission() !== root) throw Error('Missing mission scope')
      usage(job.agent_id === left.id ? 1 : 2)
      if (job.agent_id === left.id && job.attempts === 1) throw Error('interrupted after usage')
    } }, () => {})
    worker.tick()
    await worker.drain()
    worker.tick()
    expect(parallel).toBe(2)
    await worker.drain()
    expect(info(root)).toMatchObject({ state: 'working', cost: 3, calls: 2 })
    expect(() => missionCommand(id, { action: 'approve', root, version: info(root).version, checked: [true, true] })).toThrow()
    now += 30_000
    worker.tick()
    await worker.drain()
    expect(info(root)).toMatchObject({ state: 'review', cost: 4, calls: 3 })
    worker.tick()
    await worker.drain()
    expect(info(root)).toMatchObject({ cost: 4, calls: 3 })
  })

  it('due obiettivi ravvicinati sullo stesso bot e chat libera restano distinti', async () => {
    const { id, start, info, summary, agent } = team()
    const first = missionCommand(id, { action: 'start', objective: 'Proposta Alfa, brief A: 10 ore a 40 euro',
      criteria: ['Totale 400 EUR', 'Bozza senza invio'], plan: '  Leggi il brief\nCalcola il prezzo  ' })
    const second = start('Listino Beta: A 100→106, B 100→105', ['Solo rincari >5%'])
    const normal = addGroupMessage({ groupId: id, authorKind: 'user', authorId: null, authorName: 'user', text: 'chat normale' })
    scheduleTurnsForMessage(normal, () => {})
    expect(readWindow(id, agent.id).messages.map(m => m.text)).toEqual(['chat normale'])
    const openings: string[] = []
    const worker = new JobWorker(db(), { now: Date.now, runJob: async (job, emit) => {
      await runGroupTurnJob(db(), {
        now: Date.now, interrupt: () => {}, armTimeout: () => () => {},
        runTurn: async (_agentId, text) => {
          openings.push(text)
          const root = currentMission()
          if (!root) return
          usage(root === first ? 0.02 : null)
          summary(root, root === first ? 'Bozza. Brief A, 10 × 40 = 400 EUR.' : 'Beta: A +6%, riga 1.')
        }
      }, job, emit)
    } }, () => {})
    missionCommand(id, { action: 'pause', root: first })
    worker.tick()
    await worker.drain()
    expect(info(first).state).toBe('paused')
    expect(info(second)).toMatchObject({ state: 'review', calls: 1, cost: null, unknown: 1 })
    expect(openings[0]).toContain('Solo rincari')
    expect(openings[0]).not.toMatch(/Alfa|chat normale/)
    missionCommand(id, { action: 'resume', root: first })
    for (let i = 0; i < 2; i++) { worker.tick(); await worker.drain() }
    expect(openings).toHaveLength(3)
    expect(openings[1]).toContain('Totale 400 EUR')
    expect(openings[1]).toContain('Calcola il prezzo')
    expect(openings[0]).not.toContain('Calcola il prezzo')
    expect(openings[1]).not.toMatch(/Beta|chat normale/)
    expect(info(first)).toMatchObject({ state: 'review', cost: 0.02, unknown: 0 })
    const approve = { action: 'approve' as const, root: first, version: info(first).version, checked: [true, true] }
    expect(() => missionCommand(id, { ...approve, checked: [true, false] })).toThrow()
    missionCommand(id, approve)
    expect(info(first).state).toBe('accepted')
    summary(first, 'Una nuova versione')
    expect(info(first).state).toBe('review')
    expect(() => missionCommand(id, approve)).toThrow()
    const reviewedVersion = info(first).version
    for (const checked of [[true], [true, 'false'], [true, false, false]]) {
      expect(() => missionCommand(id, { action: 'revise', root: first, version: reviewedVersion,
        feedback: 'Cita la pagina', checked: checked as boolean[] })).toThrow()
      expect(info(first).state).toBe('review')
    }
    for (const targets of [[], [2], [-1], [1, 1], [0.5], Array(1)]) {
      expect(() => missionCommand(id, {action: 'revise', root: first, version: reviewedVersion, targets, feedback: ''})).toThrow()
      expect(info(first).state).toBe('review')
    }
    const revision = missionCommand(id, { action: 'revise', root: first, targets: [1], checked: [true, false], version: info(first).version, feedback: 'Cita la pagina', plan: 'Ricontrolla la fonte' })
    expect(info(first).plan).toBe('Leggi il brief\nCalcola il prezzo')
    expect(info(revision).revisionTargets).toEqual([1])
    expect(info(revision).plan).toBe('Ricontrolla la fonte')
    summary(first, 'Riepilogo tardivo non valutato')
    expect(info(first)).toMatchObject({ state: 'revised', version: reviewedVersion, reviewedCriteria: [true, false], result: 'Una nuova versione' })
    expect(info(revision).reviewedCriteria).toBeNull()
    expect(db().prepare('SELECT decision, checks FROM mission_reviews WHERE root=? ORDER BY version').all(first))
      .toEqual([{ decision: 'accepted', checks: '[true,true]' }, { decision: 'revised', checks: '[true,false]' }])
    expect(info(revision)).toMatchObject({ previous: first, state: 'working', cost: 0.02 })
    worker.tick()
    await worker.drain()
    expect(openings.at(-1)).toContain('Cita la pagina')
    expect(openings.at(-1)).toContain('Ricontrolla la fonte')
    expect(openings.at(-1)).toContain('Una nuova versione')
    expect(openings.at(-1)).toContain('userChecked')
    expect(openings.at(-1)).toContain(JSON.stringify([{index:1, criterion:info(first).criteria[1]}]))
    expect(openings.at(-1)).not.toContain('Riepilogo tardivo')
    expect(info(first).cost).toBe(0.02)
    expect(info(revision)).toMatchObject({ calls: 2, cost: 0.02, unknown: 1 })
  })

  it('pins the comparison to the reviewed draft and rejects stale or missing change acknowledgements', () => {
    const { id, start, summary, info } = team()
    const finish = (r: number) => db().prepare("UPDATE jobs SET status='done' WHERE json_extract(payload_json,'$.missionId')=?").run(r)
    const first = start('Review amount')
    finish(first)
    summary(first, 'Totale 400 €')
    const before = info(first).version
    const next = missionCommand(id, { action:'revise', root:first, version:before, targets:[1], checked:[true,false], feedback:'Add date' })
    summary(first, 'Late 500 €')
    finish(next)
    summary(next, 'Totale 450 € domani')
    expect(info(next).comparison).toMatchObject({version:before, before:'Totale 400 €', removedNumbers:['400'], needsReview:true})
    const approval = {action:'approve' as const, root:next, checked:[true,true], version:info(next).version}
    expect(() => missionCommand(id, approval)).toThrow()
    expect(() => missionCommand(id, {...approval, comparedVersion:before+1})).toThrow()
    summary(next, 'Totale 460 € domani')
    expect(() => missionCommand(id, {...approval, comparedVersion:before})).toThrow()
    missionCommand(id, {...approval, version:info(next).version, comparedVersion:before})
    expect(info(next).state).toBe('accepted')
  })

  it('mantiene i confini dei turni di team tra revisione, ingresso e rientro dei membri', () => {
    const { id, agent, info, summary, start } = team()
    const member = createAgent('Revisore', 'Revisore')
    const late = createAgent('Nuovo', 'Nuovo')
    addGroupMember(id, member.id)
    const restricted = missionCommand(id, { action: 'start', objective: 'Privata', criteria: ['Verifica'], allowSpecialists: false })
    const original = start('Offerta')
    addGroupMember(id, late.id)
    expect(groupMemberIds(id, restricted)).toEqual([agent.id])
    expect(info(restricted).specialistCount).toBe(0)
    expect(groupMemberIds(id, original)).toContain(member.id)
    expect(groupMemberIds(id, original)).not.toContain(late.id)
    const mention = addGroupMessage({ groupId: id, rootId: restricted, depth: 1,
      authorId: agent.id, authorName: 'Ada', authorKind: 'agent', text: '@Revisore verifica' })
    expect(scheduleTurnsForMessage(mention, () => {}).jobs).toHaveLength(0)
    db().prepare("UPDATE jobs SET status='done' WHERE json_extract(payload_json,'$.missionId')=?").run(original)
    summary(original, 'Bozza')
    const revision = missionCommand(id, { action: 'revise', root: original, version: info(original).version, feedback: 'Rivedi' })
    expect(groupMemberIds(id, revision)).toEqual(groupMemberIds(id, original))
    removeGroupMember(id, member.id)
    addGroupMember(id, member.id)
    expect(groupMemberIds(id, revision)).toEqual([agent.id])
    expect(groupMemberIds(id)).toContain(member.id)
    expect(info(start('Nuova missione')).specialistCount).toBe(2)
  })

  it('il coordinatore delega, lo specialista risponde e solo la sintesi finale è verificabile', async () => {
    const { id, agent, start, info, summary } = team()
    const reviewer = createAgent('Controllo', 'Verifica i prezzi')
    updateAgent(reviewer.id, { providerId: 'fake', model: 'offline' })
    addGroupMember(id, reviewer.id)
    const root = start('Offerta per Beta', ['Cita riga 1'])
    const ran: string[] = []
    const worker = new JobWorker(db(), { now: Date.now, runJob: async (job, emit) => {
      await runGroupTurnJob(db(), {
        now: Date.now, interrupt: () => {}, armTimeout: () => () => {},
        runTurn: async (member, _text, _emit, _images, opts) => {
          expect(opts?.groupTurn?.rootId).toBe(root)
          ran.push(member)
          usage(1)
          if (ran.length === 3) {
            summary(root, 'Beta, riga 1')
            return
          }
          const msg = addGroupMessage({ groupId: id, rootId: root, depth: ran.length,
            authorId: member, authorName: member === reviewer.id ? 'Controllo' : 'Ada',
            authorKind: 'agent', text: ran.length === 1 ? '@Controllo verifica la fonte' : 'Beta, riga 1' })
          scheduleTurnsForMessage(msg, emit)
        }
      }, job, emit)
    } }, () => {})
    for (let i = 0; i < 3; i++) {
      expect(info(root).state).toBe('working')
      worker.tick()
      await worker.drain()
    }
    expect(ran).toEqual([agent.id, reviewer.id, agent.id])
    expect(info(root)).toMatchObject({ calls: 3, cost: 3, state: 'review', result: 'Beta, riga 1' })
  })

  it('isola i costi concorrenti, include figli e ignora le vecchie spese', async () => {
    const { id, start, info, agent } = team()
    usage(99)
    const a = start('A'), b = start('B')
    await Promise.all([a, b].map(root => inMission(root, async () => {
      await Promise.resolve()
      usage(root === a ? 1 : 2)
      if (root === a) {
        usage(null)
        const child = enqueueJob(db(), { agentId: agent.id, kind: 'subagent-run', payload: {}, now: 1, runAt: 1 })
        expect(child?.payload.missionId).toBe(a)
        const post = (initiator: string) => enqueueJob(db(), { agentId: agent.id, kind: 'user-message',
          payload: { initiator }, now: 1, runAt: 1 })
        expect(post('AGENT')?.payload.missionId).toBe(a)
        expect(post('USER')?.payload.missionId).toBeUndefined()
      }
    })))
    expect(info(a)).toMatchObject({ cost: 1, unknown: 1, calls: 2 })
    expect(info(b)).toMatchObject({ cost: 2, unknown: 0, calls: 1 })
    missionCommand(id, { action: 'cancel', root: a })
    expect(info(a).state).toBe('cancelled')
    expect(listJobs(db()).filter(j => j.payload.missionId === a).every(j => j.status === 'failed')).toBe(true)
    expect(info(b).state).toBe('working')
    expect(() => missionCommand(id, { action: 'resume', root: a })).toThrow()
    deleteGroup(db(), id)
    expect(teamMissions(id).size).toBe(0)
    expect(db().prepare('SELECT 1 FROM mission_usage WHERE root=?').get(a)).toBeUndefined()
  })

  it('binds multiple sources to each criterion and checks all original documents independently', async () => {
    const { id, summary, info } = team()
    const { extractDocument } = await import('../../main/agent/file-extract')
    const criteria = ['Price', 'Terms']
    const check = async (label: string, root = 0, version = 0) => {
      const result = await inspectMissionDocument(id, label + '.txt', Buffer.from(label+' quote').toString('base64'),
        label, 'quote', root, version, extractDocument)
      if ('error' in result) throw Error(result.error)
      return result.token
    }
    const sources = [
      { criterion: 0, citation: 'A', excerpt: 'quote', documentToken: await check('A') },
      { criterion: 0, citation: 'B', excerpt: 'quote', documentToken: await check('B') },
      { criterion: 1, citation: 'C' }, { criterion: null, citation: 'D' }
    ]
    const start = { action:'start', objective:'Check', criteria, sources } as const
    for (const criterion of [-1, 0.1, 2]) expect(() => missionCommand(id,
      {...start, sources:[{criterion, citation:'A'}]})).toThrow()
    expect(() => missionCommand(id, {...start, citation:'legacy'})).toThrow()
    const root = missionCommand(id, start)
    const finish = (r: number) => db().prepare("UPDATE jobs SET status='done' WHERE json_extract(payload_json,'$.missionId')=?").run(r)
    finish(root)
    summary(root, '«quote» [A] [B] [C] [D]')
    expect(info(root).state).toBe('incomplete')
    expect(info(root).sources.map(s => s.excerptMissing)).toEqual([false,true,false,false])
    const revise = {action:'revise' as const, root, version:info(root).version, feedback:''}
    expect(() => missionCommand(id, {...revise, targets:[1]})).toThrow()
    expect(() => missionCommand(id, {...revise, targets:[0], version:0})).toThrow()
    expect(() => missionCommand(id, {...revise, targets:[0], checked:[true,false]})).toThrow()
    const next = missionCommand(id, {...revise, targets:[0]})
    expect(info(next)).toMatchObject({ revisionTargets:[0], feedback:null, criteria, reviewedCriteria:null })
    finish(next)
    summary(next, '«quote» [A] «quote» [B] [C] [D]')
    const version = info(next).version
    expect(info(next).sources.map(s => s.criterion)).toEqual([0,0,1,null])
    const approve = (documentTokens: (string|null)[]) => missionCommand(id,
      {action:'approve', root:next, checked:[true,true], version, documentTokens})
    const a = await check('A', next, version)
    const b = await check('B', next, version)
    expect(() => approve([a,null,null,null])).toThrow()
    expect(() => approve([b,a,null,null])).toThrow()
    approve([a,b,null,null])
    expect(info(next).state).toBe('accepted')
  })

  it('reads legacy evidence as one mission-wide source', () => {
    const {id, info} = team()
    const root = missionCommand(id,{action:'start', objective:'Legacy',criteria:['Check']})
    db().prepare("UPDATE team_missions SET sources=NULL, citation='A', excerpt='text' WHERE root=?").run(root)
    expect(info(root).sources).toMatchObject([{criterion:null,citation:'A',excerpt:'text'}])
  })

  it('requires the original bytes and a check for this exact group, quote and draft', async () => {
    const { id, summary, info } = team()
    const { extractDocument } = await import('../../main/agent/file-extract')
    const original = 'local-only\nCaffè 40 €'
    const check = async (text: string, root = 0, version = 0, name = 'Costi.txt') =>
      inspectMissionDocument(id, name, Buffer.from(text).toString('base64'), 'A', 'Caffè 40 €', root, version, extractDocument)
    expect(await check('Caffè 50 €')).toEqual({error:'missing'})
    expect(await check(original, 0, 0, '../a.txt')).toEqual({error:'invalid'})
    expect(await check(original, 0, 0, 'a.exe')).toEqual({error:'invalid'})
    const proof = await check(original)
    if ('error' in proof) throw Error(proof.error)
    expect(proof.document).toMatchObject({name:'Costi.txt', unit:'line', position:2})
    const start = (excerpt: string) => missionCommand(id, {action:'start', objective:'Total', criteria:['Check'],
      citation:'A', excerpt, documentToken:proof.token})
    expect(() => start('Other')).toThrow()
    const root = start('Caffè 40 €')
    const finish = (r: number) => db().prepare("UPDATE jobs SET status='done' WHERE json_extract(payload_json,'$.missionId')=?").run(r)
    finish(root)
    summary(root, '«Caffè 40 €» [A]')
    const next = missionCommand(id, {action:'revise', root, version:info(root).version, feedback:'Check'})
    expect(info(next).document).toEqual(proof.document)
    expect(JSON.stringify(info(next))).not.toContain('local-only')
    finish(next)
    summary(next, '«Caffè 40 €» [A]')
    const approve = (documentToken?: string) => missionCommand(id, {action:'approve', root:next, checked:[true], version:info(next).version, documentToken})
    const verify = async (text: string) => {
      const result = await check(text, next, info(next).version)
      if ('error' in result) throw Error(result.error)
      return result.token
    }
    expect(() => approve()).toThrow()
    expect(() => approve(proof.token)).toThrow()
    const altered = await verify(original + '!')
    expect(() => approve(altered)).toThrow()
    const stale = await verify(original)
    summary(next, 'Updated «Caffè 40 €» [A]')
    expect(() => approve(stale)).toThrow()
    approve(await verify(original))
    expect(info(next).state).toBe('accepted')
  })

  it('checks a quote against its own source on each draft and preserves it across revisions', () => {
    const { id, summary, info } = team()
    const begin = (excerpt: string, citation?: string) => missionCommand(id,
      { action: 'start', objective: 'Alfa', criteria: ['Totale'], excerpt, citation })
    expect(() => begin('A')).toThrow()
    for (const bad of ['', 'a\nb', 'a'.repeat(301)]) expect(() => begin(bad, 'A')).toThrow()
    const root = begin('Caffè 40 €', 'A')
    const finish = (r: number) => db().prepare("UPDATE jobs SET status='done' WHERE json_extract(payload_json,'$.missionId')=?").run(r)
    finish(root)
    const approve = (r: number) => missionCommand(id, { action: 'approve', root: r, version: info(r).version, checked: [true] })
    for (const bad of ['«Caffè 41 €» [A]', '«Caffè 40 €» [B] e [A]', '[A]']) {
      summary(root, bad)
      expect(info(root)).toMatchObject({state: 'incomplete', citationMissing: false, excerptMissing: true})
      expect(() => approve(root)).toThrow()
    }
    const next = missionCommand(id, { action: 'revise', root, version: info(root).version, feedback: 'Correggi' })
    finish(next)
    summary(next, '«Caffe\u0300 40 €» [A]')
    expect(info(next)).toMatchObject({state: 'review', excerpt: 'Caffè 40 €', excerptMissing: false})
    approve(next)
    summary(next, '«Caffè 30 €» [A]')
    expect(info(next).state).toBe('incomplete')
  })

  it('blocca la consegna priva della citazione richiesta e la rivaluta per ogni versione', () => {
    const { id, summary, info } = team()
    const start = (citation: string) => missionCommand(id, { action: 'start', objective: 'Alfa', citation, criteria: ['Totale'] })
    for (const invalid of [' ', 'a[b]', 'A\nB', 'a'.repeat(121)]) expect(() => start(invalid)).toThrow()
    const root = start(' Brief A ')
    const finish = (r: number) => db().prepare("UPDATE jobs SET status='done' WHERE json_extract(payload_json,'$.missionId')=?").run(r)
    finish(root)
    summary(root, '400 € [Brief AB]')
    expect(info(root)).toMatchObject({ state: 'incomplete', citation: 'Brief A', citationMissing: true })
    const approve = (r: number) => missionCommand(id, { action: 'approve', root: r, version: info(r).version, checked: [true] })
    expect(() => approve(root)).toThrow()
    const next = missionCommand(id, { action: 'revise', root, version: info(root).version, feedback: 'Cita il brief' })
    finish(next)
    summary(next, '400 € [Brief A]')
    expect(info(next)).toMatchObject({ state: 'review', citation: 'Brief A', citationMissing: false })
    approve(next)
    expect(info(next).state).toBe('accepted')
    summary(next, 'Nuova versione senza fonte')
    expect(info(next).state).toBe('incomplete')
    expect(() => approve(next)).toThrow()
  })

  it('criteri obbligatori, niente decisioni tra team diversi o senza consegna', () => {
    const { id, start, info } = team()
    expect(() => start('A', [])).toThrow()
    expect(() => missionCommand(id, { action: 'start', objective: 'A', criteria: ['B'], plan: 'a'.repeat(1501) })).toThrow()
    expect(teamMissions(id).size).toBe(0)
    const root = start('A')
    expect(() => missionCommand(team().id, { action: 'cancel', root })).toThrow()
    expect(() => missionCommand(id, { action: 'approve', root, version: 0, checked: [true, true] })).toThrow()
    expect(info(root).state).toBe('working')
  })

  it('apre un profilo senza la colonna del piano e conserva obiettivo, criteri e pausa', async () => {
    const { id, start } = team()
    const root = start('Verifica i prezzi', ['Indica le fonti'])
    missionCommand(id, { action: 'pause', root })
    const older = mkdtempSync(join(dir, 'older-'))
    const file = join(older, 'sandbot.db')
    db().prepare('VACUUM INTO ?').run(file)
    // Snapshot the matching witness with no intervening writes. The missing
    // witness rejection has its own integration test in revocation-checkpoint.
    db().prepare('VACUUM checkpoint INTO ?').run(join(older, 'permissions-checkpoint.sqlite'))
    const snapshot = new DatabaseSync(file)
    try {
      snapshot.exec('ALTER TABLE team_missions DROP COLUMN proposal_route; ALTER TABLE team_missions DROP COLUMN plan; ALTER TABLE team_missions DROP COLUMN citation; ALTER TABLE team_missions DROP COLUMN excerpt; ALTER TABLE team_missions DROP COLUMN document; ALTER TABLE team_missions DROP COLUMN sources; ALTER TABLE team_missions DROP COLUMN revision_targets')
    } finally {
      snapshot.close()
    }
    vi.resetModules()
    const store = await import('../../main/store/db')
    store.setDataDir(older)
    const migrated = await import('../../main/store/missions')
    try {
      expect(migrated.teamMissions(id).get(root)).toMatchObject({ state: 'paused', criteria: ['Indica le fonti'], plan: null, citation: null, excerpt: null, document: null })
      expect(store.db().prepare('SELECT text FROM group_messages WHERE id=?').get(root)?.text).toBe('Verifica i prezzi')
    } finally {
      store.db().close()
      vi.resetModules()
    }
  })

  it('riprende la missione dal database dopo il riavvio senza sbloccare la coda da sola', async () => {
    const { id, start } = team()
    const root = start('Incarico sospeso')
    missionCommand(id, { action: 'pause', root })
    vi.resetModules()
    const store = await import('../../main/store/db')
    store.setDataDir(dir)
    const reopened = await import('../../main/store/missions')
    try {
      expect(reopened.teamMissions(id).get(root)?.state).toBe('paused')
      reopened.missionCommand(id, { action: 'resume', root })
      expect(reopened.teamMissions(id).get(root)?.state).toBe('working')
    } finally {
      store.db().close()
      vi.resetModules()
    }
  })
})

describe('independent delivery review', () => {
  const finish = (root: number) => db().prepare("UPDATE jobs SET status='done' WHERE json_extract(payload_json,'$.missionId')=?").run(root)
  it.each(['INSERT ON mission_quality', 'INSERT ON jobs', 'UPDATE ON mission_quality', 'INSERT ON mission_decisions'])(
    'does not acknowledge an ignored review change: %s', operation => {
      const { id, start, summary, info } = team()
      const root = start('Alfa', ['Delivery'])
      const version = summary(root, 'Delivery in June').id
      finish(root)
      const inspect = { action: 'inspect' as const, root, version }
      const decision = { action: 'resolve-check' as const, root, version, criterion: 0, evidence: 'June', reason: 'Confirmed' }
      const requesting = operation === 'INSERT ON mission_quality' || operation === 'INSERT ON jobs'
      if (!requesting) {
        missionCommand(id, inspect)
        finish(root)
      }
      db().exec('CREATE TEMP TRIGGER skip_review BEFORE ' + operation + ' BEGIN SELECT RAISE(IGNORE); END')
      try {
        expect(() => missionCommand(id, requesting ? inspect : decision)).toThrow()
      } finally {
        db().exec('DROP TRIGGER skip_review')
      }
      expect(info(root).decisions).toEqual([])
      const row = db().prepare('SELECT report FROM mission_quality WHERE root=?').get(root)
      if (requesting) {
        expect(row).toBeUndefined()
        expect(listJobs(db()).some(j => j.payload.missionId === root && j.kind === 'mission-quality')).toBe(false)
        missionCommand(id, inspect)
        finish(root)
      } else {
        expect(row?.report).toBeNull()
      }
      missionCommand(id, decision)
      expect(info(root).decisions).toHaveLength(1)
    }
  )

  it.each(['issue', 'failed', 'uncertain', 'interrupted'])('requires version-bound human evidence after %s', async mode => {
    const { reviewDelivery } = await import('../mission-quality')
    const { id, start, summary, info } = team()
    const root = start('Review', ['Delivery'])
    const version = summary(root, 'Delivery in June').id
    finish(root)
    missionCommand(id, { action: 'inspect', root, version })
    const job = listJobs(db()).find(j => j.payload.missionId === root && j.kind === 'mission-quality')!
    if (mode !== 'interrupted') await reviewDelivery(db(), job, async () => JSON.stringify([
      { criterion: 0, status: mode, evidence: 'June', reason: 'Check the month' }
    ]))
    finish(root)
    const accept = { action: 'approve' as const, root, version, checked: [true] }
    expect(() => missionCommand(id, accept)).toThrow()
    const decision = { action: 'resolve-check' as const, root, version, criterion: 0, evidence: 'June', reason: 'Brief specifies June' }
    for (const change of [{ criterion: 1 }, { version: version-1 }, { evidence: 'May' }, { reason: ' ' }]) {
      expect(() => missionCommand(id, { ...decision, ...change })).toThrow()
    }
    missionCommand(id, decision)
    expect(() => missionCommand(id, decision)).toThrow()
    expect(info(root)).toMatchObject({ state: 'review', correctionsLeft: 2, decisions: [
      { criterion: 0, evidence: 'June', reason: decision.reason, kind: mode === 'issue' ? 'dispute' : 'manual' }
    ] })
    missionCommand(id, accept)
    expect(info(root).state).toBe('accepted')
    summary(root, 'Delivery in July')
    expect(info(root)).toMatchObject({ decisions: [], needsInspection: true })
    expect(() => missionCommand(id, decision)).toThrow()
  })

  it('rejects empty and citation-only deliveries', () => {
    const { id, info, summary } = team()
    const root = missionCommand(id, { action: 'start', objective: 'Proposal', criteria: ['Total'],
      sources: [{ criterion: 0, citation: 'Brief' }] })
    finish(root)
    for (const text of ['[Brief].', '[Brief] [Brief]']) {
      const version = summary(root, text).id
      expect(info(root).state).toBe('incomplete')
      expect(() => missionCommand(id, {action:'approve', root, version, checked:[true]})).toThrow()
    }
  })

  it('keeps arithmetic errors blocking when the reviewer job disappears', () => {
    const { id, summary, info } = team()
    const root = missionCommand(id, { action: 'start', objective: 'Total', criteria: ['Total'],
      sources: [{ criterion: 0, citation: 'Brief', excerpt: '10 hours at 40' }] })
    const version = summary(root, '10 × 40 = 410. «10 hours at 40» [Brief]').id
    finish(root)
    missionCommand(id, { action: 'inspect', root, version })
    finish(root)
    expect(info(root)).toMatchObject({ quality: { mode: 'failed', checks: [{status:'issue'}] }, requiredDecisions:[null] })
    expect(() => missionCommand(id, {action:'approve', root, version, checked:[true]})).toThrow()
  })

  it('reviews only the current explicit correction and keeps checking the entire new draft', async () => {
    const { reviewDelivery } = await import('../mission-quality')
    const { id, info, summary } = team()
    const objective = 'Alfa by December 23'
    const criteria = ['Date', 'Date']
    let root = missionCommand(id, { action: 'start', objective, criteria })
    let version = summary(root, 'Private earlier draft').id
    finish(root)
    for (const [feedback, targets, delivery, expected] of [
      ['Move to December 27', [1], 'December 27', { correction: 'Move to December 27', revisionTargets: [{ index: 1, criterion: 'Date' }] }],
      ['', [0], 'December 25 and 27', { correction: null, revisionTargets: [{ index: 0, criterion: 'Date' }] }]
    ] as const) {
      root = missionCommand(id, { action: 'revise', root, version, feedback, targets: [...targets] })
      version = summary(root, delivery).id
      finish(root)
      missionCommand(id, { action: 'inspect', root, version })
      const job = listJobs(db()).find(j => j.payload.missionId === root && j.kind === 'mission-quality')!
      let received
      await reviewDelivery(db(), job, async input => {
        received = JSON.parse(input)
        return JSON.stringify(criteria.map((_, criterion) => ({ criterion, status: 'supported', evidence: delivery, reason: 'OK' })))
      })
      expect(received).toEqual({ objective, criteria, ...expected, delivery })
      finish(root)
      expect(info(root)).toMatchObject({ state: 'review', quality: { mode: 'model' } })
    }
  })

  it('counts explicit correction text toward the review limit without truncating the draft', async () => {
    const { reviewDelivery } = await import('../mission-quality')
    const { id, info, summary } = team()
    const first = missionCommand(id, { action: 'start', objective: 'Alfa', criteria: ['Date'] })
    const prior = summary(first, 'Earlier draft').id
    finish(first)
    const root = missionCommand(id, { action: 'revise', root: first, version: prior, feedback: 'X'.repeat(1000) })
    const version = summary(root, 'A'.repeat(23000)).id
    finish(root)
    missionCommand(id, { action: 'inspect', root, version })
    const job = listJobs(db()).find(j => j.payload.missionId === root && j.kind === 'mission-quality')!
    let called = false
    await reviewDelivery(db(), job, async () => { called = true; return null })
    expect(called).toBe(false)
    finish(root)
    expect(info(root).quality?.mode).toBe('failed')
  })

  it.each(['supported', 'offline', 'lost'])('allows targeted repair of the wrong cited line with reviewer %s', async mode => {
    const { reviewDelivery } = await import('../mission-quality')
    const { id, info, summary } = team()
    const sources = ['100 ore a 40 euro', '100 pezzi a 40 euro'].map((excerpt, criterion) =>
      ({ criterion, excerpt, citation: criterion ? 'B' : 'A' }))
    const root = missionCommand(id, { action: 'start', objective: 'Alfa', criteria: ['Hours', 'Parts'], sources })
    const version = summary(root, '«100 ore a 40 euro» [A] 100 × 40 = 4000\n«100 pezzi a 40 euro» [B] 100 × 40 = 4100').id
    finish(root)
    missionCommand(id, { action: 'inspect', root, version })
    const job = listJobs(db()).find(j => j.payload.missionId === root && j.kind === 'mission-quality')!
    if (mode !== 'lost') await reviewDelivery(db(), job, async () => mode === 'offline' ? null :
      JSON.stringify(['4000', '4100'].map((evidence, criterion) => ({ criterion, evidence, status: 'supported', reason: 'OK' }))))
    finish(root)
    expect(info(root).quality?.checks.filter(c => c.status === 'issue').map(c => c.criterion)).toEqual([1])
    expect(() => missionCommand(id, { action: 'approve', root, version, checked: [true, true] })).toThrow()
    const revise = { action: 'revise' as const, root, version, feedback: '' }
    expect(() => missionCommand(id, { ...revise, targets: [0] })).toThrow()
    const next = missionCommand(id, { ...revise, targets: [1] })
    expect(info(next).criteria).toEqual(['Hours', 'Parts'])
  })

  it('pins evidence, rejects a bad calculation despite model support and enforces the family limit', async () => {
    const { reviewDelivery } = await import('../mission-quality')
    const { id, info, summary } = team()
    const root = missionCommand(id, { action: 'start', objective: 'Proposal', criteria: ['Total', 'Terms'],
      sources: [{ criterion: 0, citation: 'Brief', excerpt: '10 ore a 40 euro' }] })
    const draft = 'A'.repeat(12000) + ' 10 ore × 40 € = 410 €. «10 ore a 40 euro» [Brief]. Terms'
    const version = summary(root, draft).id
    finish(root)
    const inspect = { action: 'inspect' as const, root, version }
    expect(() => missionCommand(id, { ...inspect, version: version - 1 })).toThrow()
    missionCommand(id, inspect)
    expect(() => missionCommand(id, inspect)).toThrow()
    const job = listJobs(db()).find(j => j.payload.missionId === root && j.kind === 'mission-quality')!
    const approve = { action: 'approve' as const, root, version, checked: [true, true] }
    expect(() => missionCommand(id, approve)).toThrow()
    await inMission(root, () => reviewDelivery(db(), job, async input => {
      expect(Object.keys(JSON.parse(input))).toEqual(['objective','criteria','sources','delivery'])
      usage(0)
      return JSON.stringify(['410', 'Terms'].map((evidence, criterion) => ({ criterion, status: 'supported', evidence, reason: 'OK' })))
    }))
    finish(root)
    expect(info(root)).toMatchObject({ calls: 1, cost: 0, state: 'review', quality: { mode: 'model', checks: [
      { criterion: 0, status: 'issue', evidence: '10 ore × 40 € = 410', reason: '10 × 40 = 400' },
      { criterion: 1, status: 'supported' }
    ] } })
    expect(() => missionCommand(id, inspect)).toThrow()
    expect(() => missionCommand(id, approve)).toThrow()
    expect(() => missionCommand(id, { action: 'resolve-check', root, version, criterion: 0,
      evidence: '410', reason: 'Looks right' })).toThrow()
    const revise = { action: 'revise' as const, root, version, feedback: '', targets: [0] }
    expect(() => missionCommand(id, { ...revise, targets: [1] })).toThrow()
    const second = missionCommand(id, revise)
    expect(info(second)).toMatchObject({ quality: null, correctionsLeft: 1 })
    const v2 = summary(second, draft.replace('410', '400')).id
    finish(second)
    const third = missionCommand(id, { ...revise, root: second, version: v2 })
    const v3 = summary(third, draft.replace('410', '400')).id
    finish(third)
    expect(() => missionCommand(id, { ...revise, root: third, version: v3 })).toThrow(/limit/)
    expect(info(third)).toMatchObject({ state: 'review', correctionsLeft: 0 })
    expect(info(third).needsInspection).toBe(true)
    expect(() => missionCommand(id, { ...approve, root: third, version: v3 })).toThrow()
    missionCommand(id, { ...inspect, root: third, version: v3 })
    const last = listJobs(db()).find(j => j.payload.missionId === third && j.kind === 'mission-quality')!
    await reviewDelivery(db(), last, async () => null)
    finish(third)
    expect(info(third).quality).toEqual({ mode: 'calculations', checks: [] })
    missionCommand(id, { ...approve, root: third, version: v3 })
  })

  it('leaves decisions to the user on malformed, invented or missing evidence and drops stale reports', async () => {
    const { reviewDelivery } = await import('../mission-quality')
    for (const result of ['oops', '[]', '[{"criterion":0,"status":"issue","evidence":"invented","reason":"bad"}]']) {
      const { id, info, start, summary } = team()
      const root = start('Review', ['Check'])
      const version = summary(root, 'Actual').id
      finish(root)
      missionCommand(id, { action: 'inspect', root, version })
      const job = listJobs(db()).find(j => j.payload.missionId === root && j.kind === 'mission-quality')!
      await reviewDelivery(db(), job, async () => result)
      finish(root)
      expect(info(root)).toMatchObject({ state: 'review', quality: { mode: 'failed', checks: [] } })
      summary(root, 'Replacement')
      expect(info(root).quality).toBeNull()
      missionCommand(id, { action: 'cancel', root })
    }
  })
})

describe('recovering a coordinator post', () => {
  function attempt(citation?: string) {
    const { id, agent, info, summary } = team()
    const root = missionCommand(id, { action: 'start', objective: 'Draft only', criteria: ['Costs', 'Evidence'],
      ...(citation ? { citation, excerpt: '8 ore a 35 euro' } : {}) })
    const post = (text: string, authorId = agent.id) => addGroupMessage({
      groupId: id, rootId: root, depth: 1, authorKind: 'agent', authorId, authorName: 'Ada', text
    }).id
    const finish = () => {
      db().prepare("UPDATE group_turns SET outcome='SENT', started_at=0, ended_at=? WHERE source_message_id=?").run(Date.now(), root)
      db().prepare("UPDATE jobs SET status='done' WHERE json_extract(payload_json,'$.missionId')=?").run(root)
    }
    const recover = (message: number) => missionCommand(id, { action: 'recover', root, message })
    return { id, root, post, finish, recover, read: () => info(root), summary }
  }

  const proposal = 'Preventivo Iris (bozza)\n8 ore × 35 € = 280 €\n«8 ore a 35 euro» [Scheda R]\nNessun invio.'
  const prices = [
    '# Confronto prezzi', '| Codice | Prima | Dopo | Delta |', '|---|---|---|---|',
    '| P | 200 | 212 | **+6%** |', '| Q | 200 | 210 | +5% |', '| R | 12 | 12 | 0% |',
    '| S | — | 9 | nuovo |', '| T | 7 | — | rimosso |', '| U | 0 | 3 | base zero |',
    'Solo P supera il 5%.'
  ].join('\n')

  it.each([proposal, prices])('keeps post identity, checks and budget for draft %#', text => {
    const { id, root, post, finish, recover, read } = attempt(text === proposal ? 'Scheda R' : undefined)
    const message = post(text)
    expect(() => recover(message)).toThrow()
    finish()
    const before = read()
    expect(before).toMatchObject({ state: 'incomplete', version: 0, result: null })
    expect(before.candidate).toEqual({ message, text })
    expect(() => recover(attempt().post(text))).toThrow()
    const jobs = listJobs(db()).length
    recover(message)
    expect(read()).toMatchObject({ state: 'review', result: text, version: message, calls: before.calls,
      correctionsLeft: before.correctionsLeft, criteria: before.criteria, sources: before.sources })
    expect(read().candidate).toBeUndefined()
    expect(() => recover(message)).toThrow()
    expect(listJobs(db())).toHaveLength(jobs)
    expect(db().prepare('SELECT id FROM group_messages WHERE root_id=? AND id<>?').all(root, root)).toEqual([{id: message}])
    const approve = (version: number, checked = [true, true]) => missionCommand(id, { action: 'approve', root, version, checked })
    expect(() => approve(0)).toThrow()
    expect(() => approve(message, [true, false])).toThrow()
    approve(message)
    expect(read().state).toBe('accepted')
  })

  it('never falls back to an earlier post or overwrites a delivery', () => {
    const { root, post, finish, recover, read, summary } = attempt()
    const old = post('Working on it')
    finish()
    const handoff = post('@tutti check this')
    finish()
    expect(() => recover(handoff)).toThrow()
    const other = post(prices, 'other')
    finish()
    expect(() => recover(other)).toThrow()
    expect(read().candidate).toBeUndefined()
    const latest = post(prices)
    finish()
    expect(read().candidate?.message).toBe(latest)
    expect(() => recover(old)).toThrow()
    summary(root, 'Explicit draft')
    expect(() => recover(latest)).toThrow()
    expect(read().result).toBe('Explicit draft')
  })

  it('rejects interrupted turns, paused attempts and cancelled previews', () => {
    const { id, root, post, finish, read, recover } = attempt()
    const message = post(prices)
    missionCommand(id, { action: 'pause', root })
    finish()
    expect(() => recover(message)).toThrow()
    missionCommand(id, { action: 'resume', root })
    db().prepare("UPDATE group_turns SET outcome='TIMEOUT' WHERE source_message_id=?").run(root)
    expect(() => recover(message)).toThrow()
    finish()
    expect(read().candidate?.message).toBe(message)
    missionCommand(id, { action: 'cancel', root })
    expect(() => recover(message)).toThrow()
    expect(read().version).toBe(0)
  })

  it('isolates concurrent attempts even with identical coordinator and content', () => {
    const { id, agent, start } = team()
    const create = (name: string) => {
      const root = start(name)
      const message = addGroupMessage({ groupId: id, rootId: root, depth: 1, authorKind: 'agent',
        authorId: agent.id, authorName: 'Ada', text: prices }).id
      db().prepare("UPDATE group_turns SET outcome='SENT', started_at=0, ended_at=? WHERE source_message_id=?").run(Date.now(), root)
      db().prepare("UPDATE jobs SET status='done' WHERE json_extract(payload_json,'$.missionId')=?").run(root)
      return { root, message }
    }
    const first = create('First')
    const second = create('Second')
    expect(() => missionCommand(id, { action: 'recover', root: first.root, message: second.message })).toThrow()
    missionCommand(id, { action: 'recover', ...first })
    expect(teamMissions(id).get(second.root)?.candidate?.message).toBe(second.message)
  })

  it('keeps missing evidence blocking and binds the correction to the same draft', () => {
    const { id, root, post, finish, recover, read } = attempt('Scheda R')
    const message = post('Totale 280 € [Scheda R]')
    finish()
    recover(message)
    expect(read()).toMatchObject({ state: 'incomplete', excerptMissing: true, version: message })
    expect(() => missionCommand(id, { action: 'approve', root, version: message, checked: [true, true] })).toThrow()
    missionCommand(id, { action: 'revise', root, version: message, feedback: 'Quote the source' })
    expect(read().state).toBe('revised')
    expect(() => recover(message)).toThrow()
  })
})

it.each(['family', 'coordinator', 'state', 'legacy', 'empty', 'ambiguous', 'missing-version'])(
  'keeps unverified previous drafts out of the correction and comparison (%s)', async mode => {
    const { id, start, summary, info } = team()
    const first = start('Alfa')
    db().prepare("UPDATE jobs SET status='done' WHERE json_extract(payload_json,'$.missionId')=?").run(first)
    if (mode !== 'empty') summary(first, 'Unverified-991')
    const root = missionCommand(id, { action: 'revise', root: first, version: info(first).version,
      feedback: 'Correct the date' })
    const late = summary(first, 'Late-992')
    if (mode === 'ambiguous') db().prepare(`INSERT INTO mission_reviews(root,version,decision,checks,reviewed_at)
      SELECT root,?,decision,checks,reviewed_at FROM mission_reviews WHERE root=?`).run(late.id, first)
    if (mode === 'missing-version') db().prepare('UPDATE mission_reviews SET version=? WHERE root=?').run(root, first)
    if (mode === 'legacy') db().prepare('DELETE FROM mission_reviews WHERE root=?').run(first)
    if (mode === 'family') db().prepare('UPDATE team_missions SET family=? WHERE root=?').run(root, first)
    if (mode === 'state') db().prepare("UPDATE team_missions SET state='open' WHERE root=?").run(first)
    if (mode === 'coordinator') {
      const other = createAgent('Other', 'Other')
      db().prepare('UPDATE team_missions SET coordinator=? WHERE root=?').run(other.id, first)
      db().prepare('UPDATE group_messages SET author_id=? WHERE root_id=? AND summary=1').run(other.id, first)
    }
    const job = listJobs(db()).find(j => j.payload.missionId === root)!
    let prompt = ''
    await runGroupTurnJob(db(), { now: Date.now, interrupt: () => {}, armTimeout: () => () => {},
      runTurn: async (_, opening) => { prompt = opening; summary(root, 'Corrected') }
    }, job, () => {})
    db().prepare("UPDATE jobs SET status='done' WHERE id=?").run(job.id)
    expect(prompt).toContain('Correct the date')
    expect(prompt).not.toMatch(/Unverified-991|Late-992/)
    if (mode === 'empty') expect(prompt).toContain('"missingDelivery":true')
    else expect(prompt).not.toContain('"previousReview":')
    expect(info(root).comparison).toBeNull()
  })

it.each([
  ['prices.csv', 'XP,212,0\nP,212,0', 2],
  ['prices.CSV', 'XP,212,0\r\nP,212,0\r\nP,212,0\r\n', 2],
  ['prices.csv', 'P,212,0\nXP,212,0', 1],
  ['prices.csv', 'heading\nXP,212,0', 2],
  ['prices.txt', 'XP,212,0\nP,212,0', 1]
] as const)('locates the quoted physical line in %s with %j', async (name, body, position) => {
  const { extractDocument } = await import('../../main/agent/file-extract')
  const result = await inspectMissionDocument(1, name, Buffer.from(body).toString('base64'),
    'V2', 'P,212,0', 0, 0, extractDocument)
  expect(result).toMatchObject({ document: { unit: 'line', position } })
})
