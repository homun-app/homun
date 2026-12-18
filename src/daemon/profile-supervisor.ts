import { createHash, randomUUID } from 'node:crypto'
import type { UsageCheck, UsageDecision } from '../main/store/profile-usage'
import type { DatabaseSync } from 'node:sqlite'

export type ProfileRevocation = Readonly<{ agent: string, fingerprint: string }>

export type UsageRevocation = ProfileRevocation & Readonly<{ sender: string, requestId: string }>

// One private parent-owned database per dedicated grant, outside the daemon's
// directory. Only initial enrollment may create the record. Never infer a clean
// restart from a missing ledger or from an unreadable or unrelated record.
export function profileSupervisor(agent: string, token: string, ledger: DatabaseSync,
  mode: 'enroll' | 'resume' = 'resume') {
  if (!agent || !token || ledger.isTransaction) throw Error('DENIED')
  const fingerprint = createHash('sha256').update(token).digest('hex')
  ledger.exec('PRAGMA synchronous=FULL')
  if (mode === 'enroll') {
    ledger.exec(`CREATE TABLE supervisor_grant (
      singleton INTEGER PRIMARY KEY CHECK(singleton=1), agent TEXT NOT NULL,
      fingerprint TEXT NOT NULL, pending TEXT CHECK(length(pending)=36)
    ) STRICT`)
    ledger.prepare('INSERT INTO supervisor_grant VALUES (1,?,?,NULL)').run(agent, fingerprint)
  }
  const read = ledger.prepare('SELECT pending FROM supervisor_grant WHERE singleton=1 AND agent=? AND fingerprint=?')
  const update = ledger.prepare(`UPDATE supervisor_grant SET pending=?
    WHERE singleton=1 AND agent=? AND fingerprint=? AND pending IS ?`)
  function current() {
    if (ledger.isTransaction) throw Error('DENIED')
    const value = read.get(agent, fingerprint)?.pending
    if (value !== null && (typeof value !== 'string' || value.length !== 36)) throw Error('DENIED')
    return value
  }
  let generation = current()
  let pending: ProfileRevocation | null = generation ? Object.freeze({ agent, fingerprint }) : null

  // Upgrade only a validated legacy grant. A missing queue after migration
  // is a storage error, never evidence that all requests were acknowledged.
  // Only this opaque version is readable by the daemon. Rollback journaling
  // lets a short read transaction exclude a revocation commit across processes.
  const path = ledger.location()
  if (!ledger.prepare('PRAGMA database_list').all().some(row => row.name === 'usage_epoch')) {
    ledger.prepare('ATTACH DATABASE ? AS usage_epoch').run(path ? path + '.epoch' : ':memory:')
  }
  if (path && (ledger.prepare('PRAGMA main.journal_mode').get()?.journal_mode !== 'delete' ||
      ledger.prepare('PRAGMA usage_epoch.journal_mode').get()?.journal_mode !== 'delete')) throw Error('DENIED')
  ledger.exec('PRAGMA usage_epoch.synchronous=FULL; PRAGMA busy_timeout=1000')
  const version = ledger.prepare('PRAGMA user_version').get()?.user_version
  if (version === 0 || version === 1 || version === 2) {
    ledger.exec('BEGIN IMMEDIATE')
    try {
      if (version < 2) {
        ledger.exec(`CREATE TABLE usage_epoch.receipt_epoch (
          singleton INTEGER PRIMARY KEY CHECK(singleton=1), value TEXT NOT NULL
        ) STRICT`)
        ledger.prepare('INSERT INTO usage_epoch.receipt_epoch VALUES (1,?)').run(randomUUID())
      }
      if (version !== 0) ledger.exec('ALTER TABLE supervisor_usage RENAME TO previous_usage')
      ledger.exec(`CREATE TABLE supervisor_usage (
        request_id TEXT PRIMARY KEY, sender TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('pending','confirmed','superseded'))
      ) STRICT;
      CREATE UNIQUE INDEX supervisor_pending_sender ON supervisor_usage(sender) WHERE status='pending'`)
      if (version !== 0) ledger.exec(`INSERT INTO supervisor_usage
        SELECT request_id, sender, 'pending' FROM previous_usage;
        DROP TABLE previous_usage`)
      ledger.exec('PRAGMA main.user_version=3; COMMIT')
    } catch (error) {
      if (ledger.isTransaction) ledger.exec('ROLLBACK')
      throw error
    }
  } else if (version !== 3) throw Error('DENIED')
  const decision = ledger.prepare(`SELECT value, EXISTS(
    SELECT 1 FROM main.supervisor_usage WHERE sender=? AND status='pending'
  ) AS pending FROM usage_epoch.receipt_epoch WHERE singleton=1`)
  const outstanding = ledger.prepare("SELECT sender, request_id FROM supervisor_usage WHERE status='pending' ORDER BY sender")
  function ticket(sender: unknown, requestId: unknown): UsageRevocation {
    if (typeof sender !== 'string' || !/^[a-f0-9]{64}$/.test(sender) ||
        typeof requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestId)) throw Error('DENIED')
    return Object.freeze({ agent, fingerprint, sender, requestId })
  }

  // The caller retains the prepared ticket across uncertain outcomes. Only
  // a new intent gets a fresh ID. A replay must not invalidate live decisions.
  function prepareUsageRevocation(sender: string): UsageRevocation {
    return ticket(sender, randomUUID())
  }
  type UsageStatus = 'pending' | 'confirmed' | 'superseded'
  const lookup = ledger.prepare('SELECT sender, status FROM supervisor_usage WHERE request_id=?')
  function statusOf({ sender, requestId }: UsageRevocation): UsageStatus | null {
    const prior = lookup.get(requestId)
    if (!prior) return null
    const { status } = prior
    if (prior.sender !== sender || (status !== 'pending' && status !== 'confirmed' && status !== 'superseded'))
      throw Error('DENIED')
    return status
  }
  function validate(request: UsageRevocation) {
    current()
    if (request.agent !== agent || request.fingerprint !== fingerprint) throw Error('DENIED')
    return ticket(request.sender, request.requestId)
  }
  // Recovery probes are read-only. Only a verified absence permits the
  // caller to submit its saved ticket. Submission still checks under lock.
  function usageRevocationStatus(request: UsageRevocation) {
    return statusOf(validate(request))
  }
  function submitUsageRevocation(request: UsageRevocation): UsageStatus {
    const checked = validate(request)
    const { sender, requestId } = checked
    ledger.exec('BEGIN IMMEDIATE')
    try {
      const prior = statusOf(checked)
      if (prior !== null) {
        ledger.exec('COMMIT')
        return prior
      }
      ledger.prepare(`UPDATE supervisor_usage SET status='superseded'
        WHERE sender=? AND status='pending'`).run(sender)
      if (!ledger.prepare(`INSERT INTO supervisor_usage(request_id,sender,status)
        VALUES (?,?,'pending')`).run(requestId, sender).changes ||
        !ledger.prepare('UPDATE usage_epoch.receipt_epoch SET value=? WHERE singleton=1').run(randomUUID()).changes)
        throw Error('DENIED')
      ledger.exec('COMMIT')
      return 'pending'
    } catch (error) {
      if (ledger.isTransaction) ledger.exec('ROLLBACK')
      throw error
    }
  }

  // Each update must commit independently before dispatch or acknowledgement.
  function commit(next: string | null) {
    if (ledger.isTransaction || !update.run(next, agent, fingerprint, generation).changes)
      throw Error('DENIED')
    generation = next
    pending = next ? Object.freeze({ agent, fingerprint }) : null
  }
  return {
    // A pending withdrawal is effective here even if dispatch to the
    // daemon failed. After acknowledgement its local deny list takes over.
    checkUsage(query: UsageCheck): UsageDecision {
      current()
      const { nonce, sender } = query
      if (typeof nonce !== 'string' || nonce.length !== 36 ||
          typeof sender !== 'string' || !/^[a-f0-9]{64}$/.test(sender)) throw Error('DENIED')
      const row = decision.get(sender)
      if (typeof row?.value !== 'string' || row.value.length !== 36) throw Error('DENIED')
      return { nonce, sender, agentId: agent, allowed: !row.pending, epoch: row.value }
    },
    prepareUsageRevocation,
    usageRevocationStatus,
    submitUsageRevocation,
    // Convenience for a fresh, one-shot request only.
    revokeUsage<T>(sender: string, send: (request: UsageRevocation) => T): T {
      const request = prepareUsageRevocation(sender)
      if (submitUsageRevocation(request) !== 'pending') throw Error('DENIED')
      return send(request)
    },
    startupUsageRevocations(): UsageRevocation[] {
      current()
      return outstanding.all().map(row => ticket(row.sender, row.request_id))
    },
    usageRecovered(request: UsageRevocation) {
      current()
      if (request.agent !== agent || request.fingerprint !== fingerprint) throw Error('DENIED')
      return ledger.prepare(`UPDATE supervisor_usage SET status='confirmed'
        WHERE sender=? AND request_id=? AND status='pending'`)
        .run(request.sender, request.requestId).changes === 1
    },
    revoke<T>(send: () => T): T {
      commit(randomUUID())
      return send()
    },
    startupRevocation() {
      if (current() !== generation) throw Error('DENIED')
      return pending
    },
    recovered(request: ProfileRevocation | null) {
      if (request && request === pending) commit(null)
    }
  }
}
