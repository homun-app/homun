import { openChatText, openChatMeta } from './chat-protection'
// Fase 16c (C5): lo storico delle esecuzioni delle routine. I job 'routine-run'
// finiti restano nella tabella jobs ma senza un esito affidabile (retry,
// backoff, cancellazioni): routine_runs è la fonte dell'Attività globale —
// una riga per esecuzione, aperta quando il job parte e chiusa con l'esito.
// Il `reason` di un fallimento è un CODICE (credit | not-responding |
// rate-limit | cancelled | other), mai il testo grezzo del provider.
// Funzioni SQL pure: la connessione arriva da fuori, come in jobs.ts.
import { AsyncLocalStorage } from 'node:async_hooks'
import type { DatabaseSync } from 'node:sqlite'
import { deliveryTransaction } from './delivery'
import { assertAttempt } from './attempt'
import type { Job, RoutineTerminalFailure } from './jobs'
import type { ActivityFailReason } from '../../shared/types'

// Correlate by the producing attempt, never by title, agent or adjacent rows.
const outputScope = new AsyncLocalStorage<{ agent: string; job: number; attempt: number; run: number }>()
export function withRoutineOutput<T>(job: Job, run: number, work: () => T): T {
  return outputScope.run({ agent: job.agent_id, job: job.id, attempt: job.attempts, run }, work)
}

export function linkHeldOutput(db: DatabaseSync, entry: number, agent: string): void {
  const scope = outputScope.getStore()
  if (!scope || scope.agent !== agent) return
  db.prepare(`INSERT INTO routine_outputs(entry_id,job_id,attempt,run_id,held_at) VALUES(?,?,?,?,?)`)
    .run(entry, scope.job, scope.attempt, scope.run, Date.now())
}

export interface RoutineRun {
  id: number
  routine_id: number
  agent_id: string
  title: string
  started_at: number
  ended_at: number | null
  outcome: 'ok' | 'failed' | 'cancelled' | 'input_requested'
  reason: ActivityFailReason | null
}

/** Schema della tabella (usato da db.ts e dai test su :memory:). */
export const ROUTINE_RUNS_DDL = `
    CREATE TABLE IF NOT EXISTS routine_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      routine_id INTEGER NOT NULL,
      agent_id TEXT NOT NULL,
      title TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      ended_at INTEGER,
      outcome TEXT,
      reason TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_routine_runs_started ON routine_runs(started_at);
  `

interface RunRow {
  id: number; routine_id: number; agent_id: string; title: string
  started_at: number; ended_at: number | null; outcome: string | null; reason: string | null
}

function rowToRun(r: RunRow): RoutineRun {
  return {
    id: r.id,
    routine_id: r.routine_id,
    agent_id: r.agent_id,
    title: r.title,
    started_at: r.started_at,
    ended_at: r.ended_at,
    outcome: (r.outcome as RoutineRun['outcome']) ?? 'failed',
    reason: (r.reason as ActivityFailReason | null) ?? null
  }
}

/** Apre la riga di una esecuzione (il job routine-run è partito). */
export function startRoutineRun(db: DatabaseSync, input: { routineId: number; agentId: string; title: string; now: number }): number {
  const result = db.prepare('INSERT INTO routine_runs(routine_id, agent_id, title, started_at) VALUES(?,?,?,?)')
    .run(input.routineId, input.agentId, input.title.slice(0, 200), input.now)
  if (result.changes !== 1) throw Error('Routine activity was not started')
  return Number(result.lastInsertRowid)
}

// A lease can return to the queue after a crash. Reuse only the open
// activity row linked to that job, never another occurrence of this routine.
export function openRoutineAttempt(db: DatabaseSync, job: Job, now: number): number {
  return deliveryTransaction(db, () => {
    assertAttempt()
    const { routineId, title, routineRunId } = job.payload
    if (typeof routineId !== 'number' || typeof title !== 'string') throw Error('Invalid routine')
    if (typeof routineRunId === 'number' && db.prepare(
      'SELECT 1 FROM routine_runs WHERE id=? AND routine_id=? AND agent_id=? AND ended_at IS NULL'
    ).get(routineRunId, routineId, job.agent_id)) return routineRunId
    const id = startRoutineRun(db, { routineId, agentId: job.agent_id, title, now })
    const changed = db.prepare(`UPDATE jobs SET payload_json=json_set(payload_json,'$.routineRunId',?)
      WHERE id=? AND kind='routine-run' AND attempts=? AND status='leased'`).run(id, job.id, job.attempts)
    if (!changed.changes) throw Error('Job lease lost')
    return id
  })
}

