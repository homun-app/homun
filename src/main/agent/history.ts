// Cronologia del modello (§5.3) — modulo PURO (nessun import Electron):
// stesso input → stesso output, testabile in nodo puro con vitest.
//
// Invarianti:
// - [system, ...history] in ordine cronologico, il messaggio utente corrente
//   compare UNA volta sola (è l'ultimo entry del transcript passato in input)
// - le immagini dell'utente si attaccano all'ULTIMO messaggio utente
// - il taglio avviene solo a confine di turno (un messaggio utente inizia un
//   turno): mai un tool-result senza la sua tool-call, mai una tool-call senza
//   result (in quel caso si aggiunge un result sintetico "interrupted")
//
// Fase 3 (§3bis L2): l'agente parla SOLO tramite tool. Le entry 'send-message'
// tornano al modello come tool call + tool result (il modello vede COSA ha
// detto all'utente, non un testo assistant); le entry 'thinking' (testo libero
// generato dal modello) tornano come contenuto assistant.
//
// U4 (fase pulizia · ritocchi): ogni messaggio utente comincia con la sua
// ora di invio («[Sent: Friday, 2026-11-06 15:30 (Europe/Rome)]», una riga
// vuota, poi il testo), dal createdAt GIÀ salvato dell'entry: lo stesso
// messaggio dà sempre lo stesso testo, il prefisso resta identico fra i turni
// e la cache del provider tiene. Il riassunto della compattazione non lo
// riceve; le entry non cambiano (il timbro vive solo nel contenuto per il
// modello, mai nella storia salvata né in chat).
import { isExactNoResponse } from '../../shared/silence'
import type { ChatMessage } from './llm'
import type { TranscriptEntry, SendMessageMeta, SendMessagePayload, ReadingPageMeta } from '../../shared/types'
// fase 9 (punto 0b): il result di una send di testo riporta l'inizio del testo
import { deliveredResultText } from './turn-sends'
import { systemTimeZone, withSentStamp } from './current-time'

/**
 * Fase pagine (G2/G6): la pagina che l'utente sta leggendo, dal meta del
 * messaggio (mai nel testo salvato in chat). Un meta malformato è ignorato.
 */
export type { ReadingPageMeta }

export function readingPageOf(e: TranscriptEntry): ReadingPageMeta | null {
  const p = (e.meta as { readingPage?: unknown } | null)?.readingPage
  if (!p || typeof p !== 'object') return null
  const r = p as { id?: unknown; title?: unknown; version?: unknown }
  if (typeof r.id !== 'string' || !r.id || typeof r.title !== 'string' || !r.title || typeof r.version !== 'number') return null
  return { id: r.id, title: r.title, version: r.version }
}

/**
 * Fase pagine (G2/G6): la riga UNICA che dice al modello quale pagina sta
 * leggendo l'utente. Testo per il modello: deterministica dal meta, così la
 * stessa entry dà sempre lo stesso prefisso (come il timbro [Sent: …]).
 * Ritocchi (P1): il titolo entra escapato con JSON.stringify — virgolette,
 * barre e a-capo non possono chiudere le virgolette né spezzare la riga; per
 * i titoli normali l'output è identico a prima.
 */
export function readingPageLine(page: ReadingPageMeta): string {
  return `[The user is reading the page ${JSON.stringify(page.title)} (id ${page.id}, version ${page.version}).]`
}

/**
 * SC1 (fase sveglie-connettori): righe di stato dei server MCP cambiate prima
 * di questo turno, dal meta dell'entry (mai nel testo visibile in chat).
 * Un meta malformato è ignorato (come readingPageOf).
 */
function mcpStateNotesOf(e: TranscriptEntry): string[] {
  const raw = (e.meta as { mcpStateNotes?: unknown } | null)?.mcpStateNotes
  if (!Array.isArray(raw)) return []
  return raw.filter((line): line is string => typeof line === 'string' && line.length > 0)
}

/**
 * Fase pagine (G2/G6) + SC1 (fase sveglie-connettori): il contenuto di un
 * messaggio utente per il modello — la riga della pagina letta (se c'è), le
 * eventuali righe di cambio stato MCP (se ci sono), poi il timbro [Sent: …]
 * di U4 e il testo. Usata da toMessages e dalla consegna a metà turno (M5).
 */
