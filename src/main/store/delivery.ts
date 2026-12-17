import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Job } from './jobs'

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
  CREATE TABLE IF NOT EXISTS routine_waiting (
    routine_id INTEGER PRIMARY KEY REFERENCES routines(id) ON DELETE CASCADE
  );
  CREATE TRIGGER IF NOT EXISTS routine_reset_wait AFTER UPDATE OF enabled, trigger_json, schedule, timezone ON routines
  WHEN NEW.enabled = 0 OR NEW.trigger_json IS NOT OLD.trigger_json
    OR NEW.schedule IS NOT OLD.schedule OR NEW.timezone IS NOT OLD.timezone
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

/** Only synchronous store operations inside this boundary. Notify after commit. */
export function deliveryTransaction<T>(db: DatabaseSync, write: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = write()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

const digest = (value: string | Buffer): string => createHash('sha256').update(value).digest('hex')

export function acceptWebhook(
  db: DatabaseSync, routineId: number, key: string | undefined, body: Buffer, now: number,
  enqueue: () => Job | null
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
    db.prepare('INSERT INTO webhook_receipts(routine_id, key_hash, body_hash, accepted_at) VALUES(?,?,?,?)')
      .run(routineId, hash, content, now)
    return 'accepted'
  })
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
    if (job) db.prepare('INSERT INTO chat_receipts VALUES(?,?,?,?)').run(agent, nonce, fingerprint, job.id)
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

export function effectState(db: DatabaseSync, root: number, operation: string) {
  return db.prepare('SELECT state FROM effect_receipts WHERE root=? AND operation=?').get(root, digest(operation))?.state
}

// Compare the exact version reviewed before the asynchronous permission check.
// A crash after this commit is ambiguous, including before the first byte left.
export function claimDraft(db: DatabaseSync, id: number, agent: string, expected: string,
  next: Record<string, unknown>, automatic?: {root: number; operation: string}): boolean {
  return deliveryTransaction(db, () => {
    const row = db.prepare("SELECT meta FROM entries WHERE id=? AND agent_id=? AND kind='send-message'").get(id, agent)
    if (!row || row.meta !== expected) return false
    const meta = JSON.parse(expected)
    if (meta.dispatchPending || meta.status === 'sent' || meta.status === 'discarded') return false
    if (automatic && !beginEffect(db, automatic.root, automatic.operation)) return false
    db.prepare('UPDATE entries SET meta=? WHERE id=?').run(JSON.stringify({...next, status:'error', dispatchPending:true}), id)
    return true
  })
}

// JSON input object order is transport detail. Array order is significant.
export function draftOperation(tool: string, args: Record<string, unknown>) {
  return JSON.stringify(['draft', tool, args], (_key, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
      : value)
}
