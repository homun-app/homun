// Stato di modulo e funzioni di supporto condivise dalle fasi del turno
// (apertura, preparazione, passi, chiusura). Stavano tutte in loop.ts: vivono
// qui perché ogni fase le usa SENZA importare loop.ts (niente cicli).
import type { DatabaseSync } from 'node:sqlite'
import { afterDeliveryCommit } from '../../store/delivery'
import { bindDraft, readDraftServers } from '../../mcp/draft-route'
import { serverOfToolName } from '../../mcp/slug'
import {
  getAgent, getEntries, updateAgent, appendEntry, updateEntryMeta, getSetting,
  type AppendEntry
} from '../../store/db'
import { recordPendingApproval, setApprovalRowStatus, setApprovalRowDecision } from '../../store/approvals-center'
import { formatUi, ui } from '../../../shared/ui-text'
import { UI, type UiMessage } from '../../../shared/ui-messages'
import type {
  UiText, SandbotEvent, SendMessagePayload, TurnEnd, ReadingPageMeta, TranscriptEntry
} from '../../../shared/types'
import type { UiLanguage } from '../../../shared/ui-language'
import type { TurnWebReads } from '../web-tools'
import type { TurnSeenUrls } from '../seen-urls'

export type Emitter = (e: SandbotEvent) => void

/** La lingua attiva dell'interfaccia per i testi del loop (ui.activeLanguage, ripiego 'en'). */
export function loopUiLanguage(): UiLanguage {
  const v = getSetting<unknown>('ui.activeLanguage', null)
  return v === 'it' || v === 'en' ? v : 'en'
}

/**
 * Fase 17c (C2): entry di sistema col testo del catalogo UI — content scritto
 * con formatUi(…, uiLanguage()) (anteprima della sidebar, ricerca, client
 * vecchi) e meta.ui per chi la mostra ritradotta nella lingua corrente.
 */
export function uiSystemEntry(agentId: string, kind: 'notice' | 'event', text: UiText, extra: Record<string, unknown> = {}): AppendEntry {
  return { agentId, kind, role: 'system', content: formatUi(text, loopUiLanguage()), meta: { ui: text, ...extra } }
}

/**
 * OAC2 (fase guida, PURA): serve la riga «Per risponderti mi serve un
 * modello» per QUESTA attesa? La si cerca solo DOPO l'ultima risposta del
 * bot del transcript — l'ultima entry send-message/message con role
 * 'assistant', oppure l'ultimo evento di fine turno (meta.turnEnd), che è
 * ciò che chiude un'attesa anche senza testo (per esempio un turno
 * interrotto). Così: più messaggi nella STESSA attesa → una riga sola; una
 * NUOVA attesa dopo una risposta → una riga nuova col suo bottone.
 */
export function needModelNoticeDue(entries: readonly TranscriptEntry[]): boolean {
  let lastAnswer = -1
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i]!
    const isAnswer =
      ((e.kind === 'send-message' || e.kind === 'message') && e.role === 'assistant') ||
      e.meta?.turnEnd !== undefined
    if (isAnswer) { lastAnswer = i; break }
  }
  return !entries
    .slice(lastAnswer + 1)
    .some((e) => e.kind === 'notice' && (e.meta as { ui?: { id?: string } } | null)?.ui?.id === 'notice.needModel')
}

/**
 * V2 (prova vera): lo stato dell'entry di UNA card decisa. Il meta si RILEGGE
 * al momento dell'aggiornamento e si cambia SOLO status: l'RPC
 * approvals:resolve scrive resolutionMode nel meta PRIMA di sbloccare il
 * loop, e la vecchia copia locale (`{ ...entry.meta, status }`) lo cancellava
 * — «Sempre» risultava «Consentito una volta». Vale per OGNI punto del loop
 * che chiude una card (approval e send-message con approvalId).
 */