export function stampedUserContent(
  text: string,
  createdAt: number,
  timeZone: string,
  page: ReadingPageMeta | null,
  contextLines?: readonly string[]
): string {
  const stamped = withSentStamp(text, createdAt, timeZone)
  const prefix: string[] = []
  if (page) prefix.push(readingPageLine(page))
  if (contextLines?.length) prefix.push(...contextLines)
  return prefix.length ? `${prefix.join('\n')}\n${stamped}` : stamped
}

function userContentForModel(e: TranscriptEntry, timeZone: string): string {
  return stampedUserContent(e.content, e.createdAt, timeZone, readingPageOf(e), mcpStateNotesOf(e))
}

const DEFAULT_MAX_MESSAGES = 40

/** meta.message di una entry send-message, se presente e ben formata. */
function payloadOf(e: TranscriptEntry): SendMessageMeta | null {
  if (e.kind !== 'send-message' || !e.meta) return null
  const m = e.meta as Partial<SendMessageMeta>
  return m.message ? (m as SendMessageMeta) : null
}

/** La tool-call che ha prodotto la entry send-message (meta.call, con ripiego sul payload). */
export function sendCallOf(e: TranscriptEntry): { name: string; arguments: string } {
  const m = payloadOf(e)
  if (m?.call) return { name: m.call.name, arguments: m.call.arguments }
  const p = m?.message
  if (p?.type === 'widget') return { name: 'ask_user', arguments: JSON.stringify(p) }
  if (p?.type === 'draft') return { name: 'draft_external', arguments: JSON.stringify(p) }
  // fase 8: i payload task/rule tornano col tool CHE LI HA CREATI (non come
  // send_to_user con argomenti fuori schema: certi modelli rispondono vuoto)
  if (p?.type === 'task') return { name: 'create_task', arguments: JSON.stringify({ title: p.title, brief: p.title }) }
  if (p?.type === 'rule') return { name: 'propose_rule_change', arguments: JSON.stringify({ kind: p.kind, text: p.text, ...(p.why !== undefined ? { why: p.why } : {}) }) }
  return { name: 'send_to_user', arguments: JSON.stringify({ text: e.content }) }
}

/**
 * Fase risposta (R9): una send-message di TESTO torna al modello come TESTO
 * assistant — la risposta finale (meta.final), i ripieghi e le vecchie send
 * prodotte da send_to_user in chat privata. Restano coppie chiamata/risultato
 * solo message_user (meta.call.name) e le send dei turni di GRUPPO
 * (meta.groupChain); le deleghe send_to_agent (meta.agentSend) restano
 * coppie come oggi (il loro result è l'esito della coda, non «consegnato»).
 */
function textSendAsAssistantText(e: TranscriptEntry): boolean {
  const m = payloadOf(e)
  if (!m) return false
  const p = m.message
  if (p?.type !== 'text') return false
  if (m.agentSend) return false
  // correzione C3: le send dei turni di gruppo portano la catena in meta
  if ((e.meta as { groupChain?: unknown } | null)?.groupChain) return false
  // message_user resta coppia chiamata/risultato (è un tool vero); le send
  // senza call (finali, ripieghi) e le vecchie send_to_user in privato sono
  // testo assistant
  return m.call === undefined || m.call.name === 'send_to_user'
}