/** Chiude la riga con l'esito (idempotente: una riga chiusa non si tocca). */
export function endRoutineRun(db: DatabaseSync, id: number, outcome: RoutineRun['outcome'], reason: ActivityFailReason | null, now: number): void {
  const result = db.prepare('UPDATE routine_runs SET ended_at = ?, outcome = ?, reason = ? WHERE id = ? AND ended_at IS NULL')
    .run(now, outcome, reason, id)
  if (!result.changes && !db.prepare('SELECT 1 FROM routine_runs WHERE id=? AND ended_at IS NOT NULL').get(id)) {
    throw Error('Routine activity was not closed')
  }
}

/** Le esecuzioni da un istante in poi (le più recenti prima), per l'Attività. */
export function listRoutineRuns(db: DatabaseSync, sinceMs?: number, limit = 200): RoutineRun[] {
  const where = sinceMs !== undefined ? 'WHERE started_at >= ?' : ''
  const params = sinceMs !== undefined ? [sinceMs, limit] : [limit]
  return (db
    .prepare(`SELECT * FROM routine_runs ${where} ORDER BY started_at DESC, id DESC LIMIT ?`)
    .all(...params) as unknown as RunRow[]).map(rowToRun)
}

/** Quanto teniamo lo storico (giorni) — potatura all'avvio del daemon. */
export const ROUTINE_RUNS_KEEP_DAYS = 90

/** Cancella le righe più vecchie dei giorni di conservazione; torna quante. */
export function pruneRoutineRuns(db: DatabaseSync, now: number, keepDays = ROUTINE_RUNS_KEEP_DAYS): number {
  const r = db.prepare('DELETE FROM routine_runs WHERE started_at < ?').run(now - keepDays * 86_400_000)
  return Number(r.changes)
}

/**
 * Il CODICE del motivo di un fallimento (puro): le stesse famiglie di errori
 * che la catena delle riserve riconosce, in parole che la UI traduce.
 */
export function routineFailReason(err: unknown): ActivityFailReason {
  const status = (err as { status?: unknown }).status
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err)
  if (/abort|interrupt|cancel/i.test(msg)) return 'cancelled'
  if (stopReasonRateLimited(err)) return 'rate-limit'
  if (typeof status === 'number' && status === 402) return 'credit'
  if (/\b402\b|credit|saldo|insufficient/i.test(msg)) return 'credit'
  if (typeof status === 'number' && status >= 500) return 'not-responding'
  if (typeof status === 'number' && (status === 401 || status === 403)) return 'credit'
  if (/timeout|timed out|etimedout|econnreset|econnrefused|fetch failed|network|terminated|HTTP 5\d\d/i.test(msg)) return 'not-responding'
  return 'other'
}

/** stopReasonOfError di loop-guard dice "rate-limit" senza importare il loop. */
function stopReasonRateLimited(err: unknown): boolean {
  const status = (err as { status?: unknown }).status
  if (typeof status === 'number' && status === 429) return true
  const msg = err instanceof Error ? err.message : String(err)
  return /\b429\b|rate.?limit|quota/i.test(msg)
}

/** last_run tracks the schedule cursor, including skipped ticks. Only show
 * successful completions retained in the activity history as successes. */
export function routineProgress(db: DatabaseSync, agentId?: string) {
  const rows = db.prepare(`
    SELECT r.id, w.routine_id AS waiting, MAX(h.ended_at) AS succeeded
    FROM routines r
    LEFT JOIN routine_waiting w ON w.routine_id = r.id
    LEFT JOIN routine_runs h ON h.routine_id = r.id AND h.outcome = 'ok'
    WHERE (? IS NULL OR r.agent_id = ?)
    GROUP BY r.id
  `).all(agentId ?? null, agentId ?? null)
  return new Map(rows.map(row => [Number(row.id), {
    waitingForBot: row.waiting !== null,
    lastSuccess: row.succeeded === null ? null : Number(row.succeeded)
  }]))
}