export function setApprovalStatus(agentId: string, entryId: number, status: string, emit: (e: SandbotEvent) => void): void {
  const freshMeta = getEntries(agentId).find((x) => x.id === entryId)?.meta ?? {}
  updateEntryMeta(entryId, { ...freshMeta, status })
  // A1: l'indice del centro segue lo stato della card. A2 (fase
  // approvazioni-chiare): le decisioni (allow/deny) e le scadenze finiscono
  // anche nel REGISTRO — mode e via le ha scritte l'RPC approvals:resolve nel
  // meta (resolutionMode, resolvedVia) PRIMA di sbloccare il loop
  if (typeof freshMeta.approvalId === 'string') {
    const decision = status === 'allowed' ? 'allow' : status === 'denied' ? 'deny' : status === 'expired' ? 'expired' : null
    if (decision) {
      setApprovalRowDecision(
        freshMeta.approvalId,
        status,
        decision,
        decision === 'expired' ? null : typeof freshMeta.resolutionMode === 'string' ? freshMeta.resolutionMode : 'once',
        decision === 'expired' ? 'expired' : typeof freshMeta.resolvedVia === 'string' ? freshMeta.resolvedVia : 'chat'
      )
    } else {
      setApprovalRowStatus(freshMeta.approvalId, status)
    }
  }
  const updated = getEntries(agentId).find((x) => x.id === entryId)
  if (updated) emit({ type: 'entries', agentId, entries: [updated] })
}

/** La decisione dell'utente come stato dell'entry della card (V2: unico punto). */
export function approvalStatusOfDecision(decision: 'allow' | 'deny' | 'timeout' | 'superseded' | 'cancelled'): string {
  return decision === 'timeout' ? 'expired' : decision === 'allow' ? 'allowed' : decision === 'deny' ? 'denied' : decision === 'cancelled' ? 'cancelled' : 'superseded'
}

export interface Running {
  lookAround?: boolean
  /** The introduction can only ask and set the profile: a request must not join it. */
  introducing?: boolean
  controller: AbortController
  // 'cancelled' = interrupt dell'utente (fase 4 0c): chiude l'approval in attesa
  approvals: Map<string, (decision: 'allow' | 'deny' | 'superseded' | 'cancelled') => void>
  /** true quando un nuovo messaggio utente ha sostituito il turno (solo supersedeIfPaused lo imposta). */
  superseded?: boolean
  /** A person pressed Stop: the model reads it in its history (history.ts). */
  stoppedByUser?: boolean
  /** fase 8 (punto 2): chiavi concesse "per questo turno" (in memoria, mai nel DB). */
  turnAllows: Set<string>
  /** fase cartelle-mac (CM5): le cartelle concesse «Solo questa volta» (per il turno, in memoria, mai nel DB). */
  turnFolders: Set<string>
  /** fase cartelle-mac (CM5): le cartelle di cui l'utente ha detto di no (o non ha risposto) in questo turno: niente seconda card. */
  /** fase cartelle-mac (CM5): il MODO con cui ogni card in attesa è stata risolta (link/turn/…): la card di permesso lo legge appena si riapre il loop. */
  approvalModes: Map<string, string>
  folderAsks: Map<string, 'no' | 'unanswered'>
  /**
   * Fase use-app (U4): errori di Accessibilità già visti in QUESTO turno. A
   * due, le altre azioni di tastiera e mouse non partono nemmeno: senza il
   * permesso nessuna funzionerebbe, il modello deve fermarsi e chiedere.
   */
  accessibilityFailures: number
  /**
   * F8: epoca dei grant di turno. La lettura web che contamina il turno
   * revoca i grant concessi PRIMA (clear + incremento): anche un grant ancora
   * in fase di registrazione (analisi shell async) vede l'epoca cambiata e
   * non si registra. I grant concessi DOPO la contaminazione non sono toccati.
   */
  turnGrantEpoch: number
  /** fase 8 (punto 2): grant di turno in arrivo (l'analisi shell è async: il prossimo ask la aspetta). */
  pendingTurnGrant?: Promise<void>
  /** fase 8 (§3bis L7): il turno gira nel sotto-transcript di questo task. */
  taskId?: number
  /**
   * Fase Composio OAuth (C4): i toolkit Composio usati o approvati nel turno
   * (la fiducia per app di Rakazo run-trust.ts) e le chiamate negate
   * (repeatsDeniedAction: un blocco che contiene uno slug già negato si
   * rifiuta da solo).
   */
  composioTrustedApps: Set<string>
  composioDenied: Array<{ toolName: string; args: unknown }>
  /**
   * Fase chat-limiti (CL3): gli url di IMMAGINE visti nei risultati di
   * web_fetch di QUESTO turno (url → pagina finale dove sono apparsi).
   * show_images può mostrare solo questi: un url inventato dal modello o
   * preso da un altro turno è rifiutato. Vive solo nel turno.
   */
  turnImages: Map<string, string>
  /**
   * Fase chat-limiti (CL4): le letture web di QUESTO turno per url finale e
   * offset — la lettura identica si risponde da qui, senza rete. Vive solo
   * nel turno.
   */
  webReads: TurnWebReads
  /**
   * T5 (fase web-strategia): gli URL e gli host VISTI in questo turno
   * (messaggi, result di ricerca e di lettura, memoria/skill/Libreria che
   * entrano come result, brief del figlio): un URL profondo mai visto non si
   * apre. Vive solo nel turno.
   */
  seenUrls: TurnSeenUrls
  /**
   * AH4 (fase aiutanti): le chiamate RIFIUTATE o SCADUTE in questo turno, per
   * chiave (tool + argomenti). La STESSA chiamata non riapre una card: si
   * risponde subito al modello in parole (niente card a raffica identiche).
   */
  refusedCalls: Map<string, 'denied' | 'expired'>
  /** This turn was already told to look for a Mac command that needs no approval. */
  macHint?: true
  /** This turn was already told to type in a search box and press its button. */
  searchHint?: true
}