/** Il tool result che il modello vede per una send-message: cosa sa l'utente e come è finita. */
export function sendResultText(e: TranscriptEntry): string {
  const m = payloadOf(e)
  const p = m?.message
  // fase 7 (correzione A2): la delega a un altro bot NON è "inviato all'utente":
  // il turno successivo trova la coppia chiamata/risultato con l'esito della coda
  if (m?.agentSend) {
    return `message queued for ${m.toAgentName ?? 'another bot'} (hop ${m.hop ?? 1}): the other bot does not see this conversation`
  }
  if (p?.type === 'task' && Number.isSafeInteger(p.taskId)) return `Created task #${p.taskId}.`
  if (m && p?.type === 'widget') {
    if (m.respondedValue !== undefined) return `the user answered: ${JSON.stringify(m.respondedValue)}`
    if (m.widgetDismissed) return "widget shown to the user, then dismissed: the user moved on without answering"
    return "widget shown to the user: turn ended awaiting the answer"
  }
  if (m && p?.type === 'draft') {
    if (m.status === 'sent') return "draft sent by the user who confirmed it"
    if (m.status === 'discarded') return "draft discarded by the user"
    return "draft created and shown to the user: it will be sent only if the user confirms"
  }
  // fase risposta (R9): il result ESATTO che il modello ha visto nel turno,
  // quando la consegna l'ha salvato (message_user: tetto dei 500 caratteri e
  // trattenute dichiarate) — la storia ricostruita resta identica a quella
  // letta, anche se la funzione dovesse cambiare
  if (typeof m?.resultText === 'string') return m.resultText
  // fase 9 (punto 0b): per le send di TESTO il result riporta l'inizio di ciò
  // che l'utente ha ricevuto — il modello può verificare che è arrivato intero
  // (il bug dei messaggi multipli nasceva da un result senza riscontro);
  // held = entry trattenuta nell'outbox di un turno automatico (fase 6)
  return deliveredResultText(e.content, { held: m?.held === true })
}

/**
 * Fase 16b correzioni (P1): la event discreta del riepilogo di chiusura nella
 * chat privata del coordinatore (meta.summaryMessageId numerico + meta.call
 * valida) — per il modello è una send_to_user: torna {call, resultText} se la
 * entry deve entrare nella storia, null altrimenti (tutte le altre event e le
 * righe scritte prima della correzione restano fuori, come sempre).
 */
function summaryEventOf(e: TranscriptEntry): { call: { name: string; arguments: string }; resultText: string } | null {
  if (e.kind !== 'event' || typeof e.meta?.summaryMessageId !== 'number' || !e.meta.call) return null
  const c = e.meta.call as { name?: unknown; arguments?: unknown }
  if (typeof c.name !== 'string' || !c.name || typeof c.arguments !== 'string') return null
  if (typeof e.meta.resultText !== 'string') return null
  return { call: { name: c.name, arguments: c.arguments }, resultText: e.meta.resultText }
}

// A successful library write also emits a card. Keep its exact delivery
// receipt, but only replay the document body or chart spec once. The stored entries and
// the digest remain unchanged. Ambiguous or standalone cards keep both pairs.
function foldLibraryReceipt(entries: TranscriptEntry[], i: number, messages: ChatMessage[]): boolean {
  const sent = entries[i]!
  const meta = payloadOf(sent)
  const card = meta?.message
  const call = meta?.call
  if (!call?.id || !call.arguments || !card || (card.type !== 'document' && card.type !== 'chart')) return false
  if (card.type === 'chart') {
    if (call.name !== 'visualize') return false
  } else if (!['write_document', 'edit_document'].includes(call.name) ||
      !Number.isSafeInteger(card.version) || card.version < 1) return false
  if (!card.id || !card.title || card.title !== sent.content ||
      Object.keys(sent.meta ?? {}).some(k => !['call', 'message', 'taskId'].includes(k))) return false
  const result = entries[i - 1]
  const action = entries[i - 2]
  if (action?.kind !== 'tool-call' || result?.kind !== 'tool-result' || result.meta?.error ||
      !result.content || action.meta?.id !== call.id || result.meta?.callId !== call.id ||
      action.meta?.name !== call.name || action.meta?.arguments !== call.arguments ||
      action.agentId !== sent.agentId || result.agentId !== sent.agentId ||
      action.meta?.taskId !== sent.meta?.taskId || result.meta?.taskId !== sent.meta?.taskId) return false
  const saved = result.meta.libraryCard as Partial<typeof card> | undefined
  if (saved?.type !== card.type || saved.id !== card.id || saved.title !== card.title) return false
  if (card.type === 'document' && (saved.type !== 'document' || saved.version !== card.version)) return false
  const last = messages.at(-1)
  if (last?.role !== 'tool' || last.toolCallId !== call.id || last.content !== result.content) return false
  last.content += '\n' + sendResultText(sent)
  return true
}

