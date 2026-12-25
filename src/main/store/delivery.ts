import { openChatMeta } from './chat-protection'

function draftSnapshot(db: DatabaseSync, id: number, agent: string, expected: string) {
  const raw = db.prepare("SELECT meta FROM entries WHERE id=? AND agent_id=? AND kind='send-message'").get(id, agent)?.meta
  return typeof raw === 'string' && openChatMeta(db, agent, id, raw) === expected ? raw : null
}

import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { GITHUB_PUSH_FIELD, gitPushTarget } from '../../shared/github-push'
import type { RoutineTrigger } from '../../shared/types'
import type { Job } from './jobs'

// A required row was not written. Distinguish this from database outages.
export class DeliveryWriteError extends Error {}

// Keep receipts independent of job pruning. Neither key nor body is copied here.
export const DELIVERY_DDL = `
  CREATE TABLE IF NOT EXISTS chat_receipts (
    agent TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    nonce TEXT NOT NULL, fingerprint TEXT NOT NULL, job INTEGER NOT NULL,
    PRIMARY KEY (agent,nonce)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS effect_receipts (
    root INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    operation TEXT NOT NULL, state TEXT NOT NULL,
    PRIMARY KEY (root,operation)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS draft_attempts (
    id INTEGER PRIMARY KEY,
    entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    request_root INTEGER,
    basis TEXT NOT NULL CHECK(basis IN ('manual','rule','request','unknown')),
    confirmed_at INTEGER,
    at INTEGER NOT NULL,
    outcome TEXT NOT NULL DEFAULT 'uncertain' CHECK(outcome IN ('uncertain','confirmed','refused')),
    settled_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS draft_attempt_time ON draft_attempts(at DESC,id DESC);
  CREATE INDEX IF NOT EXISTS draft_attempt_entry ON draft_attempts(entry_id);
  CREATE UNIQUE INDEX IF NOT EXISTS draft_pending ON draft_attempts(entry_id) WHERE outcome='uncertain';
  CREATE TABLE IF NOT EXISTS routine_waiting (
    routine_id INTEGER PRIMARY KEY REFERENCES routines(id) ON DELETE CASCADE
  );
  CREATE TRIGGER IF NOT EXISTS routine_reset_wait AFTER UPDATE OF enabled, trigger_json, schedule, timezone ON routines
  WHEN NEW.enabled = 0 OR NEW.trigger_json IS NOT OLD.trigger_json
    OR NEW.schedule IS NOT OLD.schedule OR NEW.timezone IS NOT OLD.timezone
  BEGIN
    DELETE FROM routine_waiting WHERE routine_id = NEW.id;
  END;
  CREATE TRIGGER IF NOT EXISTS routine_reset_wait_prompt AFTER UPDATE OF prompt ON routines
  WHEN NEW.prompt IS NOT OLD.prompt
  BEGIN
    DELETE FROM routine_waiting WHERE routine_id = NEW.id;
  END;
  CREATE TABLE IF NOT EXISTS webhook_receipts (
    routine_id INTEGER NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
    key_hash TEXT NOT NULL,
    body_hash TEXT NOT NULL,
    accepted_at INTEGER NOT NULL,
    PRIMARY KEY (routine_id, key_hash)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS webhook_receipts_age ON webhook_receipts(accepted_at);
`
export const RECEIPT_MS = 7 * 24 * 60 * 60 * 1000

// Only publish in-memory turn changes after the outer SQLite write succeeds.
// Outside a delivery transaction the loop keeps its synchronous behavior.
const pendingEffects = new WeakMap<DatabaseSync, Array<() => void>>()

export function afterDeliveryCommit(db: DatabaseSync | undefined, effect: () => void): void {
  const effects = db && pendingEffects.get(db)
  if (effects) effects.push(effect)
  else effect()
}