/** I turni in corso, per agente (§5.7: un turno per agente). */
export const running = new Map<string, Running>()

/**
 * M5 (fase 0.3.1001): i messaggi «in consegna» al turno in corso. Un messaggio
 * DIRETTO dell'utente (niente initiator, niente respondedTo) che arriva mentre
 * un turno è attivo — e non è fermo su un'approvazione — si consegna al confine
 * di passo: entra nella storia come entry utente visibile e la chiamata al
 * modello successiva lo vede. Nessuno stream viene troncato e nessuno
 * strumento interrotto a metà. Il job della coda corrispondente (se c'è) si
 * consuma QUI: se il turno finisce prima di arrivare al confine, il job resta
 * e il messaggio parte in un turno nuovo (gara) — nessun messaggio perso né
 * letto due volte.
 */
export interface MidTurnDelivery {
  /** il job della coda da consumare quando il turno prende la consegna (null = nessuno) */
  jobId: number | null
  text: string
  images?: string[]
  /** fase pagine (G2/G6): la pagina che l'utente sta leggendo (meta dell'entry) */
  readingPage?: ReadingPageMeta
  /** written by a bot whose turn had read outside content, or was not opened by its person: the turn that takes it is no freer */
  contaminated?: boolean
  untrusted?: boolean
}
export const midTurnDeliveries = new Map<string, MidTurnDelivery[]>()

/**
 * M5: registra un messaggio per la consegna al turno in corso. Torna false se
 * non c'è un turno che può prenderlo (libero, fermo su un'approval, in
 * corse di chiusura): il chiamante lo lascia in coda come oggi.
 */
export function deliverToRunningTurn(agentId: string, delivery: MidTurnDelivery, store?: DatabaseSync): boolean {
  const run = running.get(agentId)
  if (!run || run.lookAround || run.introducing || run.controller.signal.aborted) return false
  // fermo su un'approval → NON si consegna: vale la supersede di sempre
  // (il messaggio sostituisce il turno, enqueue.ts lo gestisce)
  if (run.approvals.size > 0) return false
  afterDeliveryCommit(store, () => {
    if (running.get(agentId) !== run || run.controller.signal.aborted) return
    const list = midTurnDeliveries.get(agentId) ?? []
    list.push(delivery)
    midTurnDeliveries.set(agentId, list)
  })
  return true
}

/**
 * Fase 18b (H2.3): le notice di raffreddamento già emesse, per bot e periodo
 * di raffreddamento (chiave bot|provider|modello → fine della pausa): una
 * sola notice per pausa, non una a ogni turno. In memoria, come la pausa.
 */
export const cooledNotices = new Map<string, number>()

/**
 * Fase 16c correzioni (R3.6): per quale provider era già stata mostrata la
 * notice ownModelUnavailable di un bot (agentId → providerId mancante). Serve
 * a mostrarla UNA volta per situazione, non a ogni turno.
 */
export const lastOwnModelMissing = new Map<string, string>()