// Without it the request above looks unanswered, and the model takes it up again with the next one.
export const STOPPED_WORK = '[System status] The user pressed Stop: the work above ended there, unfinished. Do not take it up again on your own. ' +
  'If a later message asks for it, corrects it or gives you the screen back, go on from what is already done.'

/** The end of a turn a person stopped. A time limit or a deleted bot also interrupts, without this mark. */
export const stoppedByUser = (e: TranscriptEntry): boolean =>
  e.kind === 'event' && e.meta?.turnEnd === 'STOPPED' && e.meta.stoppedByUser === true

/** entries → messaggi: i tool-call si aggregano al messaggio assistant, i result diventano messaggi tool. */
function toMessages(entries: TranscriptEntry[], timeZone: string, users: Map<TranscriptEntry, ChatMessage>): ChatMessage[] {
  const msgs: ChatMessage[] = []
  for (const [index, e] of entries.entries()) {
    if (e.kind === 'message') {
      // residuo fase 2a: un assistant vuoto (stream interrotto da crash/errore
      // prima di qualsiasi token) non deve mai arrivare al modello — Anthropic
      // e altri provider rifiutano i blocchi di testo vuoti. Se la risposta
      // conteneva tool call, le entry tool-call seguenti si aggregano da sole
      // in un assistant con sole chiamate (contenuto testo assente).
      if (e.role === 'assistant' && !e.content.trim()) continue
      // U4: utente, [sistema], messaggi da altri bot e aperture delle routine
      // portano l'ora di invio della LORO entry, sempre la stessa; fase pagine
      // (G2/G6): chi scrive dalla pagina aperta porta prima la riga di contesto
      if (e.role === 'user') {
        const message: ChatMessage = { role: 'user', content: userContentForModel(e, timeZone) }
        users.set(e, message)
        msgs.push(message)
      } else msgs.push({ role: 'assistant', content: e.content })
    } else if (e.kind === 'thinking') {
      // fase 3: il testo libero del modello è ragionamento interno — resta
      // contenuto assistant per il modello, MAI visibile all'utente in chat
      if (e.content.trim()) msgs.push({ role: 'assistant', content: e.content })
    } else if (e.kind === 'send-message') {
      if (foldLibraryReceipt(entries, index, msgs)) continue
      // fase 3 (§3bis L2) → fase risposta (R9): le send di TESTO tornano al
      // modello come TESTO assistant (la risposta finale, i ripieghi e le
      // vecchie send_to_user delle chat private: il modello non vede mai lo
      // schema vecchio da abbandonare). Le altre (widget, bozze, card,
      // message_user, le send dei gruppi e le deleghe) restano coppie
      // chiamata/risultato, come sempre
      if (textSendAsAssistantText(e)) {
        if (e.content.trim()) msgs.push({ role: 'assistant', content: e.content })
      } else {
        const call = { id: `send_${e.id}`, ...sendCallOf(e) }
        const prev = msgs[msgs.length - 1]
        if (prev && prev.role === 'assistant') {
          prev.toolCalls = [...(prev.toolCalls ?? []), call]
        } else {
          msgs.push({ role: 'assistant', content: '', toolCalls: [call] })
        }
        msgs.push({ role: 'tool', toolCallId: call.id, content: sendResultText(e) })
      }
    } else if (e.kind === 'event' && summaryEventOf(e)) {
      // fase 16b correzioni (P1): il riepilogo di chiusura del coordinatore è
      // una event discreta nella SUA chat privata, ma il modello l'ha detto
      // con send_to_user — la storia ricostruisce la coppia chiamata/risultato
      // col result IDENTICO a quello visto nel turno (meta.resultText, salvato
      // alla consegna). Le altre event restano fuori.
      const s = summaryEventOf(e)!
      const call = { id: `send_${e.id}`, name: s.call.name, arguments: s.call.arguments }
      const prev = msgs[msgs.length - 1]
      if (prev && prev.role === 'assistant') {
        prev.toolCalls = [...(prev.toolCalls ?? []), call]
      } else {
        msgs.push({ role: 'assistant', content: '', toolCalls: [call] })
      }
      msgs.push({ role: 'tool', toolCallId: call.id, content: s.resultText })
    } else if (e.kind === 'summary') {
      // fase 4: riepilogo dei turni più vecchi (compaction) — entra come
      // messaggio utente di contesto al posto delle entry che copre
      if (e.content.trim()) msgs.push({ role: 'user', content: `[summary of the previous turns]\n${e.content}` })
    } else if (e.kind === 'tool-call') {
      const prev = msgs[msgs.length - 1]
      const call = { id: String(e.meta?.id ?? e.id), name: String(e.meta?.name ?? ''), arguments: String(e.meta?.arguments ?? '{}') }
      if (prev && prev.role === 'assistant') {
        prev.toolCalls = [...(prev.toolCalls ?? []), call]
      } else {
        msgs.push({ role: 'assistant', content: '', toolCalls: [call] })
      }
    } else if (e.kind === 'tool-result') {
      msgs.push({ role: 'tool', toolCallId: String(e.meta?.callId ?? ''), content: e.content })
    }
    else if (stoppedByUser(e)) msgs.push({ role: 'user', content: STOPPED_WORK })
    // notice/approval/event non entrano nella storia del modello — tranne la
    // event del riepilogo di chiusura (P1, fase 16b correzioni) e lo Stop dell'utente
  }
  return msgs
}