// A confirmed write is not a completion receipt for the whole routine.
// Never ask the model to reconstruct a write (possibly with new arguments).
export function routineTurnOutcome(db: DatabaseSync, job: Job, entry: number): 'ok' | 'cancelled' | 'input_requested' | RoutineTerminalFailure | null {
  const effects = db.prepare('SELECT state FROM effect_receipts WHERE root=?').all(entry)
  if (effects.some(e => e.state !== 'confirmed')) return 'unverified'
  const opening = db.prepare(`SELECT 1 FROM entries WHERE id=? AND agent_id=? AND kind='message' AND role='user'
    AND json_extract(meta,'$.initiator')='ROUTINE' AND json_extract(meta,'$.routineTitle')=?
    AND json_extract(meta,'$.taskId') IS NULL AND json_extract(meta,'$.missionRoot') IS NULL`)
    .get(entry, job.agent_id, String(job.payload.title))
  if (!opening) return effects.length ? 'unverified' : null
  // Mid-turn revisions belong to this opening. A new user request ends
  // the search even if a later turn on the same agent finished normally.
  const boundary = db.prepare(`SELECT kind, json_extract(meta,'$.turnEnd') AS outcome,
      json_extract(meta,'$.stopReason') AS reason
    FROM entries WHERE agent_id=? AND id>?
      AND json_extract(meta,'$.taskId') IS NULL AND json_extract(meta,'$.missionRoot') IS NULL
      AND ((kind='message' AND role='user' AND json_extract(meta,'$.revisionOf') IS NOT ?)
        OR (kind='event' AND json_extract(meta,'$.turnEnd') IS NOT NULL))
    ORDER BY id LIMIT 1`).get(job.agent_id, entry, entry)
  if (boundary?.kind === 'event' && boundary.outcome === 'FINISHED') return 'ok'
  if (effects.length) return 'unverified'
  // runTurn may return normally after recording a model error. A durable
  // stop is terminal even when the worker lost its acknowledgement.
  // A later independent request supersedes this unfinished occurrence.
  // Its own terminal and pending approvals must stay out of resume logic.
  if (boundary?.kind === 'message') return 'cancelled'
  if (!boundary) {
    // The worker can lose its lease between promoting the final text and
    // recording FINISHED. Opening chat may already have released that text.
    // A notice for a separate, still queued user job is not part of this turn.
    const last = db.prepare(`SELECT * FROM entries WHERE agent_id=? AND id>?
      AND json_extract(meta,'$.taskId') IS NULL AND json_extract(meta,'$.missionRoot') IS NULL
      AND NOT (kind='notice' AND role='system' AND json_extract(meta,'$.ui.id') IS 'notice.awayLine')
      AND NOT (kind='notice' AND role='system' AND json_extract(meta,'$.ui.id') IS 'notice.agentBusyQueued'
        AND json_type(meta,'$.queueJobId') IS 'integer' AND EXISTS (
          SELECT 1 FROM jobs q WHERE q.id=json_extract(entries.meta,'$.queueJobId')
            AND q.agent_id=entries.agent_id AND q.kind='user-message' AND q.status='queued'
            AND json_type(q.payload_json,'$.entryId') IS NULL))
      ORDER BY id DESC LIMIT 1`).get(job.agent_id, entry)
    if (last?.kind !== 'send-message' || last.role !== 'assistant' ||
        typeof last.meta !== 'string') return null
    const content = openChatText(db, 'entries', job.agent_id, Number(last.id), last.content)
    if (!content.trim()) return null
    const meta = JSON.parse(openChatMeta(db, job.agent_id, Number(last.id), last.meta))
    if (meta?.final !== true || meta.message?.type !== 'text' || meta.message.text !== content) return null
    if (meta.held === true && !db.prepare('SELECT 1 FROM outbox WHERE entry_id=? AND agent_id=?')
      .get(last.id, job.agent_id)) return null
    return 'ok'
  }
  if (boundary.kind !== 'event') return null
  // Responses run as separate user jobs. Record the request as history,
  // leaving the interactive card responsible for its current state.
  if (boundary.outcome === 'AWAITING_USER') return 'input_requested'
  if (boundary.outcome === 'SUPERSEDED') return 'cancelled'
  if (boundary.outcome !== 'STOPPED') return null
  if (boundary.reason === 'interrupt') return 'cancelled'
  return boundary.reason === 'rate-limit' ? 'rate-limit' : 'other'
}