/**
 * Fase velocità (S4), pura: la chiave di sessione di pi-ai, STABILE per tutte
 * le chiamate della stessa conversazione (affinità e cache del prefisso dei
 * provider): `<conversazione>:<bot>`, `group:<gruppo>:<membro>` nei turni di
 * gruppo e `<padre>:<figlio>` nei figli (che hanno transcript proprio).
 * Non va mai in log o traccia oltre all'hash corto di 8 caratteri (S1).
 */
export function sessionKeyOf(facts: {
  agentId: string
  groupTurn?: { groupId: number } | unknown
  subagent?: { id: string; parentId: string } | unknown
}): string {
  if (facts.groupTurn !== undefined) {
    const groupId = (facts.groupTurn as { groupId?: unknown } | null)?.groupId
    return `group:${typeof groupId === 'number' ? groupId : '?'}:${facts.agentId}`
  }
  if (facts.subagent !== undefined) {
    const sub = facts.subagent as { id?: unknown; parentId?: unknown }
    return `${typeof sub.parentId === 'string' ? sub.parentId : '?'}:${facts.agentId}`
  }
  return `${facts.agentId}:${facts.agentId}`
}

/** Il contatore dei turni della traccia (fase velocità S1). */
export let nextTraceTurnId = 0
/** Il prossimo id di turno della traccia (lo consuma l'apertura del turno). */
export function takeTraceTurnId(): string {
  return `t-${++nextTraceTurnId}`
}

