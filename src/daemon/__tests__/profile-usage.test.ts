import { DatabaseSync } from 'node:sqlite'
import { profileSupervisor } from '../profile-supervisor'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { TEST_TMP_BASE } from '../../test-tmp'
import { beginCall } from '../../main/agent/call-usage'
import { createAgent, db, modelUsageSummary, setDataDir } from '../../main/store/db'
import { acceptChat } from '../../main/store/delivery'
import { claimDueJobs, enqueueJob, getJobById, recoverExpiredLeases } from '../../main/store/jobs'
import { type UsageCheck, installProfileUsage, reconcileProfileUsage, revokeProfileUsageSender, runProfileJob } from '../../main/store/profile-usage'
import { withAttempt } from '../../main/store/attempt'

const sender = 'a'.repeat(64)
const peer = 'b'.repeat(64)
const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-profile-usage-'))
const ledger = new DatabaseSync(join(dir, 'supervisor'))
const parent = profileSupervisor('test', 'offline', ledger, 'enroll')
const epochDB = new DatabaseSync(join(dir, 'supervisor.epoch'), { readOnly: true })
beforeAll(() => {
  setDataDir(dir)
  installProfileUsage(db())
})
afterAll(() => {
  epochDB.close()
  ledger.close()
  db().close()
  rmSync(dir, { recursive: true, force: true })
})

function setup(nonce = 'profile_once') {
  const agentId = createAgent('Synthetic', '').id
  const route = { agentId, providerId: 'offline', providerKind: 'custom', model: agentId, source: 'turn' }
  const submit = () => acceptChat(db(), agentId, nonce, ['test'], () =>
    enqueueJob(db(), { agentId, kind: 'user-message', payload: {}, runAt: 0, now: 0 }))
  const id = submit()
  const claim = () => claimDueJobs(db(), 10, 10).find(j => j.id === id)!
  const job = claim()
  const summary = () => modelUsageSummary().find(row => row.model === agentId)
  return { job, route, submit, summary, claim }
}

const usage = { input: 100, output: 50, cacheRead: 20, cacheWrite: 5, costUsd: 0.002 }

it('retains a late report once after job deletion, without charging an unanswered call', async () => {
  const { job, route, submit, summary } = setup()
  await runProfileJob(db(), job, async () => {
    const finish = beginCall(route)
    beginCall(route)(undefined)
    expect(summary()).toMatchObject({ calls: 2, costUsd: null })
    db().prepare('DELETE FROM jobs WHERE id=?').run(job.id)
    finish(usage)
    finish({ ...usage, costUsd: 5 })
  })
  expect(submit()).toBe(job.id)
  expect(summary()).toMatchObject({ ...usage, calls: 2, costPartial: true })
})

it('rolls back both reservation and settlement on storage faults', async () => {
  const { job, route, summary } = setup()
  await runProfileJob(db(), job, async () => {
    db().exec("CREATE TEMP TRIGGER fail_link BEFORE INSERT ON profile_calls BEGIN SELECT RAISE(ABORT,'link failure'); END")
    try { expect(() => beginCall(route)).toThrow('link failure') }
    finally { db().exec('DROP TRIGGER fail_link') }
    expect(summary()).toBeUndefined()
    const finish = beginCall(route)
    db().exec("CREATE TEMP TRIGGER fail_cost BEFORE UPDATE ON model_usage BEGIN SELECT RAISE(ABORT,'cost failure'); END")
    try { expect(() => finish(usage)).toThrow('cost failure') }
    finally { db().exec('DROP TRIGGER fail_cost') }
    expect(summary()).toMatchObject({ calls: 1, costUsd: null })
    finish(usage)
    expect(summary()).toMatchObject({ ...usage, calls: 1 })
  })
})

it('does not reissue an uncertain call after a lease expires or a restart', async () => {
  const { job, route, claim, summary } = setup()
  await runProfileJob(db(), job, async () => {
    expect(() => withAttempt(() => false, () => beginCall(route))).toThrow('lease lost')
    beginCall(route)
  })
  recoverExpiredLeases(db(), 20)
  const retry = vi.fn(async () => {})
  await runProfileJob(db(), claim(), retry)
  expect(retry).not.toHaveBeenCalled()
  expect(getJobById(db(), job.id)?.status).toBe('failed')
  const other = setup()
  await runProfileJob(db(), other.job, async () => { beginCall(other.route)(usage) })
  installProfileUsage(db())
  expect(getJobById(db(), other.job.id)?.status).toBe('failed')
  expect(other.summary()).toMatchObject({ calls: 1, ...usage })
  expect(summary()).toMatchObject({ calls: 1, costUsd: null })
})

