// Fase 9 (punto 0): le regole dei send_to_user DENTRO un turno — modulo PURO.
//
// Diagnosi del bug dei "tre messaggi per una sola azione" (DB di sviluppo,
// entry 158–204): le send arrivavano integre (arguments con virgolette e a
// capo corretti, verificato), ma il tool result diceva solo "inviato
// all'utente" senza nessun riscontro sul testo, e le congetture del modello
// ("The final message got cut…") restavano nel transcript come entry thinking
// che i turni successivi rileggevano come assistant content: il modello
// rileggeva le proprie lamentele, le prendeva per evidenza e rimandava il
// messaggio, spezzato in più send, con riempitivi ("Attivata.", "OK.").
// Queste funzioni chiudono il circolo: il result riporta l'inizio del testo
// consegnato (il modello può VERIFICARE), i duplicati non vengono riconsegnati
// e più messaggi di fila senza lavoro in mezzo non diventano chat.

import { facadeCovering } from './facades'
import { formatExternalDataEvidence } from '../../shared/agent-message'

/** Quanti caratteri del testo consegnato tornano al modello nel tool result. */
export const DELIVERED_PREVIEW_CHARS = 120

/** L'inizio del testo (primi 120 caratteri), per il result e per i messaggi di errore. */
export function previewOf(text: string, max = DELIVERED_PREVIEW_CHARS): string {
  const t = text.trim()
  return t.length > max ? t.slice(0, max) + '…' : t
}

/**
 * Il result di send_to_user (punto 0b): riporta l'inizio del testo consegnato
 * così il modello può verificare che è arrivato intero, e gli dice di non
 * ripeterlo. `held` = trattenuto nell'outbox di un turno automatico (fase 6).
 */
export function deliveredResultText(text: string, opts: { held?: boolean } = {}): string {
  const base = `delivered to the user: "${previewOf(text)}"`
  if (opts.held) {
    return `${base} — delivery is deferred to the next delivery window or when the chat opens, unless urgent. Do not repeat it.`
  }
  return `${base}. Do not repeat it.`
}

/**
 * Dedup (punto 0c): il testo è UGUALE a uno già consegnato in questo turno o
 * è CONTENUTO in uno già consegnato → non va consegnato di nuovo.
 * Confronto sul testo trimmato (case-sensitive: meno falsi positivi).
 */
export function isDuplicateSend(delivered: readonly string[], text: string): boolean {
  const t = text.trim()
  if (!t) return false
  return delivered.some((d) => {
    const dt = d.trim()
    return dt === t || (dt.length > 0 && dt.includes(t))
  })
}

/** Il result per una send duplicata (punto 0c). */
export function alreadyDeliveredResult(text: string): string {
  return `already delivered to the user in this turn: "${previewOf(text)}". Do not repeat the same content.`
}

/**
 * Un tool è "lavoro" quando fa qualcosa DIVERSO dal parlare con l'utente:
 * qualunque tool tranne i tool di conversazione (send_to_user, message_user e
 * ask_user; le deleghe, le bozze, le card di offerta e i task contano come
 * lavoro: producono effetti o carte).
 */
export function isWorkTool(name: string): boolean {
  return name !== 'send_to_user' && name !== 'message_user' && name !== 'ask_user'
}

/**
 * Il result per una send NON consegnata perché troppe di fila (punto 0d):
 * il testo è diventato ragionamento, il modello deve fondere o chiudere.
 */
export function messageCapResult(): string {
  return 'Not delivered: in this turn the user has already received a message not followed by work. The text ended up in reasoning, not in chat. Do not repeat: if you are done, close the turn; if you have something NEW to add, merge it into a single message.'
}

/**
 * Fase 10 (residuo 0c): al massimo 3 send_to_user CONSEGNATI per turno — il
 * lavoro di uno stesso turno per l'utente sta in tre messaggi; dal quarto il
 * testo è ragionamento (come per il cap di fila).
 */
export const MAX_DELIVERED_PER_TURN = 3

/** Il result per la send oltre il tetto del turno (residuo 0c). */
export function turnCapResult(): string {
  return `Not delivered: in this turn the user has already received ${MAX_DELIVERED_PER_TURN} messages (the turn cap). The text ended up in reasoning, not in chat: if something essential is missing, close the turn and you will pick it up at the user's next message.`
}

/**
 * Il result per una send SENZA testo (visto nel valutare i comportamenti:
 * un modello a volte chiama send_to_user con text vuoto): niente consegna,
 * la chat non deve riempirsi di messaggi vuoti.
 */
