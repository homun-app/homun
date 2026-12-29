import { toolSignal } from './turn/cancellation'
import { dedicatedApproval } from '../../shared/approval-scope'
// Agent loop: messaggio → LLM streaming → tool-call → permessi → esecuzione → risultato.
// Rispecchia la semantica dei turni dell'originale, con pause-for-approval.
//
// §5.3: la cronologia per il modello si costruisce con buildMessages (history.ts,
// puro): [system, ...history] in ordine cronologico, taglio solo a confine di
// turno, nessuna coppia tool orfana, immagini sull'ultimo messaggio utente.
//
// §5.7: un turno per agente. La mappa `running` non viene MAI sovrascritta:
// running.set avviene solo quando non c'è già un run in corso per quell'agente.
// Fase 2: la coda per agente non vive più in memoria qui — è la tabella jobs
// del daemon (worker con lease) ad accodare i messaggi utente e a scartare le
// routine; se runTurn viene chiamato su un agente occupato (invariante violata)
// il turno viene scartato con una notice, mai sovrascritto.
//
// Fase 3 (§3bis L2) → fase risposta (R1): la risposta all'utente è il TESTO
// FINALE del modello, non più una chiamata di strumento. Una chiamata che
// finisce senza tool consegna il suo testo come entry 'send-message'
// (meta.final); il testo delle chiamate CON tool resta ragionamento (entry
// 'thinking', nascosto in chat) e nei turni in chat privata ne diventa la
// riga di lavoro (R3). message_user (fuori dai gruppi) porta solo i progressi
// dei lavori lunghi; nei turni automatici NO_RESPONSE è il silenzio esplicito
// (R4); un turno privato che finisce senza niente visto ha UN recupero senza
// strumenti (R5). Nei turni di GRUPPO (R7) e nei figli (R8) nulla cambia:
// send_to_user resta send_to_user, il testo libero resta ragionamento.
// Ogni turno si chiude con un evento meta.turnEnd ∈
// FINISHED | STOPPED | SUPERSEDED | AWAITING_USER.
import { closeTurn } from './turn/close'
import { runSteps } from './turn/steps'
import { secondaryPrompts } from './prompts'
import { prepareTurn } from './turn/prepare'
import { interrupt, turnGrantKey } from './turn/turn-helpers'
export { ASK_USER_RESULT, CONTINUE_NUDGE, FIRST_SILENCE_NUDGE, CHANGE_FAILED_NUDGE, ANNOUNCED_NUDGE, UNREAD_DOCUMENT_NUDGE, SOURCE_NUDGE, EMPTY_REPLY_NUDGE, MAX_STEPS, RECOVERY_NO_TOOLS_RESULT, RECOVERY_NUDGE, REQUEST_TAKEOVER_RESULT, STEPS_WARNING_LEFT, WAKE_PARENT_RESULT, emptyReplyWhy, isFolderAskMeta, refusedCallKey, stepsLeftWarning, stepsLeftWarningChild, turnRetryPayload, STEPS_LIMIT_NUDGE, toolStuckNudge, SPAWN_SIBLINGS_RULE, interrupt, setCheckSubagentWaitForTests } from './turn/turn-helpers'
import type { DatabaseSync } from 'node:sqlite'
import { afterDeliveryCommit } from '../store/delivery'
import { getAgent, getEntries, appendEntry, updateEntryMeta, addGrant } from '../store/db'
import { answerInTime } from './approval-wait'
// PL3 (fase plugin): l'uso di una skill (/nome) finisce nell'indice tool_use
// A1 (fase centro-autorizzazioni): l'indice delle richieste pendenti del centro
// A2 (fase approvazioni-chiare): + il registro delle decisioni
// R2 (fase app — ritocchi): l'esito degli invii automatici si ripulisce come gli errori Composio
// fase Composio OAuth (C2/C4/C5/C7): il blocco, la fiducia per app, le bozze estratte
// fase use-app (U1/U4): i rifiuti del loop per Homun stesso e per il tetto
// degli errori di Accessibilità
import * as permissions from './permissions'
// fase 16c (C1/C3.3): i provider si leggono dal modulo providers (vista del
// daemon, chiavi in memoria) — MAI dallo store grezzo, che non ha la chiave
// fase 16c (C3.3): il modello risolto («Come gli altri»)
import { findDismissibleWidgets } from './widgets'
// X1 (fase sicurezza-beta16): le pure dei bot rimossi (store mockato nei test)
// fase memoria-engramma (M3): la sezione Memoria del prompt dal motore Engramma
// fase memoria-engramma (M5): la storia delle conversazioni (coda del demone)
// U4 (fase pulizia · ritocchi, sostituisce P10): l'ora di invio sui messaggi
// utente — buildMessages la mette su quelli delle entry, qui quella dei
// messaggi che il loop costruisce durante il turno
// SV7 (fase schermo-vivo): la serie con i RISULTATI (le soglie stanno lì)
// fase chat-limiti (CL3): le foto di una pagina in chat (show_images)
// T5 (fase web-strategia): la provenienza degli URL nel turno — cercare
// prima, aprire dopo (regola del codice, non solo del prompt)
// SV8 (fase schermo-vivo): i path del computer del bot, risolti come gli
// strumenti dei file e letti DAL BOX (mai file del Mac)
// fase chat-limiti (CL4): le letture identiche del turno si rispondono dalla cache
// fase 9 (punto 0): regole dei send_to_user dentro il turno (dedup, tetto
// avanzamenti, result col testo consegnato)
// fase risposta (R2): clamp e result dei progressi message_user
// fase eval-deboli (D1): i primitivi scritti come stringhe si convertono al
// tipo dello schema del tool, prima di permessi, gate e card
// fase risposta (R4): il silenzio esplicito dei turni automatici (da Rakazo)
// fase 9 (punto 1) → fase 18b (H2): la riserva è una CATENA di anelli
// provider+modello (modello dei router LLM maturi); il raffreddamento (H2.3)
// tiene in pausa chi ha appena fallito, in memoria nel processo del daemon
// fase 18b (H4): la visione conosciuta del modello del turno (use-app, immagini)
// fase 18b (K3): la lettura delle capability Ollama prima di calcolare la visione
// fase 18b (K7): i dati noti di un anello per la regola pura routeIncompatibility
import type { ThinkingSetting } from '../../shared/types'
// fase 10: gruppi (store) e regole del turno di gruppo (puro); correzioni C1-C3;
// correzione E2 (terzo giro): il recupero dei turni di gruppo finiti con la
// consegna scritta come testo libero
import { applyMissionGrant } from '../store/groups'
// fase 13 (punto 3): add_mcp_server/install_plugin SOLO nei turni dell'utente;
// (punto 5): tool MCP deferiti oltre connectors.maxInlineTools
// fase velocità (S3): elenco core fisso + integrati differiti dietro find_tools/use_tool;
// fase token (T0/T1/T2): l'elenco lo costruisce l'unica fonte pura assembleTurnTools
// (nucleo + gruppi attivabili); use_tool resta solo per le storie vecchie
// Q1 (fase squadra): l'autonomia della squadra (pura)
// Q2 (fase squadra): la coda delle approvazioni e il grant di missione
// RW (fase revisore sulla richiesta): il nome che non esiste, con i vicini
// B3 (fase box-motore-auto): l'errore del MOTORE del box in parole (codice, testo per il modello, frase del catalogo)
// fase locale (L1): il recupero delle chiamate scritte come TESTO grezzo (i
// blocchi <tool_call> che llama-server non riconosce) e la pulizia dei blocchi
// dal testo consegnato, per OGNI provider
// fase locale (L3.1): il provider di turno del modello integrato (baseUrl e
// chiave da ensureRunning, mai salvati) — torno com'è per gli altri kind
// fase token (T8): i controlli fissi di sicurezza (puri): <evento> esterno
// contamina il turno; gli argomenti verso l'esterno con carta/chiave/segreto
// di chat vengono rifiutati PRIMA di permessi e card, senza il valore
import type { SendMessagePayload, ReadingPageMeta, TranscriptEntry } from '../../shared/types'
// fase 12: sottoagenti — policy pura del figlio, store del registro, formatters
// fase 17b (A3): la lingua dell'utente, globale e persistente — la sezione
// Language va in FONDO al system prompt di OGNI variante
// fase 17c (C2): i testi U del loop — id stabili nel catalogo UI; le entry
// salvate portano meta.ui (id+valori) e il content nella lingua dell'interfaccia.
// Il formattatore viene dalle foglie shared e la lingua si legge dallo store
// qui (getSetting è già importato): così il loop NON dipende da ui-language
// e il grafo dei mock dei test resta quello di prima.
import { ui } from '../../shared/ui-text'
import { UI } from '../../shared/ui-messages'
import {
  running,
  midTurnDeliveries,
  takeTraceTurnId,
  sessionKeyOf,
  uiSystemEntry,
  emitLastEntry,
  type Emitter,
  type MidTurnDelivery
} from './turn/shared'
import { openTurnContext } from './turn/context'
import { createTurnHelpers } from './turn/helpers'
import { finalizeTurn } from './turn/finalize'
export { needModelNoticeDue, setApprovalStatus, approvalStatusOfDecision, emitLastEntry, sessionKeyOf } from './turn/shared'