it('keeps unreported counters distinct from a measured zero cost and ordinary chat', async () => {
  const { job, route, summary } = setup()
  await runProfileJob(db(), job, async () => {
    beginCall(route)({ input: 0, output: 0, costUsd: 0 })
    beginCall(route)({ ...usage, costUsd: 0 })
  })
  expect(summary()).toMatchObject({ calls: 2, input: 100, costUsd: 0, costPartial: true })
  const ordinary = setup('ordinary')
  await runProfileJob(db(), ordinary.job, async () => { beginCall(ordinary.route)(undefined) })
  installProfileUsage(db())
  expect(ordinary.summary()).toBeUndefined()
  expect(getJobById(db(), ordinary.job.id)?.status).toBe('leased')
})

function online(agentId: string) {
  return async (query: UsageCheck) => ({ ...parent.checkUsage(query), agentId })
}

it('matches only the reserved call and fills a missing price once without replacing counters', async () => {
  const { job, route, summary } = setup()
  await runProfileJob(db(), job, async () => {
    beginCall(route)(usage)
    beginCall(route)(undefined)
  }, () => sender)
  installProfileUsage(db())
  const rows = db().prepare('SELECT call_id FROM profile_calls WHERE job=? ORDER BY usage_id').all(job.id)
  expect(rows).toHaveLength(2)
  expect(rows[0].call_id).not.toEqual(rows[1].call_id)
  const key = { ...route, callId: String(rows[1].call_id), job: job.id, attempt: job.attempts }
  for (const field of ['agentId', 'providerId', 'providerKind', 'model', 'source', 'callId', 'job', 'attempt'] as const) {
    const value = key[field]
    const wrong = typeof value === 'string' ? value + 'x' : value + 1
    expect(await reconcileProfileUsage(db(), { ...key, [field]: wrong }, usage, sender, online(route.agentId), epochDB)).toBe('unmatched')
  }
  for (const bad of [{ input: -1 }, { output: 1.5 }, { cacheRead: NaN }, { cacheWrite: 2 ** 53 },
    { costUsd: Infinity }, { costUsd: -1 }, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }]) {
    expect(await reconcileProfileUsage(db(), key, { ...usage, ...bad }, sender, online(route.agentId), epochDB)).toBe('invalid')
  }
  expect(summary()).toMatchObject({ calls: 2, ...usage, costPartial: true })
  const unpriced = { ...usage, costUsd: null }
  expect(await reconcileProfileUsage(db(), key, unpriced, sender, online(route.agentId), epochDB)).toBe('accepted')
  expect(await reconcileProfileUsage(db(), key, unpriced, sender, online(route.agentId), epochDB)).toBe('duplicate')
  expect(summary()).toMatchObject({ calls: 2, input: 200, costUsd: usage.costUsd, costPartial: true })
  for (const field of ['input', 'output', 'cacheRead', 'cacheWrite'] as const) {
    expect(await reconcileProfileUsage(db(), key, { ...usage, [field]: usage[field] + 1 }, sender, online(route.agentId), epochDB)).toBe('conflict')
  }
  expect(await reconcileProfileUsage(db(), key, usage, sender, online(route.agentId), epochDB)).toBe('accepted')
  expect(await reconcileProfileUsage(db(), key, usage, sender, online(route.agentId), epochDB)).toBe('duplicate')
  expect(await reconcileProfileUsage(db(), key, unpriced, sender, online(route.agentId), epochDB)).toBe('conflict')
  expect(await reconcileProfileUsage(db(), key, { ...usage, costUsd: 0 }, sender, online(route.agentId), epochDB)).toBe('conflict')
  expect(summary()).toMatchObject({ calls: 2, input: 200, output: 100, costUsd: .004, costPartial: false })
})

it('settles two unknown calls for the same attempt in reverse order after job deletion', async () => {
  const { job, route, summary } = setup()
  await runProfileJob(db(), job, async () => {
    beginCall(route)(undefined)
    beginCall(route)(undefined)
  }, () => sender)
  const keys = db().prepare('SELECT call_id FROM profile_calls WHERE job=? ORDER BY usage_id').all(job.id)
    .map(row => ({ ...route, callId: String(row.call_id), job: job.id, attempt: job.attempts }))
  db().prepare('DELETE FROM jobs WHERE id=?').run(job.id)
  installProfileUsage(db())
  const free = { ...usage, input: 7, costUsd: 0 }
  expect(await reconcileProfileUsage(db(), keys[1], free, sender, online(route.agentId), epochDB)).toBe('accepted')
  expect(summary()).toMatchObject({ calls: 2, input: 7, costUsd: 0, costPartial: true })
  expect(await reconcileProfileUsage(db(), keys[1], usage, sender, online(route.agentId), epochDB)).toBe('conflict')
  expect(await reconcileProfileUsage(db(), keys[0], usage, sender, online(route.agentId), epochDB)).toBe('accepted')
  expect(summary()).toMatchObject({ calls: 2, input: 107, costUsd: usage.costUsd, costPartial: false })
  expect(getJobById(db(), job.id)).toBeNull()
})

