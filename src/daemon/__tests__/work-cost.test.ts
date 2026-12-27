import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../test-tmp'
import { teamWork, workCost } from '../../shared/work-cost'
import { recordCall } from '../../main/agent/call-usage'
import { appendEntry, createAgent, db, getEntries, modelUsageSummary, setDataDir, usageWorkCount, workCosts } from '../../main/store/db'
import { addGroupMessage, createGroup, scheduleTurnsForMessage } from '../../main/store/groups'
import { enqueueJob, type Job } from '../../main/store/jobs'
import { JobWorker } from '../worker'

let dir: string
beforeAll(() => { dir = mkdtempSync(join(TEST_TMP_BASE + '/', 'sandbot-work-cost-')); setDataDir(dir); db() })
afterAll(() => { db().close(); rmSync(dir, { recursive: true, force: true }) })
beforeEach(() => db().exec('DELETE FROM jobs; DELETE FROM model_usage; DELETE FROM entries'))

const spend = (agentId: string, tokens: number, costUsd: number | null) =>
  recordCall({ agentId, providerId: 'p', providerKind: 'k', model: 'm', source: 'turn' }, { input: tokens, output: 0, costUsd } as never)
const say = (agentId: string) =>
  appendEntry({ agentId, kind: 'send-message', role: 'assistant', content: 'x', meta: { message: { type: 'text', text: 'x' }, final: true } })
const queue = (agentId: string, payload: Record<string, unknown>, kind: Job['kind'] = 'user-message') =>
  enqueueJob(db(), { agentId, kind, payload, runAt: 0, now: 0 })!

async function work(run: (job: Job) => void | Promise<void>) {
  const worker = new JobWorker(db(), { now: Date.now, runJob: async job => run(job), maxSubagentLeases: () => 3 }, () => undefined, 120_000, 0)
  const waiting = () => db().prepare("SELECT 1 FROM jobs WHERE status='queued'").get()
  for (let i = 0; i < 10 && waiting(); i++) { worker.tick(); await worker.drain() }
  expect(waiting()).toBeUndefined()
}
const keyOf = (agentId: string) => getEntries(agentId).findLast(e => e.kind === 'send-message')!.meta!.workKey as string
const total = (key: string, agentId?: string) => workCost(workCosts([key]).rows, key, agentId)

describe('the cost of a job', () => {
  it('includes the bots it called on, and no other job running meanwhile', async () => {
    const [a, b, c] = ['Ada', 'Bea', 'Cam'].map(name => createAgent(name, '').id)
    queue(a, { text: 'go' })
    queue(c, { text: 'something else' })
    await work(job => {
      if (job.agent_id === c) { spend(c, 999, 9); say(c) }
      else if (job.agent_id === b) { spend(b, 20, 0.02); say(b); queue(a, { text: 'done', initiator: 'AGENT' }) }
      else {
        spend(a, 10, 0.01); say(a)
        if (!job.payload.initiator) {
          queue(b, { text: 'help', initiator: 'AGENT' })
          expect(workCosts([keyOf(a)]).running).toEqual([keyOf(a)])
        }
      }
    })
    expect(keyOf(b)).toBe(keyOf(a))
    expect(workCosts([keyOf(a)]).running).toEqual([])
    expect(total(keyOf(a), a)).toMatchObject({ tokens: 40, partial: false })
    expect(total(keyOf(a), a)!.usd).toBeCloseTo(0.04)
    expect(total(keyOf(a), b)).toEqual({ usd: 0.02, tokens: 20, partial: false })
    expect(total(keyOf(c), c)).toEqual({ usd: 9, tokens: 999, partial: false })
    // Together the jobs account for every recorded call.
    expect(modelUsageSummary().reduce((n, r) => n + r.input, 0)).toBe(1039)
  })

  it('goes on through the answer to a card, an expired request taken up again and the wake-up after helpers', async () => {
    const a = createAgent('Dan', '').id
    queue(a, { text: 'go' })
    await work(() => { spend(a, 10, null); say(a) })
    const key = keyOf(a), card = getEntries(a).at(-1)!.id
    queue(a, { text: 'yes', respondedTo: card })
    queue(a, { text: 'helpers done', initiator: 'SUBAGENTS_DONE', extraMeta: { parentEntryId: card } })
    queue(a, { text: 'again', initiator: 'APPROVAL_RESUMED', extraMeta: { resumeOf: card } })
    queue(a, { text: 'another request' })
    await work(() => { spend(a, 10, null); say(a) })
    expect(getEntries(a).filter(e => e.meta?.workKey === key)).toHaveLength(4)
    expect(keyOf(a)).not.toBe(key)
    expect(total(key, a)).toEqual({ usd: null, tokens: 40, partial: false })
  })

  it('says when a call has no known usage or price', async () => {
    const a = createAgent('Eva', '').id
    const run = async (...calls: Array<() => void>) => { queue(a, { text: 'go' }); await work(() => { calls.forEach(f => f()); say(a) }); return total(keyOf(a), a) }
    const silent = () => recordCall({ agentId: a, providerId: 'p', providerKind: 'k', model: 'm', source: 'turn' }, undefined)
    expect(await run(() => spend(a, 5, 0.5), () => spend(a, 5, null))).toEqual({ usd: 0.5, tokens: 10, partial: true })
    expect(await run(() => spend(a, 5, null), silent)).toEqual({ usd: null, tokens: 5, partial: true })
  })

  it('adds up every turn of one team request', async () => {
    const [a, b] = ['Fay', 'Gus'].map(name => createAgent(name, '').id)
    const group = createGroup('Team', '', 'user', [a, b], a)
    const ask = () => {
      const m = addGroupMessage({ groupId: group.id, authorKind: 'user', authorId: null, authorName: 'x', text: '@Fay @Gus go' })
      expect(scheduleTurnsForMessage(m, () => undefined).jobs).toHaveLength(2)
      return teamWork(group.id, m.id)
    }
    const first = ask()
    await work(job => spend(job.agent_id, 10, 0.1))
    db().exec("UPDATE group_turns SET started_at=1, ended_at=1, outcome='PASS'")
    const second = ask()
    await work(job => spend(job.agent_id, 1, 0.1))
    expect(total(first)).toEqual({ usd: 0.2, tokens: 20, partial: false })
    expect(total(second)?.tokens).toBe(2)
  })

  it('counts the jobs of a period once each, and keeps apart the calls of no job', async () => {
    const [a, b] = ['Eve', 'Fay'].map(name => createAgent(name, '').id)
    queue(a, { text: 'go' })
    queue(b, { text: 'something else' })
    await work(job => { spend(job.agent_id, 1, 0); spend(job.agent_id, 1, 0) })
    spend(a, 1, 0)
    expect(usageWorkCount()).toEqual({ works: 2, callsOutside: 1 })
    db().prepare('UPDATE model_usage SET at = 5 WHERE agent_id = ?').run(b)
    expect(usageWorkCount(5, 5)).toEqual({ works: 1, callsOutside: 0 })
    expect(usageWorkCount(6)).toEqual({ works: 1, callsOutside: 1 })
    expect(usageWorkCount(0, 4)).toEqual({ works: 0, callsOutside: 0 })
  })
})