/** Only synchronous store operations inside this boundary. Notify after commit. */
export function deliveryTransaction<T>(db: DatabaseSync, write: () => T): T {
  const effects: Array<() => void> = []
  db.exec('BEGIN IMMEDIATE')
  pendingEffects.set(db, effects)
  let result: T
  try {
    result = write()
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  } finally {
    pendingEffects.delete(db)
  }
  for (const effect of effects) effect()
  return result
}

const digest = (value: string | Buffer): string => createHash('sha256').update(value).digest('hex')

function filterKey(t: RoutineTrigger | null | undefined) {
  if (t?.type === 'webhook' && t.onlyWhen?.field === GITHUB_PUSH_FIELD) {
    // A case-only branch edit invalidates previously queued work.
    const target = gitPushTarget(t.onlyWhen.equals)
    return [GITHUB_PUSH_FIELD, target?.repository, target?.branch]
  }
  return t && (t.type === 'connector_poll' || t.type === 'webhook') && t.onlyWhen
    ? [t.onlyWhen.field, t.onlyWhen.equals.trim().toLowerCase()] : null
}

// Bind automatic work to the input that caused it. No authentication
// material, poll cadence, or model selection travels in the fingerprint.
export function routineSourceKey(r: { trigger?: RoutineTrigger | null; schedule?: string; timezone?: string }): string {
  const t = r.trigger
  const filter = filterKey(t)
  let source: unknown[]
  if (!t) source = ['cron', r.schedule, r.timezone ?? '']
  else if (t.type === 'schedule') source = [t.type, t, r.timezone ?? '']
  else if (t.type === 'folder_watch') source = [t.type, t.root, t.addedAt, t.identity, t.file, t.extension]
  else if (t.type === 'connector_poll') {
    source = [t.type, t.connectorId, t.tool, t.args ?? {}, t.idField, t.preset, filter, t.stableField, t.priceWatch, t.userConfirmedReadOnly]
    if (t.restockWatch) source.push(t.restockWatch)
  } else if (t.type === 'webhook') source = t.githubSigned ? [t.type, filter, 'signed', digest(t.githubSeal ?? '')] : [t.type, filter]
  else source = [t.type]
  return sourceDigest(source)
}

function sourceDigest(source: unknown[]): string {
  // Editing JSON key order alone does not replace the source.
  return digest(JSON.stringify(source, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value))
}

// Preserve a price reference or an unconfirmed field change across
// equivalent edits. The permission and cadence are checked separately.
export function pollReferenceKey(t: RoutineTrigger | null | undefined, kind: 'stable' | 'price'): string | null {
  if (t?.type !== 'connector_poll') return null
  const config = kind === 'price' ? t.priceWatch : t.stableField
  if (!config) return null
  return sourceDigest([t.connectorId, t.tool, t.args ?? {}, t.idField, config, filterKey(t), ...(t.restockWatch ? [t.restockWatch] : [])])
}

// Keep the original ID history when temporarily monitoring prices or
// stable values on the same collection. Calendar receipts are separate.
export function pollHistoryKey(t: RoutineTrigger | null | undefined): string | null {
  if (t?.type !== 'connector_poll' || t.preset === 'calendar_event') return null
  return sourceDigest([t.connectorId, t.tool, t.args ?? {}, t.idField, !!t.onlyWhen && !t.stableField])
}

// Existing calendar jobs bind the serialized arguments, including key
// order. Keep that representation for equivalent edits, even when changing
// the offset. This also preserves keys already held by a running worker.
export function preserveCalendarArgs(before: RoutineTrigger | null | undefined, after: RoutineTrigger | null): RoutineTrigger | null {
  if (before?.type !== 'connector_poll' || before.preset !== 'calendar_event' ||
      after?.type !== 'connector_poll' || after.preset !== 'calendar_event') return after
  if (before.connectorId !== after.connectorId || before.tool !== after.tool || before.idField !== after.idField ||
      sourceDigest([before.args ?? {}]) !== sourceDigest([after.args ?? {}])) return after
  return { ...after, args: before.args }
}

