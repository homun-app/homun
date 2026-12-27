import { currentWork } from './work-context'
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { assertAttempt } from './attempt'
import { deliveryTransaction } from './delivery'
import type { Job } from './jobs'
import type { ModelUsageRecord } from './db'

type Route = Pick<ModelUsageRecord, 'providerId' | 'providerKind' | 'model' | 'source'>
type Usage = Pick<ModelUsageRecord, 'input' | 'output' | 'cacheRead' | 'cacheWrite' | 'costUsd'>
export type UsageSender = (route: Readonly<Route>) => string | undefined
const active = new AsyncLocalStorage<{ db: DatabaseSync, job: Job, usageSender?: UsageSender }>()
const validSender = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)

export const inProfileJob = () => active.getStore() !== undefined

const failInterrupted = `UPDATE jobs SET status='failed', lease_until=NULL, payload_json='{}',
  last_error='Interrupted profile call; check usage before retrying'
  WHERE kind='user-message' AND status IN ('leased','queued')
  AND EXISTS (SELECT 1 FROM profile_calls WHERE job=jobs.id)`

// Only the dedicated runtime installs this ledger. A job may have several
// genuine calls. Each one owns exactly one summary row, even after job deletion.
export function installProfileUsage(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS profile_calls (
    usage_id INTEGER PRIMARY KEY REFERENCES model_usage(id),
    job INTEGER NOT NULL, attempt INTEGER NOT NULL,
    reported INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS profile_revoked_senders (
    sender_id TEXT PRIMARY KEY
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS profile_calls_job ON profile_calls(job);
  CREATE INDEX IF NOT EXISTS profile_receipts_job ON chat_receipts(job);`)
  // Leave old attempts unaddressable. A new identifier assigned after the
  // fact would not establish which provider call generated a receipt.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('profile_calls') WHERE name='call_id'").get()) {
    db.exec('ALTER TABLE profile_calls ADD COLUMN call_id TEXT')
  }
  // Never infer an old call's sender from the current provider configuration.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('profile_calls') WHERE name='sender_id'").get()) {
    db.exec('ALTER TABLE profile_calls ADD COLUMN sender_id TEXT')
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS profile_call_identity ON profile_calls(call_id)')
  // A dead worker may already have incurred a cost, even with no final
  // counters. Keep the receipt and transcript for reconciliation.
  db.exec(failInterrupted)
}

// Local supervisor only. A committed revocation applies to this profile's
// late receipts, including calls reserved before the revocation. It never
// cancels work, changes chat access or erases previously measured usage.
export function revokeProfileUsageSender(db: DatabaseSync, sender: string): void {
  if (!validSender(sender)) throw Error('Invalid profile usage sender')
  deliveryTransaction(db, () => {
    db.prepare(`INSERT INTO profile_revoked_senders(sender_id) VALUES (?)
      ON CONFLICT(sender_id) DO NOTHING`).run(sender)
    if (!db.prepare('SELECT 1 FROM profile_revoked_senders WHERE sender_id=?').get(sender)) throw Error('DENIED')
  })
}

export async function runProfileJob(db: DatabaseSync, job: Job, run: () => Promise<void>, usageSender?: UsageSender): Promise<void> {
  if (job.kind !== 'user-message' || !db.prepare(
    "SELECT 1 FROM chat_receipts WHERE agent=? AND job=? AND nonce GLOB 'profile_*'"
  ).get(job.agent_id, job.id)) return active.exit(run)
  // Same-process lease expiry or retry after a failed turn.
  if (job.attempts > 1 && db.prepare(failInterrupted + ' AND id=? AND attempts=?')
    .run(job.id, job.attempts).changes) return
  return active.run({ db, job, usageSender }, run)
}

export function reserveProfileCall(route: Route) {
  const scope = active.getStore()
  if (!scope) return
  const { db, job } = scope
  assertAttempt()
  const sender = scope.usageSender?.(route)
  if (sender !== undefined && !validSender(sender)) throw Error('Invalid profile usage sender')
  const identity = { callId: randomUUID(), job: job.id, attempt: job.attempts, agentId: job.agent_id,
    providerId: route.providerId, providerKind: route.providerKind, model: route.model, source: route.source }
  deliveryTransaction(db, () => {
    const row = db.prepare(`INSERT INTO model_usage
      (at,agent_id,provider_id,provider_kind,model,source,input,output,cache_read,cache_write,cost_usd,work)
      VALUES (?,?,?,?,?,?,0,0,0,0,NULL,?)`).run(Date.now(), job.agent_id, route.providerId,
        route.providerKind, route.model, route.source, currentWork() ?? null)
    db.prepare('INSERT INTO profile_calls(usage_id,job,attempt,call_id,sender_id) VALUES(?,?,?,?,?)')
      .run(row.lastInsertRowid, identity.job, identity.attempt, identity.callId, sender ?? null)
  })
  return (usage: Usage | undefined) => {
    // Only this in-process callback owns the original call.
    if (usage) settle(db, identity, usage, null)
  }
}

type CallIdentity = Route & { agentId: string, job: number, attempt: number, callId: string }
type Settlement = 'deferred' | 'denied' | 'accepted' | 'duplicate' | 'conflict' | 'invalid' | 'unmatched'

export type UsageCheck = Readonly<{ nonce: string, sender: string }>
export type UsageDecision = UsageCheck & Readonly<{ agentId: string, allowed: boolean, epoch: string }>
type CheckSupervisor = (query: UsageCheck) => Promise<UsageDecision>

// The transport binds the peer independently of the receipt. Each late
// receipt needs a fresh decision from this profile's supervisor, including
// retries. Never hold a SQLite transaction across the control round trip.
export async function reconcileProfileUsage(db: DatabaseSync, key: CallIdentity, usage: Usage,
  sender: string, check: CheckSupervisor, epochDB: DatabaseSync): Promise<Settlement> {
  if (!validSender(sender)) return 'denied'
  const identity = { ...key }
  const counters = { ...usage }
  const nonce = randomUUID()
  let reply: UsageDecision
  try {
    reply = await check(Object.freeze({ nonce, sender }))
  } catch {
    // The sender retains the receipt until it can retry on a live channel.
    return 'deferred'
  }
  if (!reply || reply.nonce !== nonce || reply.sender !== sender ||
      typeof reply.allowed !== 'boolean') return 'deferred'
  if (!reply.allowed) return 'denied'
  if (reply.agentId !== identity.agentId) return 'unmatched'
  // A newer withdrawal invalidates every outstanding positive for the
  // profile. Hold the read lock through the local commit, never across IPC.
  if (!epochDB?.isOpen || epochDB.isTransaction || typeof reply.epoch !== 'string' || reply.epoch.length !== 36)
    return 'deferred'
  try {
    epochDB.exec('BEGIN')
    if (epochDB.prepare('PRAGMA journal_mode').get()?.journal_mode !== 'delete' ||
        epochDB.prepare('SELECT value FROM receipt_epoch WHERE singleton=1').get()?.value !== reply.epoch) {
      epochDB.exec('ROLLBACK')
      return 'deferred'
    }
  } catch {
    if (epochDB.isTransaction) epochDB.exec('ROLLBACK')
    return 'deferred'
  }
  try {
    return settle(db, identity, counters, sender)
  } finally {
    epochDB.exec('ROLLBACK')
  }
}

function settle(db: DatabaseSync, key: CallIdentity, usage: Usage, sender: string | null): Settlement {
  const { input, output, cacheRead = 0, cacheWrite = 0, costUsd } = usage
  const tokens = [input, output, cacheRead, cacheWrite]
  // Adapters may synthesize all-zero counters when no usage was reported.
  if (!tokens.every(n => Number.isSafeInteger(n) && n >= 0) || !tokens.some(Boolean) ||
      (costUsd !== null && (!Number.isFinite(costUsd) || costUsd < 0))) return 'invalid'
  if (![key.job, key.attempt].every(Number.isSafeInteger) ||
      ![key.callId, key.agentId, key.providerId, key.providerKind, key.model, key.source]
        .every(value => typeof value === 'string' && value.length > 0 && !value.includes('\0'))) return 'invalid'

  return deliveryTransaction(db, () => {
    // Serialize the decision with revocation, before disclosing call state.
    if (sender !== null && db.prepare('SELECT 1 FROM profile_revoked_senders WHERE sender_id=?').get(sender)) {
      return 'denied'
    }
    const row = db.prepare(`SELECT c.usage_id, c.sender_id, c.reported, u.input, u.output, u.cache_read, u.cache_write, u.cost_usd
      FROM profile_calls c JOIN model_usage u ON u.id=c.usage_id
      WHERE c.call_id=? AND c.job=? AND c.attempt=? AND u.agent_id=? AND u.provider_id=?
        AND u.provider_kind=? AND u.model=? AND u.source=?`)
      .get(key.callId, key.job, key.attempt, key.agentId, key.providerId, key.providerKind, key.model, key.source)
    if (!row) return 'unmatched'
    if (sender !== null && row.sender_id !== sender) return 'denied'
    if (row.reported) {
      if (row.input !== input || row.output !== output || row.cache_read !== cacheRead ||
          row.cache_write !== cacheWrite) return 'conflict'
      if (row.cost_usd === costUsd) return 'duplicate'
      // Identical counters may acquire a price, never lose or replace one.
      if (row.cost_usd !== null) return 'conflict'
    } else {
      db.prepare('UPDATE profile_calls SET reported=1 WHERE usage_id=?').run(row.usage_id)
    }
    if (!db.prepare(`UPDATE model_usage SET input=?, output=?, cache_read=?, cache_write=?, cost_usd=?
      WHERE id=?`).run(input, output, cacheRead, cacheWrite, costUsd, row.usage_id).changes) {
      throw Error('Missing profile usage')
    }
    return 'accepted'
  })
}