// §5.3: buildMessages vive in history.ts (modulo puro, testabile senza Electron)
export { buildMessages } from './history'

/** B2: perché la risposta è vuota, quando lo si sa (il codice della notice; '' = non si sa). */
export type EmptyReplyWhy = '' | 'reasoning' | 'noOutput'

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

export function awaitingApproval(agentId: string, id: string): boolean {
  const run = running.get(agentId)
  return !!run && !run.controller.signal.aborted && run.approvals.has(id) && answerInTime(id)
}

export function isRunning(agentId: string): boolean {
  return running.has(agentId)
}

/**
 * Fase 3 (§3bis L10): l'utente ha scritto altro senza rispondere → i widget
 * pendenti con dismissOnMoveOn vengono marcati widgetDismissed.
 */
export function dismissPendingWidgets(agentId: string, emit: Emitter): void {
  for (const w of findDismissibleWidgets(getEntries(agentId))) {
    updateEntryMeta(w.id, { ...w.meta, widgetDismissed: true })
    const updated = getEntries(agentId).find((e) => e.id === w.id)
    if (updated) emit({ type: 'entries', agentId, entries: [updated] })
  }
}

export interface RunTurnOptions {
  /** Provider and model bound to an explicitly requested plan. */
  proposalRoute?: string
  missionAssignment?: import('../../daemon/mission-delegate').MissionAssignment
  /** A team turn that reads only what the user wrote: they can correct the bot's work there too. */
  onlyUserWords?: boolean
  /** 'user' (default): accodato se l'agente è occupato; 'routine': scartato con notice. */
  source?: 'user' | 'routine'
  /** Titolo routine per la notice di scarto. */
  title?: string
  /**
   * Ripresa dopo crash/retry (R1): id dell'entry del messaggio che ha aperto
   * il turno (payload.entryId del job). Il messaggio NON viene riscritto e il
   * turno interrotto viene riparato dal transcript prima di chiamare il modello.
   */
  resume?: {
    entryId: number
    /** OA5 (fase onboarding-a): ripresa di un job trattenuto per il modello — niente notice di ripresa */
    quiet?: boolean
    /** The request waited for a model: what precedes this entry belongs to other turns. */
    heldUntil?: number
    /** It had already worked when it had to wait: other turns are mixed with its own, so it counts as having read outside content. */
    workedBeforeWait?: boolean
  }
  /** Primo tentativo: chiamato con l'id dell'entry utente appena aggiunta, PRIMA del modello. */
  onTurnEntry?: (entryId: number) => void
  /** A handled routine can exit before it has a transcript outcome. */
  onRoutineSkipped?: (reason: 'no-model' | 'busy' | 'removed') => void
  /** Fase 3: la risposta a un widget ask_user (meta.respondedTo sul messaggio utente). */
  respondedTo?: number
  /** Fase 5: chi ha avviato il turno (es. 'CONNECTOR_CONNECTED' dopo la connessione di un connettore offerto). */
  initiator?: string
  /**
   * Fase 7 (§3bis L8): il turno è stato aperto da un messaggio di un altro
   * bot (initiator AGENT) — serve al limite anti-ciclo dei send_to_agent.
   */
  agentMessage?: {
    fromAgentId: string
    fromAgentName: string
    hop: number
    /**
     * Q3 (fase squadra): il filo aperto dal send_to_agent — a fine turno il
     * testo finale torna da solo al mittente come risposta collegata.
     */
    threadId?: string
    /** Q3: questo turno È una risposta collegata automatica (mai un'altra) */
    autoReply?: boolean
    /**
     * D3 (fase deleghe): il TIPO del messaggio che apre il turno —
     * 'request' (una delega, una domanda) o 'result' (la risposta collegata
     * a una delega). Un turno nato da un RISULTATO non risponde da solo al
     * mittente: niente eco.
     */
    messageType?: 'request' | 'result'
    /**
     * D1 (fase deleghe): il messaggio è una delega nata in un turno
     * dell'UTENTE (o la sua risposta collegata): non consuma il limite
     * orario della coppia, che vale per le catene tra bot.
     */
    userRequested?: boolean
  }
  /**
   * Fase 7 (correzione A3): il turno è una catena tra bot partita da un turno
   * automatico (routine/trigger, o a sua volta una catena automatica): i suoi
   * send_to_user seguono le regole dell'outbox come i turni di routine, e le
   * catene che genera restano automatiche. Una catena partita da un messaggio
   * dell'utente NON lo è e resta immediata.
   */
  automatic?: boolean
  /** Fase 7: meta extra del messaggio che apre il turno (es. templateName per TEMPLATE_IMPORT). */
  extraMeta?: Record<string, unknown>
  /**
   * Fase pagine (G2/G6): la pagina della libreria che l'utente sta leggendo
   * mentre scrive — finisce nel meta dell'entry (la storia del modello la
   * traduce nella riga di contesto, in chat non si vede).
   */
  readingPage?: ReadingPageMeta
  /**
   * Fase 8 (punto 1): il turno di routine è stato aperto da un evento esterno
   * (blocco <evento> di un trigger): il testo che ha generato le azioni non è
   * dell'utente — l'auto-review non può togliergli l'ultimo controllo.
   */
  externalEvent?: boolean
  /**
   * Fase 8 (correzione B1): origine salvata sulla riga del task alla creazione
   * e ripropagata dal runner a OGNI turno del task (continuazioni incluse) e
   * al TASK_DONE — un task nato da un turno non fidato non torna approvabile
   * in automatico solo perché il suo job gira con source 'user'.
   */
  untrusted?: boolean
  /** Fase 8 (§3bis L7): il turno gira nel sotto-transcript di questo task. */
  taskId?: number
  /**
   * Fase 12 (punti 3-4): il turno è del FIGLIO (un sottoagente). Contesto suo
   * (brief + proprie entry), tool della whitelist, chiusura con wake_parent e
   * la chiusura robusta se non consegna. spawn_subagent qui non esiste.
   */
  subagent?: { id: string; parentId: string }
  /**
   * Fase 12 (punto 5): il turno parte GIÀ contaminato (il risveglio di un
   * lotto con almeno un figlio contaminato): lift F8 sui tool con effetti e
   * revoca dei grant di turno, come dopo una lettura web.
   */
  contaminated?: boolean
  /**
   * Fase 18b (H7): la rotta di un modello PROPRIo della routine (provider +
   * modello, ragionamento facoltativo). Con `route` il primario della catena
   * H2 è QUESTO; se il provider non esiste più o è disabilitato si usa il
   * modello del bot con la notice routineModelUnavailable. Vale SOLO per il
   * turno della routine: le continuazioni di task usano il modello del bot.
   */
  route?: { providerId: string; model: string; thinking?: ThinkingSetting }
  /**
   * Fase 10 (§3): il turno è un TURNO DI GRUPPO per questo membro. Le entry
   * portano meta.groupId (visibili nella storia del membro, nascoste nella
   * chat diretta tranne i messaggi all'utente e le card), niente recupero di
   * fine turno (il silenzio è un esito valido) e post_to_group conosce gruppo
   * e profondità della catena letta.
   */
  groupTurn?: {
    groupId: number
    /** profondità massima dei messaggi letti nell'apertura (il post avrà +1) */
    readMaxDepth: number
    /** root della catena letta nell'apertura (i post ereditano la root) */
    rootId: number | null
    /**
     * Correzione C2: è il turno di CHIUSURA del coordinatore — post_to_group
     * è rifiutato, la send all'utente non ha il tetto di catena (C3) e
     * l'apertura porta il flag chiusura="true".
     */
    closing?: boolean
    /**
     * Fase 11 (residuo 0b): il membro era @menzionato nella finestra letta
     * (@tutti compreso) oppure è il turno di chiusura. Con risposta vuota e
     * called vero il loop fa UNA chiamata di recupero col sollecito dedicato.
     */
    called?: boolean
    /** its message was already out when the turn was cut off */
    posted?: boolean
  }
  /**
   * Q1 (fase squadra): il turno appartiene a questa SQUADRA (messaggio nella
   * chat di squadra, post_to_group, send_to_agent tra membri, o un
   * sottoagente di uno di questi turni). Vale l'autonomia del gruppo; senza
   * squadId le impostazioni globali restano quelle di oggi.
   */
  squadId?: number
}