function calendarSource(t: RoutineTrigger | null | undefined): string | null {
  if (t?.type !== 'connector_poll' || t.preset !== 'calendar_event') return null
  return JSON.stringify([t.connectorId, t.tool, t.args ?? {}, t.idField])
}

// Never copy connector arguments into queued jobs.
export function calendarWatchKey(t: RoutineTrigger | null | undefined): string | null {
  const source = calendarSource(t)
  return source && t?.type === 'connector_poll' ? digest(JSON.stringify([source, t.offsetMinutes ?? 0])) : null
}

// Called in the same transaction as the routine edit. Leave claimed jobs
// alone. A stale reminder must never become valid again after A -> B -> A.
export function reconcileCalendar(db: DatabaseSync, id: number, before: RoutineTrigger | null | undefined, after: RoutineTrigger | null): void {
  const pending = `kind='routine-run' AND status='queued' AND attempts=0
    AND json_extract(payload_json, '$.routineId')=?
    AND json_extract(payload_json, '$.event.source')='calendar_event'`
  if (calendarSource(before) !== calendarSource(after)) {
    db.prepare(`UPDATE jobs SET payload_json=json_set(payload_json,'$.calendarWatch',NULL) WHERE ${pending}`).run(id)
    db.prepare('DELETE FROM settings WHERE key=?').run('trigger.seen.' + id)
  } else if (after?.type === 'connector_poll' && after.preset === 'calendar_event' &&
             before?.type === 'connector_poll' && before.offsetMinutes !== after.offsetMinutes) {
    db.prepare(`UPDATE jobs SET run_at=max(created_at,json_extract(payload_json,'$.event.at')-?),
      payload_json=json_set(payload_json,'$.calendarWatch',?) WHERE ${pending}
      AND json_type(payload_json,'$.event.at') IN ('integer','real')
      AND (json_type(payload_json,'$.calendarWatch') IS NULL OR json_extract(payload_json,'$.calendarWatch')=?)`)
      .run((after.offsetMinutes ?? 0) * 60000, calendarWatchKey(after), id, calendarWatchKey(before))
  }
}

export function acceptWebhook(
  db: DatabaseSync, routineId: number, key: string | undefined, body: Buffer, now: number,
  enqueue: () => Job | null | 'filtered'
): 'accepted' | 'duplicate' | 'conflict' | 'unavailable' {
  if (key === undefined) return enqueue() ? 'accepted' : 'unavailable'
  const hash = digest(key)
  const content = digest(body)
  return deliveryTransaction(db, () => {
    db.prepare('DELETE FROM webhook_receipts WHERE accepted_at <= ?').run(now - RECEIPT_MS)
    const previous = db.prepare('SELECT body_hash FROM webhook_receipts WHERE routine_id = ? AND key_hash = ?')
      .get(routineId, hash)
    if (previous) return previous.body_hash === content ? 'duplicate' : 'conflict'
    if (!enqueue()) return 'unavailable'
    const receipt = db.prepare('INSERT INTO webhook_receipts(routine_id, key_hash, body_hash, accepted_at) VALUES(?,?,?,?)')
      .run(routineId, hash, content, now)
    if (receipt.changes !== 1) throw Error('Webhook receipt was not saved')
    return 'accepted'
  })
}

export function chatReceipt(db: DatabaseSync, agent: unknown, nonce: unknown): number | null {
  if (typeof agent !== 'string' || typeof nonce !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(nonce)) {
    throw Error('Invalid chat receipt')
  }
  const row = db.prepare('SELECT job FROM chat_receipts WHERE agent=? AND nonce=?').get(agent, nonce)
  return row ? Number(row.job) : null
}