/** Taglia rispettando i confini di turno: il suffix conservato parte da un messaggio utente. */
function trimToTurnBoundary(msgs: ChatMessage[], max: number, openings: Set<ChatMessage>): ChatMessage[] {
  if (msgs.length <= max) return msgs
  const firstAllowed = msgs.length - max
  for (let i = firstAllowed; i < msgs.length; i++) {
    if (openings.has(msgs[i]!)) return msgs.slice(i)
  }
  // nessun confine disponibile nel budget: mantiene il budget, il repair sotto
  // sistemera' gli orfani eventuali
  return msgs.slice(firstAllowed)
}

/**
 * Ripara le coppie tool orfane dopo il taglio (o dopo un interrupt):
 * - tool-result la cui tool-call è stata tagliata → scartato
 * - tool-call rimasta senza result → result sintetico "interrupted"
 */
function repairToolPairs(msgs: ChatMessage[]): ChatMessage[] {
  const out: ChatMessage[] = []
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i]
    if (m.role === 'tool') {
      const callSeen = msgs.slice(0, i).some(
        (x) => x.role === 'assistant' && x.toolCalls?.some((tc) => tc.id === m.toolCallId)
      )
      if (!callSeen) continue // result orfano: la sua call è fuori dal taglio
      out.push(m)
      continue
    }
    out.push(m)
    if (m.role === 'assistant' && m.toolCalls?.length) {
      // result che seguono subito la chiamata, prima del prossimo messaggio non-tool
      const answered = new Set<string>()
      let j = i + 1
      while (j < msgs.length && msgs[j].role === 'tool') {
        answered.add(msgs[j].toolCallId ?? '')
        j++
      }
      for (const tc of m.toolCalls) {
        if (!answered.has(tc.id)) out.push({ role: 'tool', toolCallId: tc.id, content: 'interrupted' })
      }
    }
  }
  return out
}

export interface BuildMessagesOptions {
  /** Budget massimo di messaggi di storia (escluso il system). */
  maxMessages?: number
  /** U4: il fuso dei timbri [Sent: …]; di default quello del sistema (UTC se non valido). */
  timeZone?: string | null
}

/**
 * Costruisce i messaggi per il modello a partire dal transcript (che INCLUDE
 * già il messaggio utente corrente come ultimo entry). Funzione pura: non
 * modifica gli input.
 */
export function buildMessages(
  system: string,
  entries: TranscriptEntry[],
  currentImages?: string[],
  opts: BuildMessagesOptions = {}
): ChatMessage[] {
  return buildTurnMessages(system, entries, currentImages, opts).messages
}

// Filter before estimating, selecting a previous digest or building the prompt.
export function historyScope(entries: TranscriptEntry[], taskId?: number, missionRoot?: number): TranscriptEntry[] {
  return entries.filter(e => e.meta?.taskId === taskId && e.meta?.missionRoot === missionRoot)
}