it('requires a pre-bound sender before the first receipt and before replay or repricing', async () => {
  const { job, route, summary } = setup()
  let expected = sender
  await runProfileJob(db(), job, async () => {
    beginCall(route)(undefined)
    expected = peer
    beginCall(route)(undefined)
  }, () => expected)
  await runProfileJob(db(), job, async () => { beginCall(route)(undefined) })
  installProfileUsage(db())
  const keys = db().prepare('SELECT call_id FROM profile_calls WHERE job=? ORDER BY usage_id').all(job.id)
    .map(row => ({ ...route, callId: String(row.call_id), job: job.id, attempt: job.attempts }))
  const forged = { ...keys[0], sender }
  for (const wrong of [peer, '', sender + 'x', undefined, null]) {
    expect(await reconcileProfileUsage(db(), forged, usage, wrong as string, online(route.agentId), epochDB)).toBe('denied')
  }
  expect(await reconcileProfileUsage(db(), keys[1], usage, sender, online(route.agentId), epochDB)).toBe('denied')
  expect(await reconcileProfileUsage(db(), keys[2], usage, sender, online(route.agentId), epochDB)).toBe('denied')
  expect(summary()).toMatchObject({ calls: 3, input: 0, costUsd: null })
  expect(await reconcileProfileUsage(db(), keys[0], { ...usage, costUsd: null }, sender, online(route.agentId), epochDB)).toBe('accepted')
  expect(await reconcileProfileUsage(db(), keys[0], usage, peer, online(route.agentId), epochDB)).toBe('denied')
  expect(summary()).toMatchObject({ calls: 3, input: 100, costUsd: null })
  expect(await reconcileProfileUsage(db(), keys[0], usage, sender, online(route.agentId), epochDB)).toBe('accepted')
  expect(await reconcileProfileUsage(db(), keys[0], usage, peer, online(route.agentId), epochDB)).toBe('denied')
  expect(await reconcileProfileUsage(db(), keys[1], usage, peer, online(route.agentId), epochDB)).toBe('accepted')
  expect(summary()).toMatchObject({ calls: 3, input: 200, costUsd: .004, costPartial: true })
})

it('revokes only late reports from one sender, keeping local metering and other senders independent', async () => {
  const { job, route, summary } = setup()
  const revoked = 'c'.repeat(64)
  await runProfileJob(db(), job, async () => {
    beginCall(route)(undefined)
    beginCall(route)(undefined)
    const finishLocal = beginCall(route)
    const [priced, unpriced] = db().prepare('SELECT call_id FROM profile_calls WHERE job=? ORDER BY usage_id')
      .all(job.id).map(row => ({ ...route, callId: String(row.call_id), job: job.id, attempt: job.attempts }))
    expect(await reconcileProfileUsage(db(), priced, usage, revoked, online(route.agentId), epochDB)).toBe('accepted')
    expect(await reconcileProfileUsage(db(), unpriced, { ...usage, costUsd: null }, revoked, online(route.agentId), epochDB)).toBe('accepted')
    revokeProfileUsageSender(db(), revoked)
    revokeProfileUsageSender(db(), revoked)
    expect(await reconcileProfileUsage(db(), priced, usage, revoked, online(route.agentId), epochDB)).toBe('denied')
    expect(await reconcileProfileUsage(db(), unpriced, usage, revoked, online(route.agentId), epochDB)).toBe('denied')
    expect(await reconcileProfileUsage(db(), unpriced, usage, peer, online(route.agentId), epochDB)).toBe('denied')
    finishLocal(usage)
    beginCall(route)(undefined)
  }, () => revoked)
  await runProfileJob(db(), job, async () => { beginCall(route)(undefined) }, () => peer)
  installProfileUsage(db())
  const [other, later] = db().prepare('SELECT call_id FROM profile_calls WHERE job=? ORDER BY usage_id DESC')
    .all(job.id).map(row => ({ ...route, callId: String(row.call_id), job: job.id, attempt: job.attempts }))
  expect(await reconcileProfileUsage(db(), later, usage, revoked, online(route.agentId), epochDB)).toBe('denied')
  expect(await reconcileProfileUsage(db(), other, usage, peer, online(route.agentId), epochDB)).toBe('accepted')
  expect(summary()).toMatchObject({ calls: 5, input: 400, costUsd: .006, costPartial: true })
})