export function acceptChat(db: DatabaseSync, agent: string, nonce: unknown, body: unknown[], enqueue: () => Job | null) {
  // Legacy callers have no retry identity. Never deduplicate by text alone.
  if (nonce === undefined || nonce === null) return enqueue()?.id
  if (typeof nonce !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(nonce)) throw Error('Invalid chat receipt')
  const fingerprint = digest(JSON.stringify(body))
  return deliveryTransaction(db, () => {
    const previous = db.prepare('SELECT fingerprint,job FROM chat_receipts WHERE agent=? AND nonce=?').get(agent, nonce)
    if (previous) {
      if (previous.fingerprint !== fingerprint) throw Error('Chat receipt conflict')
      return Number(previous.job)
    }
    const job = enqueue()
    if (job) {
      const receipt = db.prepare('INSERT INTO chat_receipts VALUES(?,?,?,?)').run(agent, nonce, fingerprint, job.id)
      if (receipt.changes !== 1) throw Error('Chat receipt was not saved')
    }
    return job?.id
  })
}

// A missing response cannot establish non-delivery. Only a readback may
// confirm an uncertain effect. Do not retain arguments or credentials.
export function beginEffect(db: DatabaseSync, root: number, operation: string): boolean {
  return !!db.prepare("INSERT OR IGNORE INTO effect_receipts VALUES(?,?,'uncertain')").run(root, digest(operation)).changes
}

export function confirmEffect(db: DatabaseSync, root: number, operation: string): void {
  db.prepare("UPDATE effect_receipts SET state='confirmed' WHERE root=? AND operation=?").run(root, digest(operation))
}

// The site refused the form and is still showing it: nothing was accepted, so
// a corrected version is not a duplicate. A confirmed effect stays locked.
export function refuseEffect(db: DatabaseSync, root: number, operation: string): void {
  db.prepare("DELETE FROM effect_receipts WHERE root=? AND operation=? AND state='uncertain'").run(root, digest(operation))
}

export function effectState(db: DatabaseSync, root: number, operation: string) {
  return db.prepare('SELECT state FROM effect_receipts WHERE root=? AND operation=?').get(root, digest(operation))?.state
}

function reservedDraft(meta: Record<string, unknown>): string {
  return JSON.stringify({ ...meta, status: 'error', dispatchPending: true })
}

// Legacy cards have no request root and retain their per-card lock. For
// linked cards, use the actual arguments after any inline edits.
function draftEffect(meta: Record<string, unknown>) {
  const root = meta.requestRoot
  if (root == null) return
  const message = meta.message as { type?: string; via?: { tool: string; args: Record<string, unknown> } } | undefined
  if (typeof root !== 'number' || !Number.isSafeInteger(root) || root <= 0 ||
      message?.type !== 'draft' || !message.via) throw Error('Invalid draft effect')
  return { root, operation: draftOperation(message.via.tool, message.via.args) }
}

// One row per reservation, including refusals that release the effect lock.
// An uncertain row does not establish that the connector was reached.
function settleAttempt(db: DatabaseSync, id: number, outcome: 'confirmed' | 'refused') {
  const write = db.prepare(`UPDATE draft_attempts SET outcome=?, settled_at=?
    WHERE entry_id=? AND outcome='uncertain'`).run(outcome, Date.now(), id)
  if (write.changes !== 1) throw Error('Draft attempt changed')
}

// Only an explicit rejection may unlock a manual retry. Failures on either
// write must leave both the card and the receipt in their reserved state.
export function settleManualDraft(db: DatabaseSync, id: number, agent: string, snapshot: string,
  outcome: { status: 'sent'; sendResult: string } | { status: 'refused' }): boolean {
  const meta = JSON.parse(snapshot)
  const effect = draftEffect(meta)
  const next = outcome.status === 'sent' ? { ...meta, ...outcome } : { ...meta, status: 'error', dispatchPending: false, manualConfirmedAt: undefined }
  return deliveryTransaction(db, () => {
    const card = db.prepare(`UPDATE entries SET meta=?
      WHERE id=? AND agent_id=? AND kind='send-message' AND meta=?`).run(JSON.stringify(next), id, agent, draftSnapshot(db, id, agent, reservedDraft(meta)))
    if (card.changes !== 1) return false
    if (effect) {
      const action = outcome.status === 'sent' ? "UPDATE effect_receipts SET state='confirmed'" : 'DELETE FROM effect_receipts'
      const receipt = db.prepare(`${action} WHERE root=? AND operation=? AND state='uncertain'`)
        .run(effect.root, digest(effect.operation))
      if (receipt.changes !== 1) throw Error('Draft receipt changed')
    }
    settleAttempt(db, id, outcome.status === 'sent' ? 'confirmed' : 'refused')
    return true
  })
}