/** Il contesto del turno del padre che i tool dei sottoagenti devono sapere (fase 12). */
export interface SubagentToolDeps {
  emit: Emitter
  /** il turno è di gruppo: spawn rifiutato (lì si coordina col gruppo) */
  inGroupTurn: boolean
  /** il turno è di un FIGLIO: niente annidamento (rete di sicurezza) */
  inSubagent: boolean
  /** se il turno gira in un task, i risultati del figlio tornano al task */
  parentTaskId?: number
  untrustedTurn: boolean
  automatic: boolean
  /** Q1 (fase squadra): la squadra del turno (il figlio eredita l'autonomia) */
  squadId?: number
  /** Q7 (fase squadra): la lingua della conversazione (il brief la porta) */
  language?: 'it' | 'en'
  /** le spawn già passate di qui in questo turno (compresa l'eventuale corrente) */
  spawnsInTurn: number
  /** il lotto del turno corrente (creato alla prima spawn) */
  parentEntryId?: number
  batchIdOf(): string
}

export interface SubagentToolResult {
  output: string
  /** card da aggiungere nella chat del padre (spawn riuscita) */
  card?: SendMessagePayload
  /** lo stato dei figli è cambiato: evento alla UI */
  changed?: boolean
  /** T1 (fase web-strategia): meta del tool-result (subagentNews per la serie del loop-guard) */
  meta?: Record<string, unknown>
}