export function emptySendResult(): string {
  return 'Not delivered: the text field is empty. Write the message in the text field of send_to_user, or do not call it if you have nothing to say.'
}

// ---- fase risposta (R2): message_user — solo progressi, tetto di caratteri ----
// Tetto e taglio sono la clampUserProgressMessage di Rakazo.
// da Rakazo (Apache 2.0), packages/adapters/src/user-progress.ts
/** Il tetto di caratteri di un progresso message_user (fase risposta R2). */
export const MESSAGE_USER_MAX_CHARS = 500

/** Il testo di un progresso: trimmato e tagliato a 500 caratteri con «…». */
export function clampProgressMessage(text: string, max = MESSAGE_USER_MAX_CHARS): string {
  const trimmed = text.trim()
  if (!trimmed) return ''
  if (trimmed.length <= max) return trimmed
  return `${trimmed.slice(0, max - 1).trimEnd()}…`
}

/**
 * Il result di message_user: come deliveredResultText (il modello può
 * VERIFICARE che il testo è arrivato), e quando il tetto ha tagliato lo DICE
 * — il progresso lungo non passerà inosservato.
 */
export function progressResultText(text: string, opts: { held?: boolean; truncated?: boolean } = {}): string {
  const base = deliveredResultText(text, opts)
  return opts.truncated
    ? `${base} (your message was longer than ${MESSAGE_USER_MAX_CHARS} characters and was cut: never put a report or long content in message_user — the complete answer goes in your final reply text).`
    : base
}

// ---- fase eval-deboli (D3): un turno che lancia subagenti, un messaggio ----

export interface FinalAfterSpawnInput {
  /** in questo turno almeno UNA spawn_subagent è RIUSCITA (una card, un figlio vero) */
  spawnedThisTurn: boolean
  /** all'utente è già stato consegnato almeno un messaggio in questo turno */
  deliveredThisTurn: boolean
}

/**
 * finalHeldAfterSpawn (pura, D3): il prompt promette «Afterwards: at most ONE
 * line to the user», ma il modello scrive message_user E un testo finale che
 * dice la stessa cosa — e il dedup (testi non identici) non lo ferma. La
 * regola deterministica: se nel turno è riuscita almeno una spawn e l'utente
 * ha già ricevuto un messaggio, il testo FINALE non si consegna (prende la
 * stessa strada del finale duplicato: resta ragionamento, visibile nei
 * Dettagli tecnici). I risultati dei subagenti arrivano in un turno
 * SUCCESSIVO (SUBAGENTS_DONE), dove questa regola non vale.
 */
export function finalHeldAfterSpawn(input: FinalAfterSpawnInput): boolean {
  return input.spawnedThisTurn && input.deliveredThisTurn
}

// Rebuild only the current direct routine's progress from the scoped transcript.
// The visible payload already reflects truncation and the one-urgent rule.
export function routineProgress(entries: readonly import('../../shared/types').TranscriptEntry[], opening: number, title: string) {
  const start = entries.findIndex(e => e.id === opening && e.kind === 'message' && e.role === 'user' &&
    e.meta?.initiator === 'ROUTINE' && e.meta.routineTitle === title)
  if (start < 0) return
  const texts: string[] = []
  let urgentUsed = false
  let sendsSinceWork = 0
  const work = new Map<string, string>()
  for (const e of entries.slice(start + 1)) {
    const m = e.meta
    if ((e.kind === 'message' && e.role === 'user' && m?.revisionOf !== opening) ||
        (e.kind === 'event' && m?.turnEnd)) break
    if (e.kind === 'tool-call' && e.role === 'assistant' && typeof m?.id === 'string' &&
        typeof m.name === 'string' && isWorkTool(m.name)) work.set(m.id, m.name)
    // An unanswered call, a refusal or a group activation alone is not evidence of work.
    if (e.kind === 'tool-result' && typeof m?.callId === 'string') {
      const tool = work.get(m.callId)
      work.delete(m.callId)
      if (tool && !m.error && (!m.activatedGroups || tool === 'find_tools' || m.webEvidence)) sendsSinceWork = 0
    }
    if (e.kind !== 'send-message' || e.role !== 'assistant' || !m || m.final || m.groupChain || m.agentSend) continue
    const name = (m.call as { name?: unknown } | undefined)?.name
    const message = m.message as { type?: unknown; text?: unknown; urgent?: unknown } | undefined
    if ((name !== 'message_user' && name !== 'send_to_user') || message?.type !== 'text' ||
        typeof message.text !== 'string' || !message.text.trim()) continue
    texts.push(message.text)
    urgentUsed ||= message.urgent === true
    work.clear()
    sendsSinceWork++
  }
  return { texts, urgentUsed, sendsSinceWork }
}