// A correction delivered within the active turn shares its opening. A queued
// job, a terminal event or a different scope starts an independent turn.
export function turnOpenings(entries: TranscriptEntry[]): TranscriptEntry[] {
  const openings: TranscriptEntry[] = []
  let active: TranscriptEntry | undefined
  for (const e of entries) {
    if (e.kind === 'event' && e.meta?.turnEnd) active = undefined
    if (e.kind !== 'message' || e.role !== 'user') continue
    const revision = e.meta?.revisionOf
    const root = (active?.meta?.work as { root?: number } | undefined)?.root ?? active?.meta?.revisionOf
    if (active && typeof revision === 'number' && (revision === active.id || revision === root) &&
        e.meta?.queueJobId === undefined && e.agentId === active.agentId &&
        e.meta?.taskId === active.meta?.taskId && e.meta?.missionRoot === active.meta?.missionRoot) continue
    openings.push(e)
    active = e
  }
  return openings
}

// An already scheduled compaction needs one history slot for its summary.
// Count the same messages as the actual turn, including repaired tool pairs.
// A suffix starts at an opening, never at an in-turn correction.
export function firstTurnFittingSummary(entries: TranscriptEntry[], openings: TranscriptEntry[]): number | undefined {
  // Each opening takes at least one slot. Only render the last possible turns.
  const recent = openings.slice(1 - DEFAULT_MAX_MESSAGES)
  if (!recent.length) return undefined
  const suffix = entries.slice(entries.indexOf(recent[0]!))
  const users = new Map<TranscriptEntry, ChatMessage>()
  const messages = toMessages(suffix, 'UTC', users)
  const byMessage = new Map(recent.map(e => [users.get(e)!, e.id]))
  for (let i = Math.max(0, messages.length - DEFAULT_MAX_MESSAGES + 1); i < messages.length; i++) {
    const id = byMessage.get(messages[i]!)
    if (id !== undefined && repairToolPairs(messages.slice(i)).length < DEFAULT_MAX_MESSAGES) return id
  }
  return undefined
}

// A turn too long to replay keeps what the two sides said to each other: the
// request, its corrections and what was delivered. Only the steps are left out.
const saidInTurn = (e: TranscriptEntry): boolean => e.kind === 'message' || stoppedByUser(e) ||
  (e.kind === 'send-message' && !payloadOf(e)?.agentSend && payloadOf(e)?.call?.name !== 'message_user')

function earlierTurns(visible: TranscriptEntry[], starts: TranscriptEntry[], first: number, room: number, timeZone: string): ChatMessage[] {
  const digest = visible[0]?.kind === 'summary' && visible[0].content.trim() ? toMessages([visible[0]], timeZone, new Map()) : []
  let kept: ChatMessage[] = []
  for (let i = first - 1; i >= 0; i--) {
    const turn = visible.slice(visible.indexOf(starts[i]!), visible.indexOf(starts[i + 1]!)).filter(saidInTurn)
    const said = repairToolPairs(toMessages(turn, timeZone, new Map()))
    if (digest.length + said.length + kept.length > room) break
    kept = [...said, ...kept]
  }
  return digest.length + kept.length <= room ? [...digest, ...kept] : kept
}

export function buildTurnMessages(
  system: string,
  entries: TranscriptEntry[],
  currentImages?: string[],
  opts: BuildMessagesOptions & { openingId?: number } = {}
): { messages: ChatMessage[]; opening?: ChatMessage } {
  const max = opts.maxMessages ?? DEFAULT_MAX_MESSAGES
  const timeZone = opts.timeZone === undefined ? systemTimeZone() : (opts.timeZone ?? 'UTC')
  const visible = effectiveEntries(entries)
  const users = new Map<TranscriptEntry, ChatMessage>()
  const messages = toMessages(visible, timeZone, users)
  const starts = turnOpenings(visible)
  const target = opts.openingId === undefined ? starts.at(-1) : starts.find(e => e.id === opts.openingId)
  const trimmed = trimToTurnBoundary(messages, max, new Set(starts.map(e => users.get(e)!)))
  const kept = repairToolPairs(trimmed)
  const first = trimmed.length < messages.length ? starts.findIndex(e => users.get(e) === trimmed[0]) : -1
  if (first >= 0) kept.unshift(...earlierTurns(visible, starts, first, max - kept.length, timeZone))
  const opening = target && users.get(target)
  const result: ChatMessage[] = [{ role: 'system', content: system }, ...kept]
  if (!opening || !kept.includes(opening)) return { messages: result }
  if (currentImages?.length) opening.images = [...(opening.images ?? []), ...currentImages]
  return { messages: result, opening }
}