// Compare the exact version reviewed before the asynchronous permission check.
// A crash after this commit is ambiguous, including before the first byte left.
export function claimDraft(db: DatabaseSync, id: number, agent: string, expected: string,
  next: Record<string, unknown>, automatic?: { root: number; operation: string; basis?: 'rule' | 'request' }): boolean {
  const missed = new Error('Draft reservation not written')
  try {
    return deliveryTransaction(db, () => {
      const row = db.prepare("SELECT meta FROM entries WHERE id=? AND agent_id=? AND kind='send-message'").get(id, agent)
      if (!row || typeof row.meta !== 'string' || openChatMeta(db, agent, id, row.meta) !== expected) return false
      const meta = JSON.parse(expected)
      if (meta.dispatchPending || meta.status === 'sent' || meta.status === 'discarded') return false
      const linked = draftEffect(next)
      if (linked && automatic && (linked.root !== automatic.root || linked.operation !== automatic.operation)) return false
      const effect = linked ?? automatic
      if (effect && !beginEffect(db, effect.root, effect.operation)) return false
      const reserved = reservedDraft(next)
      const card = db.prepare(`UPDATE entries SET meta=?
        WHERE id=? AND agent_id=? AND kind='send-message' AND meta=?`).run(reserved, id, agent, row.meta)
      // Roll back the receipt too if no card was actually locked.
      if (card.changes !== 1) throw missed
      const consent = !automatic && typeof next.manualConfirmedAt === 'number' ? next.manualConfirmedAt : null
      const basis = automatic?.basis ?? (consent === null ? 'unknown' : 'manual')
      const attempt = db.prepare(`INSERT INTO draft_attempts(entry_id,request_root,basis,confirmed_at,at)
        VALUES(?,?,?,?,?)`).run(id, effect?.root ?? null, basis, consent, Date.now())
      if (attempt.changes !== 1) throw missed
      return true
    })
  } catch (error) {
    if (error === missed) return false
    throw error
  }
}

// JSON input object order is transport detail. Array order is significant.
export function draftOperation(tool: string, args: Record<string, unknown>) {
  return JSON.stringify(['draft', tool, args], (_key, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
      : value)
}

// claimDraft committed the uncertain receipt before dispatch. A failure here
// must leave that reservation intact, including the lock on the original card.
export function completeAutomaticDraft(db: DatabaseSync, id: number, agent: string, meta: Record<string, unknown>,
  operation: string, result: { autoBasis: 'rule' | 'request'; ruleMatched?: string; reason?: string; sendResult: string }): void {
  const message = meta.message as { type?: string; via?: { tool: string; args: Record<string, unknown> } } | undefined
  const root = meta.requestRoot
  if (typeof root !== 'number' || meta.status !== 'pending' || message?.type !== 'draft' || !message.via ||
      draftOperation(message.via.tool, message.via.args) !== operation) throw Error('Draft operation changed')
  const expected = reservedDraft(meta)
  const sent = JSON.stringify({ ...meta, ...result, status: 'sent', autoApproved: true })
  deliveryTransaction(db, () => {
    const receipt = db.prepare(`UPDATE effect_receipts SET state='confirmed'
      WHERE root=? AND operation=? AND state='uncertain'`).run(root, digest(operation))
    if (receipt.changes !== 1) throw Error('Draft receipt changed')
    const card = db.prepare(`UPDATE entries SET meta=?
      WHERE id=? AND agent_id=? AND kind='send-message' AND meta=?`).run(sent, id, agent, draftSnapshot(db, id, agent, expected))
    if (card.changes !== 1) throw Error('Draft reservation changed')
    settleAttempt(db, id, 'confirmed')
  })
}
