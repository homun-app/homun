// B2 (fase b20-bug): il «Riprova» dell'avviso di risposta vuota. Quando un
// turno finisce senza risposta (nemmeno dopo l'unico tentativo) il loop
// scrive nell'avviso ciò che serve a ripeterlo — meta.retry {kind, payload}:
// lo stesso testo e la stessa origine (chi ha aperto il turno, le sue
// bandiere). L'RPC turn:retry riaccoda QUELLO: il turno nuovo è quello di
// prima, parola per parola; l'apertura porta retryOf (l'id dell'avviso), così
// la chat non mostra di nuovo la bolla dell'utente e un secondo clic non
// accoda un doppione. PURA rispetto alle dipendenze: il DB dei job e l'entry.
//
// Funzione 3 (dopo un errore): se l'avviso dice da quale messaggio era partito
// (meta.retryFrom) il turno NON si ripete, si RIPRENDE da dove si era fermato,
// con la stessa ripresa di un riavvio. Il messaggio non si riscrive e le azioni
// già fatte restano fatte. Quando si può lo decide shared/turn-retry.ts.
import type { DatabaseSync } from 'node:sqlite'
import { enqueueJob, listJobs } from '../main/store/jobs'
import { deliveryTransaction } from '../main/store/delivery'
import { retryMode } from '../shared/turn-retry'
import type { TranscriptEntry, TurnRetry } from '../shared/types'

export type RetryTurnResult =
  | { ok: true; jobId: number }
  | { ok: false; error: 'notRetryable' | 'alreadyQueued' | 'notEnqueued' | 'busy' }

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Il «Riprova» di questo avviso è già in coda o sta girando? */
function retryAlreadyQueued(db: DatabaseSync, agentId: string, retry: TurnRetry, entryId: number, from: unknown): boolean {
  return listJobs(db).some((j) => {
    if (j.agent_id !== agentId || j.kind !== retry.kind || (j.status !== 'queued' && j.status !== 'leased')) return false
    if (typeof from === 'number' && j.payload.entryId === from) return true
    if (retry.kind === 'task-run') return j.payload.retryOf === entryId
    return isRecord(j.payload.extraMeta) && j.payload.extraMeta.retryOf === entryId
  })
}

interface Transcript {
  entries: readonly TranscriptEntry[]
  updateMeta(id: number, meta: Record<string, unknown>): unknown
}

/** Work of the same conversation still to run: its messages would land inside the turn being resumed. */
function sameChatPending(db: DatabaseSync, agentId: string, retry: TurnRetry): boolean {
  return listJobs(db).some(j => j.agent_id === agentId && (j.status === 'queued' || j.status === 'leased') &&
    (retry.kind === 'task-run' ? j.kind === 'task-run' && j.payload.taskId === retry.payload.taskId
      : j.kind === 'user-message' || j.kind === 'routine-run'))
}

/** Queues the failed turn from its last step and opens it again. All or nothing. */
function resumeTurn(db: DatabaseSync, agentId: string, notice: TranscriptEntry, retry: TurnRetry, now: number, chat: Transcript): RetryTurnResult {
  if (sameChatPending(db, agentId, retry)) return { ok: false, error: 'busy' }
  const from = notice.meta!.retryFrom as number
  const opening = chat.entries.find(e => e.id === from)
  const end = chat.entries.find(e => e.id > notice.id && e.kind === 'event' && e.meta?.turnEnd === 'STOPPED' && e.meta.taskId === opening?.meta?.taskId)
  if (!opening || !end) return { ok: false, error: 'notRetryable' }
  return deliveryTransaction(db, () => {
    const job = enqueueJob(db, { agentId, kind: retry.kind, payload: { ...retry.payload, entryId: from }, runAt: now, now })
    if (!job) return { ok: false, error: 'notEnqueued' }
    const { turnEnd, stopReason: _reason, ...rest } = end.meta!
    chat.updateMeta(end.id, { ...rest, reopened: turnEnd })
    chat.updateMeta(notice.id, { ...notice.meta, retried: true })
    // The message now belongs to the job that carries it on.
    if (typeof opening.meta?.queueJobId === 'number') chat.updateMeta(from, { ...opening.meta, queueJobId: job.id })
    return { ok: true, jobId: job.id }
  })
}

/** Riaccoda il turno finito con risposta vuota (l'entry è l'avviso col meta.retry del loop). */
export function retryTurn(db: DatabaseSync, agentId: string, entry: TranscriptEntry | undefined, now: number = Date.now(), chat?: Transcript): RetryTurnResult {
  const raw = isRecord(entry?.meta) ? entry.meta.retry : undefined
  if (
    !entry || entry.agentId !== agentId || entry.kind !== 'notice' ||
    !isRecord(raw) || (raw.kind !== 'user-message' && raw.kind !== 'task-run') || !isRecord(raw.payload)
  ) {
    return { ok: false, error: 'notRetryable' }
  }
  const retry: TurnRetry = { kind: raw.kind, payload: raw.payload }
  if (retryAlreadyQueued(db, agentId, retry, entry.id, entry.meta?.retryFrom)) return { ok: false, error: 'alreadyQueued' }
  if (chat) {
    const mode = retryMode(chat.entries, entry)
    if (!mode) return { ok: false, error: 'notRetryable' }
    if (mode === 'resume') return resumeTurn(db, agentId, entry, retry, now, chat)
  }
  // il meta dell'avviso NON si tocca: resta quello del turno di partenza
  const payload = retry.kind === 'task-run'
    ? { ...retry.payload, retryOf: entry.id }
    : { ...retry.payload, extraMeta: { ...(isRecord(retry.payload.extraMeta) ? retry.payload.extraMeta : {}), retryOf: entry.id } }
  // enqueueJob ha la guardia centrale (bot rimosso, coda piena): rifiuta con null
  const job = enqueueJob(db, { agentId, kind: retry.kind, payload, runAt: now, now })
  return job ? { ok: true, jobId: job.id } : { ok: false, error: 'notEnqueued' }
}