/** HH:MM locale della fine del raffreddamento (valore della notice modelRouteCooled). */
export function hhmmOf(ms: number): string {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function setStatus(agentId: string, status: import('../../../shared/types').AgentStatus, emit: Emitter): void {
  updateAgent(agentId, { status })
  emit({ type: 'status', agentId, status })
  // AH3 (fase aiutanti): lo stato di un FIGLIO muove anche la card «Aiutante»
  // del padre — il daemon emette subagents col parentId (scelta dichiarata:
  // è il daemon la fonte, il renderer non deve indovinare chi è figlio di chi)
  const parent = getAgent(agentId)?.parentId
  if (parent) emit({ type: 'subagents', parentId: parent })
}

export function emitLastEntry(agentId: string, emit: Emitter): void {
  emit({ type: 'entries', agentId, entries: getEntries(agentId).slice(-1) })
}

/** Etichette umane degli esiti di turno (la UI mostra gli event solo col toggle ragionamento). Fase 17c: id del catalogo UI. */
const TURN_END_LABELS: Record<TurnEnd, UiMessage> = {
  FINISHED: UI.turnEndFinished,
  STOPPED: UI.turnEndStopped,
  SUPERSEDED: UI.turnEndSuperseded,
  AWAITING_USER: UI.turnEndAwaitingUser
}

/**
 * Chiude il turno con un evento meta.turnEnd (§3bis L2: esito del turno nel
 * transcript). Correzione C5: gli STOPPED portano anche il motivo in
 * meta.stopReason ∈ loop | interrupt | model-error | rate-limit (il runner
 * dei turni di gruppo lo usa per l'esito nel registro).
 */
export function endTurn(
  agentId: string,
  outcome: TurnEnd,
  emit: Emitter,
  taskId?: number,
  stopReason?: 'loop' | 'interrupt' | 'model-error' | 'rate-limit'
): void {
  appendEntry({
    ...uiSystemEntry(agentId, 'event', ui(TURN_END_LABELS[outcome])),
    meta: {
      ui: ui(TURN_END_LABELS[outcome]),
      turnEnd: outcome,
      ...(taskId !== undefined ? { taskId } : {}),
      ...(outcome === 'STOPPED' && stopReason ? { stopReason } : {}),
      ...(outcome === 'STOPPED' && running.get(agentId)?.stoppedByUser ? { stoppedByUser: true } : {})
    }
  })
  emitLastEntry(agentId, emit)
}

/**
 * Fase 3: appende una entry 'send-message' (l'UNICO contenuto visibile in chat)
 * con meta.call = la tool-call che l'ha prodotta, così la storia ricostruita
 * dal transcript mostra al modello la chiamata originale.
 * Fase 6: ritorna l'entry (serve all'outbox per trattenere i messaggi non
 * urgenti dei turni automatici, meta.held).
 */
/** The name a person gave the connection: its tools may carry another prefix (composio-2). */
function draftApp(tool: string): { mcpApp?: string } {
  const name = serverOfToolName(readDraftServers(), tool)?.name
  return name ? { mcpApp: name } : {}
}

export function appendSend(
  agentId: string,
  call: { id: string; name: string; arguments: string },
  message: SendMessagePayload,
  emit: Emitter,
  extra: Record<string, unknown> = {},
  taskId?: number
): TranscriptEntry {
  // fase 17c (C2): i titoli fissi delle card diventano id del catalogo UI —
  // meta.ui sulla entry, content nella lingua dell'interfaccia
  const cardUi: UiText | null =
    message.type === 'mcp-server' ? ui(UI.cardMcpServer, { name: message.name })
    : message.type === 'mcp-window' ? ui(UI.cardOpenMcpWindow, { service: message.service ?? '' })
    : message.type === 'plugin' ? ui(UI.cardPlugin, { name: message.name })
    : message.type === 'enable-plugin' ? ui(UI.cardEnablePlugin, { name: message.name })
    : message.type === 'fill' ? ui(UI.cardFill, { label: message.label, origin: message.origin })
    : message.type === 'secure-input' ? ui(UI.cardSecureInput, { reason: message.reason })
    : message.type === 'contact' ? ui(UI.cardContact, { name: message.name })
    // fase 19a (V5): la card della presa di controllo chiesta dal bot
    : message.type === 'takeover-request' ? ui(UI.cardTakeover, { reason: message.reason.slice(0, 120) })
    : null
  const content = message.type === 'text' ? message.text
    : message.type === 'widget' ? message.prompt
    : message.type === 'connector' ? (message.reason || message.name)
    : message.type === 'task' ? message.title
    : message.type === 'subagent' ? message.title
    : message.type === 'images' ? (message.caption || '🖼')
    : message.type === 'rule' ? message.text
    : message.type === 'document' ? message.title
    : message.type === 'chart' ? message.title
    : message.type === 'takeover-request' ? message.reason
    : cardUi ? formatUi(cardUi, loopUiLanguage())
    : 'subject' in message ? (message.subject || message.to || '') : ''
  const entry = appendEntry({
    agentId, kind: 'send-message', role: 'assistant', content,
    meta: {
      call: { id: call.id, name: call.name, arguments: call.arguments }, message,
      ...(cardUi ? { ui: cardUi } : {}),
      ...extra, ...(taskId !== undefined ? { taskId } : {}),
      ...(message.type === 'draft' && message.via?.tool.startsWith('mcp__')
        ? { ...draftApp(message.via.tool), ...bindDraft(readDraftServers(), message.via.tool, agentId) } : {})
    }
  })
  // A1 (fase centro-autorizzazioni): anche la BOZZA d'invio in attesa entra
  // nell'indice del centro (id sintetico draft:<entry>: si risolve con i
  // bottoni della bozza, non con approvals:resolve; la chiusura la vede
  // l'auto-guarigione dell'indice sullo status dell'entry)
  if (message.type === 'draft' && extra.status === 'pending') {
    recordPendingApproval({ id: `draft:${entry.id}`, agentId, tool: 'draft_external', input: {}, entryId: entry.id, createdAt: entry.createdAt })
  }
  emit({ type: 'entries', agentId, entries: [entry] })
  return entry
}

/** Fase 6 (§3bis L9): l'agente aspetta l'utente (ask_user/approval/bozza) → evento di notifica.
 *  A4 (fase centro-autorizzazioni): le CARD pendenti portano l'approvalId —
 *  la notifica raggruppata del centro le riconosce da lì. */
export function emitNeedsInput(agentId: string, entry: TranscriptEntry, preview: string, emit: Emitter): void {
  // (nome volutamente unico: la guardia notice-severity risolve le const per
  // NOME su tutto il file — niente nomi comuni come «entry» o «approvalId»)
  const bornApprovalId = (entry.meta as Record<string, unknown> | null)?.approvalId
  emit({ type: 'agent-notify', agentId, kind: 'needs-input', preview, at: entry.createdAt, ...(typeof bornApprovalId === 'string' ? { approvalId: bornApprovalId } : {}) })
}