export async function runTurn(agentId: string, userText: string, emit: Emitter, images?: string[], opts: RunTurnOptions = {}): Promise<void> {
  if (opts.missionAssignment) {
    const { runMissionDelegate } = await import('../../daemon/mission-delegate')
    return runMissionDelegate(agentId, opts.missionAssignment)
  }
  // Queued jobs can carry an older version of the check-in prompt.
  if (opts.initiator === 'LOOK_AROUND') {
    userText = secondaryPrompts.lookAround()
    images = undefined
  }
  const source = opts.source ?? 'user'
  // fase velocità (S1): il turno della traccia e l'indice della chiamata nel
  // turno (le chiamate di compaction/revisore restano fuori: turnId nullo);
  // fase velocità (S4): la chiave di sessione STABILE per conversazione
  const traceTurnId = takeTraceTurnId()
  const sessionId = sessionKeyOf({ agentId, groupTurn: opts.groupTurn, subagent: opts.subagent })

  // §5.7: un turno per agente — mai due run concurrently sulla stessa mappa.
  // In produzione il worker della coda jobs garantisce la serializzazione per
  // agente; qui la guardia resta come rete di sicurezza: il turno in eccesso
  // viene scartato con notice, non accodato né sovrascritto.
  if (running.has(agentId)) {
    if (source === 'routine') opts.onRoutineSkipped?.('busy')
    const notice = source === 'routine'
      ? ui(UI.routineSkipped, { title: opts.title ?? userText.slice(0, 40) })
      : ui(UI.agentBusyDiscard)
    appendEntry(uiSystemEntry(agentId, 'notice', notice))
    emitLastEntry(agentId, emit)
    return
  }

  const agentRow = getAgent(agentId)
  const opened = openTurnContext({ agentId, userText, emit, images, opts, source, agent: agentRow, traceTurnId, sessionId })
  if (opened.kind === 'handled') return
  const { base, st } = opened
  const helpers = createTurnHelpers(base, st)
  const ctx = { ...base, ...helpers }

  try {
    // le quattro fasi del turno: preparazione, passi, chiusura, e la
    // finalizzazione che gira comunque (era il finally di runTurn)
    const prepared = await prepareTurn(ctx, st)
    if (prepared === 'exit') return

    const outcome = await toolSignal.run(ctx.controller.signal, () => runSteps(ctx, st, prepared)).catch(error => {
      if (!ctx.controller.signal.aborted || error !== ctx.controller.signal.reason) throw error
      // An interrupted read leaves no work to resume in this turn.
      return undefined
    })
    if (outcome === 'exit') return

    await closeTurn(ctx, st, prepared)
  } finally {
    await finalizeTurn(ctx, st)
  }
}