const EARLIER_REPORTS = 3
const EARLIER_REPORT_CHARS = 6000
const EARLIER_REPORTS_CHARS = 12_000

type EarlierReport = { at: number; text: string; contaminated: boolean; setup: boolean; leftOut?: number }

/**
 * The first report is the whole picture and the later ones only add to it: without
 * the first, everything it listed looks new again. So the first always stays, then
 * the latest ones that fit. The oldest kept after a gap says how many are missing.
 */
function baseAndLatest(reports: EarlierReport[]): EarlierReport[] {
  const [base, ...later] = reports
  if (!base) return []
  let room = EARLIER_REPORTS_CHARS - base.text.length, from = later.length
  while (from > 0 && (later.length - from < EARLIER_REPORTS || later[from - 1]!.text.length <= room)) room -= later[--from]!.text.length
  const kept = later.slice(from)
  if (from > 0 && kept[0]) kept[0] = { ...kept[0], leftOut: from }
  return [base, ...kept]
}

// What a recurring check already told the user. Memories written while reading
// the web wait for the user's confirmation, so they cannot carry this state.
export function earlierRoutineReports(entries: readonly import('../../shared/types').TranscriptEntry[], opening: number, title: string) {
  const reports: EarlierReport[] = []
  let own = false, run = false, ran = false
  for (const e of entries) {
    if (e.id >= opening) break
    const m = e.meta
    if (e.kind === 'message' && e.role === 'user' && m?.revisionOf == null) {
      own = run = m?.initiator === 'ROUTINE' && m.routineTitle === title
    } else if (e.kind === 'event' && m?.turnEnd) {
      ran ||= run && m.turnEnd === 'FINISHED'
      own = run = false
    }
    const created = m?.automation as { action?: unknown; name?: unknown } | undefined
    // Stop can fall between the two: the setup message is then in the turn that activates it.
    if ((created?.action === 'create' || (created?.action === 'resume' && !ran)) && created.name === title) own = true
    const text = (m?.message as { type?: unknown; text?: unknown } | undefined)
    if (!own || e.kind !== 'send-message' || e.role !== 'assistant' || m?.agentSend || text?.type !== 'text' ||
        typeof text.text !== 'string' || !text.text.trim()) continue
    const body = text.text.trim()
    // Unknown provenance is not trusted: only an explicit clean mark counts.
    reports.push({ at: e.createdAt, setup: !run, contaminated: m?.contaminated !== false,
      text: body.length > EARLIER_REPORT_CHARS ? body.slice(0, EARLIER_REPORT_CHARS) + '… [cut here: the rest of this report is not shown]' : body })
  }
  // "The routine is active" is no report: taken for one, the first run leaves out
  // what the bot happened to see while preparing it. After a finished run it is
  // the starting point that run was compared with.
  const last = baseAndLatest(reports.filter(r => ran || !r.setup))
  const setup = ran ? [] : reports.filter(r => r.setup).slice(-EARLIER_REPORTS)
  return { reports: last, setup, contaminated: [...last, ...setup].some(r => r.contaminated) }
}

// Tools that keep the bot's own records, write something or put the page away:
// none of them shows what the source says today.
const NOT_A_SOURCE = /^(?:memory|recall_memory|find_tools|search_history|read_history|task|await_shell|browser_close|(?:write|update|edit|create)[-_].+)$/

/**
 * A recurring check whose earlier runs read a source, while this one has not
 * even tried. The old pages are still in the conversation, so a model can
 * answer "nothing new" from last week's copy.
 */
export function routineSkippedSource(entries: readonly import('../../shared/types').TranscriptEntry[], opening: number, title: string): boolean {
  const calls = new Set<string>()
  let own = false, before = false
  for (const e of entries) {
    const m = e.meta
    if (e.kind === 'message' && e.role === 'user' && m?.revisionOf == null) own = m?.initiator === 'ROUTINE' && m.routineTitle === title
    else if (e.kind === 'event' && m?.turnEnd) own = false
    if (!own) continue
    if (e.kind === 'tool-call' && typeof m?.id === 'string' && typeof m.name === 'string' && isWorkTool(m.name) && !NOT_A_SOURCE.test(m.name)) {
      if (e.id > opening) return false
      calls.add(m.id)
    } else if (e.id < opening && e.kind === 'tool-result' && typeof m?.callId === 'string' && calls.has(m.callId) && !m.error) before = true
  }
  return before
}

