// B2 (fase b20-bug): le righe della chat che NON si mostrano affatto. Nel
// transcript vero ogni turno del loop scrive anche ciò che la chat non rende
// (il ragionamento, l'evento di fine turno, le chiamate degli strumenti): la
// vista deve sapere quali righe sono invisibili, perché solo quelle mostrate
// contano per raccogliere l'avviso che torna dopo ogni apertura automatica
// (notice-rows) — e EntryRow deve restituire null esattamente per queste.
// Funzione PURA: la stessa decide per il rendering e per il raggruppamento.
import { isExactNoResponse } from '../../../shared/silence'
import { hidesUserBubble, openingRowFor } from './opening-rows'
import type { TranscriptEntry } from '../../../shared/types'

/** Ciò che l'utente ha scelto di vedere in chat (Impostazioni › Generali e il menu «Ragiona»). */
export interface ChatRowView {
  /** «Mostra il ragionamento in chat» (menu Ragiona): thinking, summary e fine turno */
  showReasoning: boolean
  /** «passaggi di debug» (Impostazioni › Generali): tool-call e tool-result */
  debugSteps: boolean
}

/** The bot changed its own profile: said in the column, not in the chat. */
export const isProfileChange = (e: TranscriptEntry): boolean =>
  e.kind === 'event' && (e.meta?.ui as { id?: unknown } | undefined)?.id === 'event.selfProfileUpdated'

/**
 * True se la chat NON mostra questa entry (nessuna riga). È l'UNICA lista:
 * EntryRow la usa per restituire null, la vista per non farle spezzare i
 * gruppi degli avvisi.
 */
export function chatRowHidden(entry: TranscriptEntry, view: ChatRowView): boolean {
  switch (entry.kind) {
    case 'thinking':
      return !view.showReasoning || (entry.role === 'assistant' && isExactNoResponse(entry.content))
    case 'summary':
      return !view.showReasoning
    case 'tool-call':
    case 'tool-result':
      return !view.debugSteps
    case 'event':
      // gli esiti di turno (meta.turnEnd) sono dettaglio interno; gli altri eventi (la riga del riepilogo pubblicato, una routine creata) si vedono
      // meta.turnEnd è l'ESITO del turno ('FINISHED', 'STOPPED', …): basta che ci sia
      if (isProfileChange(entry)) return !view.debugSteps
      if (entry.meta?.reopened) return !view.debugSteps
      return entry.meta?.turnEnd !== undefined && entry.meta?.turnEnd !== null && entry.meta.turnEnd !== false && !view.showReasoning
    case 'notice':
      // the turn went on from here: what counts is how it ended
      return entry.meta?.retried === true && !view.debugSteps
    case 'send-message':
      // fase 6: trattenuto nell'outbox — invisibile finché non è consegnato
      return (entry.meta as { held?: unknown } | null)?.held === true
    case 'message':
      // il prompt nascosto della presentazione (BOT_INTRO) e la risposta a una domanda (vive già nella riga della card)
      return entry.role === 'user' && (openingRowFor(entry).kind === 'hidden' || hidesUserBubble(entry))
    default:
      return false
  }
}

/** True se l'entry è una risposta visibile del bot (send-message non trattenuta o messaggio assistant). */
export function isBotReplyEntry(entry: Pick<TranscriptEntry, 'kind' | 'role' | 'meta'>): boolean {
  if (entry.kind === 'message' && entry.role === 'assistant') return true
  if (entry.kind === 'send-message') {
    return (entry.meta as { held?: unknown } | null)?.held !== true
  }
  return false
}

/**
 * CE4 (fase chat-eventi): le notice «messaggio in coda» (`notice.agentBusyQueued`)
 * restano fino all'apertura del turno. Il fallimento prima dell'apertura
 * resta visibile. Il debug conserva tutte le righe originali.
 */
export function filterServedQueueNotices<T extends TranscriptEntry>(
  entries: readonly T[],
  view: Pick<ChatRowView, 'debugSteps'>,
  transcript: readonly TranscriptEntry[] = entries
): T[] {
  if (view.debugSteps) return [...entries]
  let lastReply = -1
  for (let i = entries.length - 1; i >= 0; i--) {
    if (isBotReplyEntry(entries[i]!)) {
      lastReply = i
      break
    }
  }
  // A reply from the previous turn does not consume any later sends.
  // Include hidden openings such as an answer attached to an existing card.
  const started = new Set<number>()
  for (const row of transcript) {
    if (row.kind === 'message' && row.role === 'user' && typeof row.meta?.queueJobId === 'number') {
      started.add(row.meta.queueJobId)
    }
  }
  return entries.filter((entry, idx) => {
    if (entry.kind !== 'notice') return true
    const uiId = (entry.meta as { ui?: { id?: unknown } } | null)?.ui?.id
    if (uiId !== 'notice.agentBusyQueued') return true
    const job = entry.meta?.queueJobId
    if (typeof job !== 'number') return idx >= lastReply // legacy CE4
    return !started.has(job) && (!entry.meta?.queueClosed || entry.meta.queueFailed === true)
  })
}