/**
 * Fase 8 (§3bis L7): interrompe il turno di un SOLO task (bottone sulla card):
 * stessa logica di interrupt, ma solo se il turno in corso è quello del task.
 */
export function interruptTask(agentId: string, taskId: number): boolean {
  const run = running.get(agentId)
  if (!run || run.taskId !== taskId) return false
  interrupt(agentId, true)
  return true
}

/**
 * Fase 3: un nuovo messaggio utente mentre l'agente è in paused-for-approval
 * sostituisce il turno in corso (SUPERSEDED): le approval pendenti diventano
 * 'superseded', il turno termina e il nuovo messaggio parte subito invece di
 * restare in coda. True se il supersede è avvenuto.
 */
export function supersedeIfPaused(agentId: string, store?: DatabaseSync): boolean {
  const run = running.get(agentId)
  if (!run) return false
  const agent = getAgent(agentId)
  if (!agent || agent.status !== 'paused-for-approval') return false
  const ids = new Set<string>()
  for (const e of getEntries(agentId)) {
    if ((e.kind === 'approval' || e.kind === 'send-message') && e.meta?.status === 'pending' && run.approvals.has(String(e.meta.approvalId))) {
      const saved = updateEntryMeta(e.id, { ...e.meta, status: 'superseded' })
      if (saved === false) throw Error('Could not supersede approval')
      ids.add(String(e.meta.approvalId))
    }
  }
  afterDeliveryCommit(store, () => {
    if (running.get(agentId) !== run) return
    run.superseded = true
    for (const id of ids) run.approvals.get(id)?.('superseded')
    run.approvals.clear()
    run.controller.abort()
  })
  return true
}