/** The turn looked for a document, did not find it and opened no other: whatever it says about its contents is invented. */
export function documentStillUnread(entries: readonly import('../../shared/types').TranscriptEntry[], opening: number): boolean {
  const calls = new Set<string>()
  let missing = false
  for (const e of entries) {
    if (e.id <= opening) continue
    if (e.kind === 'tool-call' && e.meta?.name === 'read_document' && typeof e.meta.id === 'string') calls.add(e.meta.id)
    else if (e.kind === 'tool-result' && typeof e.meta?.callId === 'string' && calls.has(e.meta.callId)) {
      if (!/not found in the library/.test(e.content.slice(0, 400))) return false
      missing = true
    }
  }
  return missing
}

/** The last change this turn tried on a routine did not happen: a reply cannot say that it did. */
export function routineChangeFailed(entries: readonly import('../../shared/types').TranscriptEntry[], opening: number): boolean {
  const calls = new Set<string>()
  let failed = false
  for (const e of entries) {
    if (e.id <= opening) continue
    if (e.kind === 'tool-call' && e.meta?.name === 'update_state' && typeof e.meta.id === 'string' &&
        /"target":\s*"routine"/.test(String(e.meta.arguments)) && /"action":\s*"(?:create|update|pause|resume|delete)"/.test(String(e.meta.arguments))) calls.add(e.meta.id)
    else if (e.kind === 'tool-result' && typeof e.meta?.callId === 'string' && calls.has(e.meta.callId)) failed = !e.meta.automation && !e.meta.denied
  }
  return failed
}

/** The Homun tool a command line starts with, if any. Only names with an underscore: the others can be real programs. */
export function toolTypedAsCommand(command: string, tools: readonly { name: string }[]): string | undefined {
  const name = /^\s*(?:(?:ba|z)?sh\s+-l?c\s+["']\s*)?([a-z][a-z0-9]*(?:_+[a-z0-9]+)+)(?=[\s(:"']|$)/i.exec(command)?.[1]
  return name && (facadeCovering(name) || tools.some(t => t.name === name)) ? name : undefined
}

/** Last in the opening of a run: the text above speaks of the setup, and a small model goes on with that instead of the work. */
export const RUN_NOW = 'It is time: this is the scheduled run, and the routine is already set up. ' +
  'Do the work now with your tools and send its result. Do not describe the routine or ask whether to start.'

/** Without it a first run trusts the starting point the bot chose while preparing the routine, and says nothing. */
export const FIRST_REPORT = '[System context, not from the user] This routine has not reported anything to the user yet. ' +
  'A starting point or a list of reported items that you wrote while preparing it is not a report. ' +
  'Tell the user what the request covers as it stands now, including the period just before the routine began (the last day for a daily one). ' +
  'Stay silent only if there is nothing to tell, or if the user asked to hear only about a later change.'

const evidence = (reports: { at: number; text: string }[]) =>
  formatExternalDataEvidence('routine', reports.map(r => `[${new Date(r.at).toISOString().slice(0, 10)}] ${r.text}`).join('\n\n'))

/** The rule for a first run that follows a setup message, for its opening and for a silence that comes too early. */
export const FIRST_RUN_RULE = 'Keep what it promised: if it listed the current items in full and said they would not be repeated, leave those out. ' +
  'Otherwise the first report is complete: tell everything the request covers as it stands now, including the period just before the routine began ' +
  '(the last day for a daily one), even what you only saw, counted or noted as a starting point while preparing. ' +
  'List only what the request covers, without explaining what you left out.'

export function firstReportBlock(setup: { at: number; text: string }[]): string {
  return setup.length ? '[System context, not from the user] This is the first run of this routine. While preparing it you told the user the message below. ' +
    FIRST_RUN_RULE + ' Stay silent only if nothing is left to tell.\n' + evidence(setup) : FIRST_REPORT
}

export function earlierReportsBlock(reports: { at: number; text: string; leftOut?: number }[]): string {
  const leftOut = reports.find(r => r.leftOut)?.leftOut
  return 'This routine already reported the following to the user, oldest first. Use it as the reference for the previous check: ' +
    'report only what is new or changed, and end there: do not list again, count or sum up what stayed the same, even if an earlier report did. No saved memory is needed for this. ' +
    'The first is the starting picture and the later ones add to it: what any of them already told is not new, unless its latest known value changed. ' +
    (leftOut ? `${leftOut} reports between the first and the next one are not shown: before calling something new that may be in them, look it up with search_history. ` : '') +
    'Pages and results from earlier runs are out of date: read the source again now, before deciding that nothing changed.\n' +
    evidence(reports) + '\nEven where a report above goes over what stayed the same, yours does not.'
}
