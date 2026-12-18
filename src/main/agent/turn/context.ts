// L'APERTURA del turno: le guardie (un turno per agente, bot rimosso, modello
// mancante), il modello risolto, lo stato del turno e le sue nature (automatico,
// di chat privata, di gruppo, figlio…). Era la prima metà di runTurn.
import { agentRemoved } from '../../store/removed'
import { getAgent, getSetting, appendEntry, getEntries } from '../../store/db'
import { routeKey } from '../../store/mission-route'
import { resolveAgentModel, type ResolvedAgentModel } from '../model-defaults'
import { listProviders, getProvider } from '../providers'
import { emitLastEntry, needModelNoticeDue, uiSystemEntry, lastOwnModelMissing, running } from './shared'
import { ui } from '../../../shared/ui-text'
import { UI } from '../../../shared/ui-messages'
import { TurnHeldForModel } from '../turn-held'
import { TurnWebReads } from '../web-tools'
import { createSeenUrlState, noteSeenUrls } from '../seen-urls'
import { ownerWordsOf, botBriefOf } from '../auto-review'
import { getGroup } from '../../store/groups'
import { normalizeGroupAutonomy } from '../squad-autonomy'
import { initialToolStreakState, type ToolStreakState, type ToolStreakStop } from '../loop-guard'
import type { Emitter, Running } from './shared'
import type { RunTurnOptions } from '../loop'