/**
 * Fase 8 (punto 2): mode 'once' = consentito una volta; 'always' = standing
 * grant persistente; 'turn' = chiave in memoria fino alla fine del turno
 * (mai nel DB). Fase use-app (U3): 'minutes10' = standing grant CON SCADENZA
 * (10 minuti) — «Consenti per 10 minuti a <App>»: una card sola per la
 * sessione d'uso dell'app, senza permesso per sempre.
 * Legacy 'site' answers cannot create a new standing grant.
 * Per update_state e comandi never-auto 'turn' ricade su
 * 'once' (turnGrantKey → null): valgono gli stessi divieti di "Consenti sempre".
 * Fase comandi-mac (CM-B): con 'always' arriva l'AMBITO di «Consenti sempre»
 * ('bot' = il bot della card, il default; 'all' = tutti i bot): passa a
 * grantStanding, che salva con agent_id NULL. È la via di oggi della risposta
 * di una card (preload → approvals:resolve → qui), senza una seconda strada.
 */
export function resolveApproval(
  agentId: string,
  approvalId: string,
  decision: 'allow' | 'deny',
  mode: 'once' | 'always' | 'turn' | 'minutes10' | 'mission' | 'site' | 'server-reads' | 'link' = 'once',
  scope?: import('../../shared/types').GrantScope
): void {
  const run = running.get(agentId)
  const cb = run?.approvals.get(approvalId)
  if (!run || !cb) {
    console.log(`[sandbot] approval ${approvalId.slice(0, 8)} non in attesa (click stantio o già risolta)`)
    return
  }
  // Too late: the request expires, and no lasting consent is saved.
  if (decision === 'allow' && !answerInTime(approvalId)) return cb(decision)
  // fase 14: anche le card send-message (fill, modulo sicuro, contatto)
  // registrano approvalId
  const entry = getEntries(agentId).findLast(
    (e: import('../../shared/types').TranscriptEntry) =>
      (e.kind === 'approval' || e.kind === 'send-message') && e.meta?.approvalId === approvalId
  )
  if (mode === 'site' || (entry?.meta?.browserAsk as { kind?: string } | undefined)?.kind === 'refMissing') {
    decision = 'deny'
    mode = 'once'
  }
  // Old cards could request an ineffective tool-wide grant. Never infer
  // a broader consent, or retrospectively convert grants stored on disk.
  if ((entry?.meta?.fill as { loginId?: string } | undefined)?.loginId === 'new') mode = 'once'
  if (entry?.meta?.tool === 'read_api' || entry?.meta?.tool === 'screen_read' || entry?.meta?.tool === 'delete_agent') mode = 'once'
  if (entry?.meta?.tool === 'update_state') {
    const args = entry.meta.input as { action?: string; target?: string } | undefined
    if (args?.action === 'delegate' || args?.target === 'member_model' || args?.target === 'delivery_zone') mode = 'once'
  }
  if (dedicatedApproval(String(entry?.meta?.tool)) && ['always', 'turn', 'minutes10'].includes(mode)) {
    mode = 'once'
  }
  if (decision === 'allow' && (mode === 'always' || mode === 'minutes10')) {
    // fase 14 (7d-3): "Sempre per questo sito" della card fill crea la
    // concessione (loginId, origin) — MAI una concessione generica del tool
    const fill = entry?.meta?.fill as { loginId: string; origin: string } | undefined
    if (fill) {
      // fase 14 (7d-3): concessione (loginId, origin) — mai generica. For the bot that asked, unless the user chose all of them
      addGrant('fill_credential', `${fill.loginId}|${fill.origin}`, undefined, undefined, scope?.startsWith('all') ? null : agentId)
    } else if (entry) {
      // fase comandi-mac (CM-B): una card nata PRIMA della fase (il meta
      // macCommandAlwaysAsk di CM6) resta «solo una volta», qualunque cosa
      // arrivi dal renderer: per lei «sempre» non salva niente (la card si
      // chiude lo stesso, più sotto)
      if (entry.meta?.macCommandAlwaysAsk !== true) {
        // registra standing grant per il tool+target dell'approval in sospeso;
        // fase use-app (U3): 'minutes10' la salva con la scadenza a 10 minuti;
        // con 'always' l'ambito decide per CHI (grantStanding)
        void permissions.grantStanding(
          String(entry.meta?.tool),
          entry.meta?.input as Record<string, unknown>,
          mode === 'minutes10' ? { expiresAtMs: Date.now() + 10 * 60_000, agentId } : {
            agentId,
            // Only a request made by unattended work can ask for unattended consent.
            ...(mode === 'always' ? { scope: scope?.startsWith('all') ? 'all' : 'bot', ...(scope?.endsWith('-routines') && entry.meta?.unattended === true ? { routines: true } : {}) } : {})
          }
        )
      }
    }
  }
  // Q2 (fase squadra): «Consenti per questa missione» — un grant di 8 ore per
  // OGNI membro (solo sito-interattivo e squadra, mai insieme fisso:
  // applyMissionGrant decide e torna 0 altrimenti). La card resta «una volta».
  if (decision === 'allow' && mode === 'mission') {
    applyMissionGrant({ agentId, approvalId, now: Date.now() })
  }
  if (decision === 'allow' && mode === 'turn' && entry) {
    // la chiave è registrata appena l'analisi shell è pronta; il prossimo
    // ramo ask attende la promise prima di controllare (niente race).
    // F8: se nel frattempo la contaminazione revoca i grant (epoca cambiata),
    // la registrazione non avviene
    const epoch = run.turnGrantEpoch
    run.pendingTurnGrant = turnGrantKey(String(entry.meta?.tool), entry.meta?.input as Record<string, unknown>)
      .then((key) => {
        if (key && run.turnGrantEpoch === epoch) run.turnAllows.add(key)
      })
      .catch(() => undefined)
  }
  run.approvals.delete(approvalId)
  run.approvalModes.set(approvalId, mode)
  cb(decision)
}