it('does not acknowledge failed sender revocation and permits an explicit retry', () => {
  const id = 'd'.repeat(64)
  expect(() => revokeProfileUsageSender(db(), '')).toThrow('Invalid profile usage sender')
  db().exec(`CREATE TEMP TRIGGER fail_revoke AFTER INSERT ON profile_revoked_senders
    BEGIN SELECT RAISE(ABORT,'revocation failure'); END`)
  try { expect(() => revokeProfileUsageSender(db(), id)).toThrow('revocation failure') }
  finally { db().exec('DROP TRIGGER fail_revoke') }
  const lookup = db().prepare('SELECT sender_id FROM profile_revoked_senders WHERE sender_id=?')
  expect(lookup.get(id)).toBeUndefined()
  revokeProfileUsageSender(db(), id)
  expect(lookup.get(id)?.sender_id).toBe(id)
})

it('defers offline and stale decisions, and rechecks local revocation after a live reply', async () => {
  const { job, route, summary } = setup()
  const id = 'e'.repeat(64)
  await runProfileJob(db(), job, async () => { beginCall(route)(undefined) }, () => id)
  const row = db().prepare('SELECT call_id FROM profile_calls WHERE job=?').get(job.id)!
  const key = { ...route, callId: String(row.call_id), job: job.id, attempt: job.attempts }
  const receive = (check: Parameters<typeof reconcileProfileUsage>[4]) =>
    reconcileProfileUsage(db(), key, usage, id, check, epochDB)
  const allow = online(route.agentId)
  expect(await receive(async () => { throw Error('disconnected') })).toBe('deferred')
  expect(await receive(async q => allow({ ...q, nonce: 'stale' }))).toBe('deferred')
  expect(await receive(async q => allow({ ...q, sender: peer }))).toBe('deferred')
  expect(await receive(async q => ({ ...await allow(q), allowed: false }))).toBe('denied')
  expect(await receive(async q => {
    expect(db().isTransaction).toBe(false)
    const result = await allow(q)
    revokeProfileUsageSender(db(), id)
    return result
  })).toBe('denied')
  expect(summary()).toMatchObject({ calls: 1, input: 0, costUsd: null })
})

it('holds the epoch through the usage write until the local commit', async () => {
  const { job, route, summary } = setup()
  const id = 'f'.repeat(64)
  await runProfileJob(db(), job, async () => { beginCall(route)(undefined) }, () => id)
  const row = db().prepare('SELECT call_id FROM profile_calls WHERE job=?').get(job.id)!
  const key = { ...route, callId: String(row.call_id), job: job.id, attempt: job.attempts }
  const receive = () => reconcileProfileUsage(db(), key, usage, id, online(route.agentId), epochDB)
  const dispatch = vi.fn()
  const blocked = vi.fn()
  ledger.exec('PRAGMA busy_timeout=0')
  db().function('try_withdraw', () => {
    try { parent.revokeUsage(id, dispatch) }
    catch (error) { blocked(String(error)) }
    return 0
  })
  db().exec(`CREATE TEMP TRIGGER concurrent BEFORE UPDATE ON model_usage
    BEGIN SELECT try_withdraw(); END`)
  try {
    expect(await receive()).toBe('accepted')
    expect(blocked).toHaveBeenCalledWith(expect.stringContaining('locked'))
    expect(dispatch).not.toHaveBeenCalled()
    expect(parent.startupUsageRevocations()).toEqual([])
    expect(epochDB.isTransaction).toBe(false)
    expect(summary()).toMatchObject({ calls: 1, costUsd: usage.costUsd })
    const ticket = parent.revokeUsage(id, r => r)
    expect(await receive()).toBe('denied')
    expect(parent.usageRecovered(ticket)).toBe(true)
  } finally {
    db().exec('DROP TRIGGER concurrent')
    ledger.exec('PRAGMA busy_timeout=1000')
  }
})

it('defers a stale positive before local replay and permits an unrelated sender to retry', async () => {
  const { job, route, summary } = setup()
  await runProfileJob(db(), job, async () => { beginCall(route)(undefined) }, () => sender)
  const row = db().prepare('SELECT call_id FROM profile_calls WHERE job=?').get(job.id)!
  const key = { ...route, callId: String(row.call_id), job: job.id, attempt: job.attempts }
  const allow = online(route.agentId)
  const receive = (check: typeof allow) => reconcileProfileUsage(db(), key, usage, sender, check, epochDB)
  expect(await receive(async q => {
    const positive = await allow(q)
    parent.revokeUsage("9".repeat(64), () => {})
    return positive
  })).toBe('deferred')
  expect(summary()).toMatchObject({ calls: 1, costUsd: null })
  db().exec("CREATE TEMP TRIGGER fail_late BEFORE UPDATE ON model_usage BEGIN SELECT RAISE(ABORT,'write failure'); END")
  try { await expect(receive(allow)).rejects.toThrow('write failure') }
  finally { db().exec('DROP TRIGGER fail_late') }
  expect(epochDB.isTransaction).toBe(false)
  expect(await receive(allow)).toBe('accepted')
  expect(summary()).toMatchObject({ calls: 1, costUsd: usage.costUsd })
})