export function openTurnContext(args: {
  agentId: string
  userText: string
  emit: Emitter
  images?: string[]
  opts: RunTurnOptions
  source: string
  agent: ReturnType<typeof getAgent>
  traceTurnId: string
  sessionId: string
}) {
  const agent = args.agent
// fase 18a (E0): errore interno in inglese (la UI ha rpc.agentNotFound)
  if (!agent) throw new Error('agent not found')

// X1 (fase sicurezza-beta16): un bot archiviato o eliminato non PARTE —
  // nemmeno per i figli di un padre rimosso (seguono il padre). Rifiuto
  // quieto con log: il worker ha già annullato il job, questa è la rete di
  // sicurezza per le chiamate dirette (kickstart, tool, test).
  if (agentRemoved(agent, getAgent)) {
    console.log(`[sandbotd] turno di ${args.agentId} rifiutato: bot rimosso (archiviato o eliminato)`)
    return { kind: 'handled' as const }
  }

// fase 16c (C3.3): il modello risolto — quello del bot se l'ha scelto, il
  // principale se segue gli altri («Come gli altri»), niente altrimenti.
  // Fase 16c correzioni (R3.6): resolveAgentModel riceve anche i provider
  // ATTIVI — il modello proprio di un bot vale solo se il suo provider è
  // ancora collegato; se no si segue il principale (ownModelMissing)
  const resolved: ResolvedAgentModel | null = resolveAgentModel(
    agent,
    getSetting<import('../../../shared/types').MainModel | null>('models.main', null),
    listProviders().map((p) => ({ id: p.id, enabled: p.enabled }))
  )

  // Building the group opening awaits peer metadata. Re-check after that
  // boundary, before appending the brief or choosing any fallback.
  if (args.opts.proposalRoute && (!resolved || resolved.ownModelMissing ||
      routeKey(resolved) !== args.opts.proposalRoute || !getProvider(resolved.providerId)?.enabled)) {
    return { kind: 'handled' as const }
  }

if (!resolved) {
    // OA5 (fase onboarding-a): il messaggio di CHAT senza modello NON si
    // perde — resta nel transcript come messaggio dell'utente, sotto c'è la
    // riga di sistema «Per risponderti mi serve un modello» col bottone che
    // apre il passo model della guida, e il turno si TRATTIENE: il job torna
    // in coda e parte da solo una volta sola appena un modello valido è
    // salvato (TurnHeldForModel → worker → holdJobForModel).
    // I turni NON di chat (routine, task, gruppi, figli, kickstart…) restano
    // come prima: notice di configurazione e via.
    const heldChatTurn =
      args.source === 'user' &&
      args.opts.initiator === undefined &&
      args.opts.taskId === undefined &&
      args.opts.groupTurn === undefined &&
      args.opts.subagent === undefined &&
      args.opts.agentMessage === undefined
    if (heldChatTurn) {
      if (!args.opts.resume) {
        // il messaggio utente entra ADESSO (prima volta): come un turno vero
        // (niente taskId/groupId: qui il turno è di chat privata per costruzione)
        const entry = appendEntry({
          agentId: args.agentId, kind: 'message', role: 'user', content: args.userText,
          meta: { ...(args.opts.extraMeta ?? {}), ...(args.images?.length ? { images: args.images.length } : {}) }
        })
        emitLastEntry(args.agentId, args.emit)
        args.opts.onTurnEntry?.(entry.id)
      }
      // OAC2: la riga «serve un modello» compare UNA volta per OGNI attesa —
      // la si cerca solo nell'attesa corrente (dopo l'ultima risposta del bot)
      if (needModelNoticeDue(getEntries(args.agentId))) {
        appendEntry(uiSystemEntry(args.agentId, 'notice', ui(UI.onboardingNeedModel)))
        emitLastEntry(args.agentId, args.emit)
      }
      throw new TurnHeldForModel()
    }
    appendEntry(uiSystemEntry(args.agentId, 'notice', ui(UI.configureProviderFirst)))
    emitLastEntry(args.agentId, args.emit)
    return { kind: 'handled' as const }
  }

if (resolved.ownModelMissing) {
    // fase 16c correzioni (R3.6): il provider del modello PROPRIO non c'è più
    // (o è disattivato): il turno parte col principale. La notice si mostra
    // UNA volta per situazione — finché quel provider resta giù non si ripete
    // a ogni turno; se il provider torna (e poi ricasca), si rivede
    if (lastOwnModelMissing.get(args.agentId) !== agent.providerId) {
      lastOwnModelMissing.set(args.agentId, agent.providerId ?? '')
      appendEntry(uiSystemEntry(
        args.agentId, 'notice',
        ui(UI.ownModelUnavailable, { provider: agent.providerId ?? '', model: resolved.model })
      ))
      emitLastEntry(args.agentId, args.emit)
    }
  } else {
    // il modello proprio è tornato attivo (o il bot segue e basta): il
    // ricordo della notice si azzera, così un'eventuale ricaduta si rivede
    lastOwnModelMissing.delete(args.agentId)
  }

const provider = getProvider(resolved.providerId)

// fase 18a (E0): errore interno in inglese (la UI ha rpc.providerNotFound)
  if (!provider) throw new Error('provider not found')

const controller = new AbortController()

const run: Running = { lookAround: args.opts.initiator === 'LOOK_AROUND', controller, approvals: new Map(), turnAllows: new Set(), turnFolders: new Set(), folderAsks: new Map(), approvalModes: new Map(), turnGrantEpoch: 0, composioTrustedApps: new Set(), composioDenied: [], accessibilityFailures: 0, turnImages: new Map(), webReads: new TurnWebReads(), refusedCalls: new Map(), seenUrls: createSeenUrlState() }

// T5 (fase web-strategia): gli URL del testo di apertura del turno sono
  // VISTI (il messaggio dell'utente, o il BRIEF del figlio: così il figlio
  // eredita gli URL che il padre gli ha messo nel brief)
  noteSeenUrls(run.seenUrls, args.userText)

if (args.opts.taskId !== undefined) run.taskId = args.opts.taskId

running.set(args.agentId, run)

// fase 7 (correzione A3): un turno è AUTOMATICO se è di routine/trigger o
  // se è stato aperto da una catena tra bot a sua volta automatica: outbox e
  // tetto urgent valgono per TUTTI i suoi send_to_user (recupero compreso)
  const automatic = args.source === 'routine' || args.opts.automatic === true

// fase risposta (R1/R4/R5/R6): le tre nature del turno per il protocollo
  // della risposta finale —
  // replyTurn: il testo finale È la risposta (turni non di gruppo e non figli)
  const replyTurn = args.opts.groupTurn === undefined && args.opts.subagent === undefined

// sentinelAllowed: il silenzio esplicito NO_RESPONSE è ammesso nei turni
  // automatici e nei risvegli di sistema (R4.1); mai nei turni aperti da un
  // messaggio diretto dell'utente, mai verso un altro bot (R4.5)
  // verifica: anche i turni aperti da un ALTRO BOT — il loro testo finale va
  // all'utente di questo bot, e «niente da dirgli» è il silenzio
  const sentinelAllowed =
    automatic || args.opts.agentMessage !== undefined ||
    ['ROUTINE', 'SHELL_DONE', 'SUBAGENTS_DONE', 'LOOK_AROUND', 'CONNECTOR_CONNECTED'].includes(String(args.opts.initiator ?? ''))

// privateHumanTurn: aperto da un messaggio DIRETTO dell'utente in chat —
  // l'unico dove una risposta vuota ha UN recupero senza strumenti (R5)
  const privateHumanTurn =
    args.source === 'user' && args.opts.initiator === undefined && args.opts.agentMessage === undefined

// D1 (fase deleghe): il turno della CHAT DIRETTA dell'utente (niente task,
  // gruppi, figli, risvegli di sistema): le deleghe nate qui sono richieste
  // dell'utente, non catene tra bot — il limite orario della coppia non vale,
  // al suo posto il tetto AGENT_USER_TURN_SEND_MAX per turno
  const userDelegationTurn =
    privateHumanTurn && args.opts.taskId === undefined && args.opts.groupTurn === undefined && args.opts.subagent === undefined

// liveReplyTurn: la risposta si mostra in diretta (R6) — chat privata, mai
  // turni automatici (passano dall'outbox), mai gruppi, figli o task
  const liveReplyTurn =
    args.source === 'user' && !automatic && args.opts.groupTurn === undefined && args.opts.subagent === undefined && args.opts.taskId === undefined

// fase 8 (punto 1): i turni aperti da un altro bot o da un evento esterno
  // restano fuori dall'auto-review (prompt injection: l'ultimo controllo
  // umano non si toglie su testo che non è dell'utente). Correzione B1: vale
  // anche per l'origine propagata dai turni di task e dal TASK_DONE
  const untrustedTurn =
    args.opts.agentMessage !== undefined || args.opts.initiator === 'AGENT' || args.opts.externalEvent === true || args.opts.untrusted === true

// RW (fase revisore sulla richiesta): le parole del PROPRIETARIO e il breve
  // del bot per il revisore — solo ciò che ha scritto lui (ownerWordsOf),
  // mai risultati di strumenti né testo di altri bot; nei turni senza suo
  // testo il revisore giudica solo sul lavoro del bot
  const ownerWords = ownerWordsOf({
    source: args.source,
    initiator: args.opts.initiator,
    agentMessage: args.opts.agentMessage,
    externalEvent: args.opts.externalEvent,
    groupTurn: args.opts.groupTurn,
    subagent: args.opts.subagent,
    taskId: args.opts.taskId,
    userText: args.userText,
    entries: run.lookAround ? [] : getEntries(args.agentId)
  })

const botBrief = botBriefOf(agent.name, agent.description)

// fase 8 (punto 1): approvazioni automatiche concesse in questo turno (tetto 20)
  let autoApprovals = 0

// fase 11 (punto 2): dal PRIMO web_search o web_fetch con contenuto il turno
  // è CONTAMINATO: dato non fidato nel contesto — le azioni con effetti
  // (run-command, draft_external, send_to_agent, create_agent, create_group)
  // tornano a chiedere all'utente, l'auto-review non le approva da sola.
  // Fase 12 (punto 5): può PARTIRE contaminato (risveglio SUBAGENTS_DONE con
  // un figlio contaminato nel lotto) — stessi lift, stessi divieti
  let contaminated = args.opts.contaminated === true

// Q3 (fase squadra): a chi questo turno ha scritto con send_to_agent (se ha
  // già scritto al mittente del filo, la risposta collegata non parte) e il
  // testo finale consegnato (la risposta collegata da rimandare al mittente)
  const sentToAgentIds = new Set<string>()

// D1 (fase deleghe): quanti send_to_agent sono PARTITI in questo turno —
  // nei turni dell'utente è il tetto AGENT_USER_TURN_SEND_MAX
  let agentSendsThisTurn = 0

let threadReplyText: string | null = null

// Q1 (fase squadra): il turno è DI UNA SQUADRA quando nasce da un messaggio
  // nella chat di squadra, da un post_to_group, da una delega tra membri o da
  // un sottoagente di uno di questi turni: vale l'AUTONOMIA del gruppo (il
  // job e il turno portano squadId). Senza squadra tutto resta come oggi.
  const squadGroupId = args.opts.squadId ?? args.opts.groupTurn?.groupId ?? null

const squadGroupRow = squadGroupId !== null ? getGroup(squadGroupId) : null

const squad = squadGroupRow
    ? { id: squadGroupId as number, autonomy: normalizeGroupAutonomy(squadGroupRow.autonomy) }
    : null

// id dell'entry che apre il turno: serve a decidere se l'utente ha VISTO qualcosa
  let turnEntryId = 0

// ultimo testo libero non vuoto del modello nel turno (ripiego del fallback)
  let lastFreeText = ''

// fase 7 (residuo 0b): nei turni automatici al massimo UN urgent per esecuzione
  let urgentUsed = false

// fase 9 (punto 0c): i testi consegnati in questo turno, per la dedup
  const deliveredTexts: string[] = []

// fase 9 (punto 0d): send_to_user consegnati dall'ultima tool call di lavoro
  // (più messaggi di fila senza lavoro in mezzo non diventano chat)
  let sendsSinceWork = 0

// fase 10 (§3): un solo post_to_group per membro per turno (il secondo ha un
  // result esplicito che lo spiega); correzione C1: il silenzio esplicito
  // (pass) CHIUDE il turno di gruppo; correzione E2 (terzo giro): la chiamata
  // di recupero quando la consegna è finita nel testo libero; fase eval-deboli
  // (D2): le chiamate di recupero sono al massimo 2 (groupRecoveryAttemptsLeft)
  // e la seconda parte solo se la prima ha risposto vuota e senza tool
  let groupPosted = false

let passedSilence = false

let groupRecoveryAttempts = 0

// fase risposta (R5): l'UNICA chiamata di recupero di un turno privato con
  // risposta vuota è già partita (la seconda volta vale il ripiego)
  let recoveryDone = false

// B2 (fase b20-bug): della chiamata appena finita — il ragionamento e l'uso
  // (dicono PERCHÉ una risposta vuota è vuota: «solo ragionamento», «0 token»)
  let lastCallReasoning = ''

let lastCallOutputTokens: number | null | undefined

// verifica: il recupero che inventa uno strumento ha UN giro in più
  let recoveryRetried = false

// fase 12 (punti 2-3): il lotto del turno del padre (una sola spawn batch per
  // turno) e la chiusura del figlio (ha consegnato? il sollecito è già stato?)
  let turnBatchId: string | null = null

let wakeDone = false

let subagentNudged = false

// fase eval-deboli (D3): in questo turno è riuscita almeno una spawn_subagent
  // (il finale dopo una consegna all'utente si trattiene, finalHeldAfterSpawn)
  let spawnSucceededThisTurn = false

// fase 8 (§3bis L7): ogni entry scritta da un turno di TASK porta meta.taskId —
  // vive nel sotto-transcript del task, esclusa dalla chat principale.
  // fase 10 (§3): le entry di un TURNO DI GRUPPO portano meta.groupId — restano
  // nella storia del membro (il suo transcript unico) ma la chat diretta le
  // nasconde; i messaggi all'utente e le card NON lo portano e restano visibili
  // ---- SV7 (fase schermo-vivo): la serie con i risultati ----
  // Il controllo sta DOPO il risultato: ogni tool-result che entra nel
  // transcript passa da qui, con la sua impronta (per lo schermo il FRAME),
  // e trackToolStreak (puro) dice se una soglia è passata. La chiamata che
  // fa scattare la soglia è già stata eseguita: la SUCCESSIVA non parte.
  let streakState: ToolStreakState = initialToolStreakState()

let streakStop: ToolStreakStop | null = null

let lastStuckTool: string | null = null

const trackedCalls = new Map<string, { name: string; args: string }>()

const frameFingerprint = { hash: null as string | null }

let stepsWarningDone = false

  // i campi con annotazione di unione vanno esplicitati: lo shorthand userebbe
  // il tipo RISTRETTO del punto (null / undefined), non quello dichiarato
  const st = {
    checkAnswer: undefined as ((text: string) => string) | undefined,
    finishWork: undefined as (() => void) | undefined,
    traceCallIndex: 0, autoApprovals, contaminated, agentSendsThisTurn,
    threadReplyText: threadReplyText as string | null,
    turnEntryId, lastFreeText, urgentUsed, sendsSinceWork, groupPosted, passedSilence,
    groupRecoveryAttempts, recoveryDone, lastCallReasoning,
    lastCallOutputTokens: lastCallOutputTokens as number | null | undefined,
    recoveryRetried,
    turnBatchId: turnBatchId as string | null,
    wakeDone, subagentNudged, spawnSucceededThisTurn,
    streakState,
    streakStop: streakStop as ToolStreakStop | null,
    lastStuckTool: lastStuckTool as string | null,
    stepsWarningDone
  }
  const base = {
    opts: args.opts, agentId: args.agentId, userText: args.userText, emit: args.emit, images: args.images,
    source: args.source, traceTurnId: args.traceTurnId, sessionId: args.sessionId,
    agent, resolved, provider, controller, run,
    automatic, replyTurn, sentinelAllowed, privateHumanTurn, userDelegationTurn, liveReplyTurn,
    untrustedTurn, ownerWords, botBrief, sentToAgentIds, deliveredTexts, trackedCalls,
    frameFingerprint, squad
  }
  return { kind: 'open' as const, base, st }
}