/**
 * D5 (fase deleghe): quello che il modello VEDE DAVVERO di una storia —
 * l'ultimo summary più le sole entry con id > del suo coversUpTo (il
 * criterio di buildMessages, estratto per essere RIUSATO dalla
 * compattazione: la stima e il piano lavorano sulla stessa vista, mai sulla
 * storia intera).
 */
export function effectiveEntries(entries: TranscriptEntry[]): TranscriptEntry[] {
  const summary = entries.findLast(e => e.kind === 'summary' && typeof e.meta?.coversUpTo === 'number')
  // A digest is written after the current request but represents its prefix.
  // Its insertion ID must never make it the current user or revive an older digest.
  const cursor = summary?.meta?.coversUpTo as number | undefined
  const visible = summary && cursor !== undefined
    ? [summary, ...entries.filter(e => e.id > cursor &&
      !(e.kind === 'summary' && typeof e.meta?.coversUpTo === 'number'))]
    : entries
  const out: TranscriptEntry[] = []
  for (let i = 0; i < visible.length; i++) {
    const e = visible[i]!
    if (e.kind === 'message' && e.role === 'user' && e.meta?.initiator === 'LOOK_AROUND') {
      const end = silentCheckEnd(visible, i)
      if (end !== null) {
        i = end
        continue
      }
    }
    if (e.kind === 'thinking' && e.role === 'assistant' && isExactNoResponse(e.content)) continue
    // Refused by a check: kept for the person to read, never a source for the next answer
    if (e.meta?.withheld === true) continue
    out.push(e)
  }
  return out
}

// Only a complete, isolated check-in with an explicit silence marker can
// disappear from subsequent model context. Keep the durable transcript intact.
function silentCheckEnd(entries: TranscriptEntry[], start: number): number | null {
  const first = entries[start]!
  const calls = new Set<string>()
  for (let i = start; i < entries.length; i++) {
    const e = entries[i]!
    if (e.agentId !== first.agentId || e.meta?.taskId != null || e.meta?.missionRoot != null || e.meta?.groupId != null) return null
    if (i === start) continue
    if (e.kind === 'thinking' && e.role === 'assistant') continue
    if (e.kind === 'tool-call' && typeof e.meta?.id === 'string' && !calls.has(e.meta.id)) {
      calls.add(e.meta.id)
      continue
    }
    if (e.kind === 'tool-result' && typeof e.meta?.callId === 'string' && calls.delete(e.meta.callId)) continue
    const last = entries[i - 1]!
    return e.kind === 'event' && e.meta?.turnEnd === 'FINISHED' && !calls.size &&
      last.kind === 'thinking' && isExactNoResponse(last.content) ? i : null
  }
  return null
}

/**
 * Fase 3 (§3bis L2): estrae i messaggi che l'utente VEDE in chat da una
 * sequenza di entry — solo le 'send-message' (text/widget/draft), MAI il
 * testo libero del modello (kind 'thinking'). `sinceId` limita al turno
 * corrente (le entry successive a quella che lo ha aperto).
 * Fase 8 (residuo 0a): le deleghe send_to_agent (meta.agentSend, "A <nome
 * bot>") NON sono messaggi all'utente — non contano come risposta visibile
 * e non producono notifiche agent-done di un turno che ha solo delegato.
 */
export function visibleReplyEntries(entries: TranscriptEntry[], sinceId = 0): TranscriptEntry[] {
  return entries.filter((e) => e.id > sinceId && e.kind === 'send-message' && !(e.meta as Partial<SendMessageMeta> | null)?.agentSend)
}
