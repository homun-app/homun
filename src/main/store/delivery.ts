import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Job } from './jobs'

// Keep receipts independent of job pruning. Neither key nor body is copied here.
export const DELIVERY_DDL = `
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
