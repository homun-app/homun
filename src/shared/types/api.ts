// Tipi condivisi — api. Riesportati da src/shared/types.ts.

import type { Agent, AgentFolderInfo, AgentFolderMode } from './agent'
import type { TemplateInfo } from './templates'
import type { TranscriptEntry, TurnRetryResult } from './messages'
import type { ReadingPageRef, ScreenStatus, FilesListResult, FilesReadResult, FilesImportResult, ActivityItem, DiskSpaceInfo, BoxRuntime, EngineStatusInfo, BoxSetupState } from './box'
import type { ApprovalCardInfo, ApprovalLogRow, GroupInfo, GroupMessageInfo, GroupAutonomy, SquadPendingApprovalInfo, ApprovalsCenterRow, MemberWork } from './groups'
import type { ProviderPublic, ProviderSaveInput, ModelInfo, ProviderKind, ProviderProbeResult, LocalModelStatusRpc, MainModel, ModelCapabilities, ModelUsageRow, UsageWorkCount } from './models'
import type { WebSearchStatusRpc, GlobalActivityData, AppsRegistryResult, ConnectorInfo, ComposioStatusInfo, ComposioGatewayStatusInfo, AppsConnectResult } from './connectors'
import type { PermissionMode, PermissionsConfig } from './permissions'
import type { OnboardingStatus, OnboardingStepId } from './onboarding'
import type { RoutineInfo, RoutineModelPatch, RoutineTrigger, RoutineSuggestion } from './routines'
import type { TaskInfo, SubagentInfo } from './tasks'
import type { MemoryOverview, MemoryNoteInfo, MemorySearchHitInfo, MemoryNoteDetail, MemoryPurgeResult } from './memory'
import type { SkillLibraryItem, PluginSkillGroup, SkillVersion, SkillGithubPreview, SkillGithubUpdatePreview, SkillCatalogPreview, SkillTransferPreview, SkillImportRowRpc } from './skills'
import type { SkillCatalogEntry } from '../skill-catalog'
import type { McpServerInfo, McpServerSecret, McpServerSetupSpec, McpServerConnectResult } from './mcp'
import type { SecretKind } from './secrets'
import type { VaultItemInfoUi, FillGrantInfo, LibraryItemInfo, LibraryContentInfo } from './library'
import type { BoxSetupRowId } from '../box-setup-plan'
import type { UpdateChannel } from '../update-channel'
import type { SandbotEvent } from './events'

export interface SandbotApi {
  // agenti e transcript
  listAgents(): Promise<Agent[]>
  createConfiguredAgent(name: string, description: string, avatar: import('./agent').AgentAvatar,
    approvalMode: import('./approvals').ApprovalsMode, confirmed: boolean): Promise<Agent>
  createAgent(name: string, description?: string): Promise<Agent>
  /** The whole Homun in a readable folder; null when the person cancels the dialog. */
  copySave(): Promise<import('./copy').CopyMade | null>
  copyReview(): Promise<import('./copy').CopySeen | null>
  copyOpen(): Promise<import('./copy').CopyOpened>
  savePersonal(raw: string): Promise<boolean>
  importPersonal(raw: string): Promise<{ id: string; status: 'existing' | 'created' | 'removed' }>
  saveRole(raw: string): Promise<boolean>
  importRole(raw: string): Promise<{ id: string; status: 'existing' | 'created' | 'removed' }>
  instructionHistory(id: string): Promise<Array<{ revision: number; body: string; replacedAt: number }>>
  saveInstructions(id: string, expected: string, value: string): Promise<boolean>
  updateAgent(id: string, patch: Partial<Pick<Agent, 'name' | 'description' | 'providerId' | 'model' | 'avatar' | 'thinking' | 'section' | 'approvalMode'>>): Promise<void>
  deleteAgent(id: string): Promise<void>
  /** K2 (fase team-bot): archivia il bot (turni fermi, routine in pausa, nessun dato perso) */
  archiveAgent(id: string): Promise<void>
  /** K2 (fase team-bot): riporta il bot archiviato nella barra (le routine restano in pausa) */
  unarchiveAgent(id: string): Promise<void>
  /** K2 (fase team-bot): ripristina un bot eliminato entro i 30 giorni */
  restoreAgent(id: string): Promise<void>
  /** fase 7: imposta il bot principale (mainAgentId, unico) */
  setMainAgent(id: string): Promise<void>
  /** fase 7: catalogo dei template di bot */
  listTemplates(): Promise<TemplateInfo[]>
  /** fase 7: crea un bot da template e avvia il kickstart (job TEMPLATE_IMPORT) */
  createAgentFromTemplate(templateId: string): Promise<Agent>
  getEntries(agentId: string, afterId?: number): Promise<TranscriptEntry[]>
  /**
   * Fase pagine (G2/G6): readingPage = la pagina che l'utente sta leggendo
   * mentre scrive (finisce nel meta del messaggio: al modello UNA riga di
   * contesto, in chat non si vede mai). Ritocchi (P1): solo l'identità —
   * titolo e versione li risolve il daemon sulla libreria.
   */
  loadChatImage(url: string): Promise<string | null>
  sendMessage(agentId: string, text: string, images?: string[], readingPage?: ReadingPageRef, nonce?: string): Promise<number | undefined>
  chatReceipt(agentId: string, nonce: string): Promise<number | null>
  interrupt(agentId: string): Promise<void>
  // risposta a un widget ask_user (click su un'opzione o testo libero se allowCustom)
  widgetRespond(agentId: string, entryId: number, value: string | string[]): Promise<{ ok: boolean }>
  // azioni sulla bozza: Invia (esegue via.tool passando dal gate), Scarta, Modifica (persiste il body)
  draftSend(agentId: string, entryId: number, body?: string, expectedBody?: string, token?: string): Promise<{ ok: boolean; review?: { connection: string; token: string } }>
  draftDiscard(agentId: string, entryId: number, expectedBody?: string): Promise<{ ok: boolean }>
  draftUpdate(agentId: string, entryId: number, body: string, expectedBody?: string): Promise<{ ok: boolean }>
  // approvazioni
  /** fase 8: mode 'once' (una volta), 'always' (standing grant), 'turn' (fino a fine turno, in memoria) */
  /** mode: 'link' = la card di permesso di una cartella (CM5): la cartella la collega la card con l'RPC di CM1, qui si ricorda il modo */
  /** scope (fase comandi-mac, CM-B): l'ambito di «Consenti sempre» con mode 'always' — 'bot' (default) o 'all' (tutti i bot) */
  resolveApproval(agentId: string, approvalId: string, decision: 'allow' | 'deny', mode: 'once' | 'always' | 'turn' | 'minutes10' | 'mission' | 'site' | 'server-reads' | 'link', via?: 'chat' | 'center' | 'notification', scope?: import('../types').GrantScope): Promise<void>
  /** A2 (fase approvazioni-chiare): il registro — decisioni e chiamate passate da sole */
  approvalsLog(limit?: number): Promise<ApprovalLogRow[]>
  /** What the chat still says of those rows of the log, by the entry of the chat. */
  approvalsCards(entryIds: number[]): Promise<Record<number, ApprovalCardInfo>>
  /** D2 (fase deleghe): lo stato dei job delle deleghe accodate (riga di stato in chat) */
  delegationsStatus(jobIds: number[]): Promise<Record<string, 'queued' | 'delivered' | 'gone'>>
  /** D2: l'Annulla della riga «in coda» */
  delegationsCancel(jobId: number): Promise<{ ok: boolean }>
  /** B2 (fase b20-bug): «Riprova» dell'avviso di risposta vuota (entryId = l'avviso): riaccoda lo stesso turno. */
  turnRetry(agentId: string, entryId: number): Promise<TurnRetryResult>
  // provider e modelli
  /** fase 16c (C1): MAI la chiave — apiKey sempre '', hasKey e keyHint al posto */
  listProviders(): Promise<ProviderPublic[]>
  /** fase 16c (C1): apiKey vuota conserva la chiave, nuova la sostituisce, clearKey la toglie */
  saveProvider(p: ProviderSaveInput): Promise<void>
  deleteProvider(id: string): Promise<void>
  discoverProviders(): Promise<ProviderPublic[]>
  codexQuick(action: import('../codex-quick').QuickAction, text?: string): Promise<import('../codex-quick').QuickReply>
  testProvider(id: string): Promise<{ ok: boolean; error?: string; models?: ModelInfo[] }>
  /**
   * Fase 16c (C3.4): prova una configurazione NON salvata (stessa logica di
   * providers:test). La chiave viaggia SOLO in questa direzione: il daemon non
   * la salva, non la scrive nei log e non la rimanda indietro.
   * Correzioni (R2.3): `providerId` = prova di un provider GIÀ salvato senza
   * ridigitare la chiave — usa quella in memoria nel daemon (mai in risposta).
   */
  probeProvider(config: { kind: ProviderKind; baseUrl: string; apiKey?: string; providerId?: string }): Promise<ProviderProbeResult>
  listModels(providerId: string): Promise<ModelInfo[]>
  /**
   * Fase locale (L3/L4): il modello integrato — stato della scheda, download
   * (dopo il consenso esplicito della UI), annullamento e rimozione.
   * LC2: install può rifiutare (idoneità ricontrollata LATO DEMONE) e c'è
   * «Ricomincia»: cancella il .part e riparte da zero.
   */
  localModelStatus(): Promise<LocalModelStatusRpc>
  localModelInstall(): Promise<{ started: boolean; error?: string }>
  localModelCancel(): Promise<{ cancelled: boolean }>
  localModelRestart(): Promise<{ started: boolean; error?: string }>
  localModelRemove(): Promise<{ freedGb: number }>
  /**
   * OBV4 (fase onboarding-b-dal-vivo): la «Continua» del pannello Integrato
   * della guida col modello pronto — models.main si scrive se manca (id dal
   * catalogo) e il passo si chiude; torna il models.main di adesso.
   */
  localModelEnsureMain(): Promise<MainModel | null>
  /**
   * Fase 18b (K3): le capacità di UN modello, SENZA l'elenco completo e senza
   * prezzo personalizzato. Nessuna rete per i provider di catalogo; per
   * ollama al massimo UNA /api/show (1500 ms) se la cache è vuota.
   */
  modelCapabilities(providerId: string, model: string): Promise<ModelCapabilities>
  /**
   * Fase 18b (H6): uso e costi aggregati in una finestra [fromMs, toMs]
   * facoltativa, per modello (default), bot o origine.
   */
  /** What the given works cost, one row for each bot involved. */
  workCosts(works: string[]): Promise<import('../work-cost').WorkCosts>
  usageWorkCount(fromMs?: number, toMs?: number): Promise<UsageWorkCount>
  usageSummary(fromMs?: number, toMs?: number, groupBy?: 'model' | 'agent' | 'source'): Promise<ModelUsageRow[]>
  /** fase 11: chiave per la ricerca web del provider Ollama — SOLO nel vault sigillato */
  setWebSearchKey(providerId: string, key: string | null): Promise<void>
  webSearchKeySet(providerId: string): Promise<boolean>
  /** fase 15: stato di sola lettura dei provider di ricerca (S5) */
  webSearchStatus(): Promise<WebSearchStatusRpc>
  // permessi
  getPermissions(): Promise<PermissionsConfig>
  setPermissions(cfg: PermissionsConfig): Promise<void>
  /** One change on the rules in force now; returns them all as they are after it. */
  changePermissions(change: import('../permissions-tools').PermissionsChange): Promise<PermissionsConfig>
  /** M4 (fase 0.3.1001): le standing grant salvate («Consenti sempre» delle card) */
  grantsList(): Promise<Array<{ id: number; tool: string; target: string; createdAt: number; scope?: 'readOnly' | null; expiresAt?: number | null; agentId?: string | null; routines?: 0 | 1 | null }>>
  /** M4: revoca una standing grant da Impostazioni → Approvazioni */
  grantRevoke(id: number): Promise<{ ok: boolean }>
  /** Whether a saved Mac command consent also covers routines. */
  grantRoutines(id: number, on: boolean): Promise<{ ok: boolean }>
  /** The consents that routines still use and the person has not answered yet. */
  routineConsents(): Promise<import('../types').RoutineConsent[]>
  answerRoutineConsents(shown: number[], keep: number[]): Promise<{ ok: boolean }>
  /** M4: «Consenti sempre le letture di <server>» (grant mcp__<server>__* scope readOnly) */
  grantServerReads(slug: string): Promise<{ ok: boolean }>
  // impostazioni generiche (fase 6: fuso orario, finestre di consegna, assenza, notifiche)
  settingsGet<T>(key: string, fallback: T): Promise<T>
  settingsSet(key: string, value: unknown): Promise<void>
  // OA1 (fase onboarding-a): lo stato del primo avvio — la finestra resta in
  // caricamento finché il daemon non ha risposto (niente chat vuota, niente
  // «Bot» che compare da sola prima che l'onboarding l'abbia deciso)
  onboardingState(): Promise<OnboardingStatus>
  /** OA2: chiude il passo CORRENTE della guida (esito done o skipped) */
  onboardingAdvance(step: OnboardingStepId, outcome: 'done' | 'skipped'): Promise<OnboardingStatus | false>
  /** OA2: riapre la guida su un passo saltato, o la rifà da capo ('restart') */
  onboardingReopen(target: OnboardingStepId | 'restart'): Promise<OnboardingStatus | false>
  /** OA4: chiude la card del focus senza scegliere */
  onboardingFocusDismiss(entryId: number): Promise<{ ok: boolean }>
  // quick-ask (domanda effimera)
  quickAsk(agentId: string, question: string): Promise<string>
  // allegati
  draftText(ext: string, bytes: Uint8Array): Promise<string>
  pickImage(): Promise<string | null>
  /** fase cartelle-mac (CM1): la finestra di sistema «solo cartelle» (null = annullato) */
  pickFolder(): Promise<string | null>
  // fase cartelle-mac (CM1): le cartelle del Mac collegate al bot (il percorso lo sceglie l'utente: pickFolder o il trascinamento)
  listAgentFolders(agentId: string): Promise<AgentFolderInfo[]>
  addAgentFolder(agentId: string, path: string): Promise<AgentFolderInfo>
  removeAgentFolder(agentId: string, path: string): Promise<{ ok: true }>
  setAgentFolderMode(agentId: string, path: string, mode: AgentFolderMode): Promise<AgentFolderInfo>
  // routine
  listRoutines(agentId?: string): Promise<RoutineInfo[]>
  createRoutine(agentId: string, title: string, prompt: string, schedule: string, model?: RoutineModelPatch): Promise<RoutineInfo>
  /** fase 6: creazione con trigger esteso (schedule every, email, calendar_event, webhook, connector_poll) */
  createRoutineTrigger(agentId: string, title: string, prompt: string, trigger: RoutineTrigger, timezone?: string, model?: RoutineModelPatch): Promise<RoutineInfo>
  /** fase 6: aggiorna trigger/ora/prompt (il trigger sostituisce la schedule); fase 18b (H7): anche il modello proprio */
  updateRoutineTrigger(id: number, patch: { title?: string; prompt?: string; enabled?: number; paused_for_away?: number; trigger?: RoutineTrigger | null; timezone?: string } & RoutineModelPatch): Promise<void>
  updateRoutine(id: number, patch: Partial<Pick<RoutineInfo, 'enabled' | 'schedule' | 'title' | 'prompt'>>): Promise<void>
  deleteRoutine(id: number): Promise<void>
  suggestRoutines(agentId: string): Promise<RoutineSuggestion[]>
  // fase 6: presenza (§3ter T2) — 'active' al massimo uno ogni 30s
  presenceSignal(kind: 'active' | 'typing'): Promise<void>
  presenceViewing(agentId: string | null): Promise<void>
  /** A4 (fase centro-autorizzazioni): il fuoco della finestra (focus/blur) */
  presenceWindowFocus(focused: boolean): Promise<void>
  // fase 6: consegna dell'outbox quando l'utente apre la chat dell'agente
  outboxOpened(agentId: string): Promise<void>
  // fase 8 (§3bis L7): task thread — elenco (tutti gli agenti se undefined) e interruzione
  listTasks(agentId?: string): Promise<TaskInfo[]>
  cancelTask(taskId: number): Promise<void>
  // fase 8 (§3bis L5): decisione dell'utente sulla regola proposta dall'agente
  autoreviewRuleDecision(agentId: string, entryId: number, action: 'add' | 'dismiss'): Promise<void>
  // fase 10: gruppi (sidebar "Gruppi", vista gruppo, scrittura come utente)
  listGroups(): Promise<GroupInfo[]>
  groupMessages(groupId: number): Promise<GroupMessageInfo[]>
  groupDocument(group: number, name: string, data: string, citation: string, excerpt: string, root: number, version: number): Promise<import('./groups').DocumentCheck>
  groupMission(groupId: number, command: import('./groups').MissionCommand): Promise<number>
  chatFiles(): Promise<import('../attachments').ChatFile[]>
  groupAttachment(request: import('../attachments').Transfer): Promise<import('../attachments').TransferResult>
  /** Stops this bot in this team only */
  groupStopMember(groupId: number, agentId: string): Promise<void>
  /** `to`: this bot alone receives it, beside the team chat */
  groupSendUser(groupId: number, text: string, submission?: import('../attachments').Submission, to?: string): Promise<void>
  /**
   * Fase 16b (S1.3): squadre create e modificate dalla UI. La creazione è
   * dell'UTENTE (created_by 'user', niente card di approvazione); le regole
   * del coordinatore sono quelle di S1.1.
   */
  groupCreate(name: string, memberIds: string[], coordinatorId: string, description?: string): Promise<GroupInfo>
  /** Fase 16b (S1.3): nome, descrizione, membri e coordinatore (regole di S1.1). */
  /** The person has this chat, or this team, in front of them. */
  agentSeen(agentId: string, unread: number): Promise<void>
  groupSeen(groupId: number, unread: number): Promise<void>
  groupUpdate(groupId: number, patch: {
    name?: string
    description?: string
    addMemberIds?: string[]
    removeMemberIds?: string[]
    coordinatorId?: string
    /** Q1 (fase squadra): l'autonomia della squadra */
    autonomy?: GroupAutonomy
    /** null = back to nothing chosen */
    icon?: import('../team-look').TeamIcon | null
    color?: import('../team-look').TeamColor | null
  }): Promise<GroupInfo>
  /**
   * K2 (fase team-bot): eliminazione MORBIA del team (recuperabile 30
   * giorni). Con alsoDeleteMembers true segna anche — e solo — i bot
   * CREATI per quel team (createdBy di un membro); gli altri restano.
   */
  groupDelete(groupId: number, alsoDeleteMembers?: boolean): Promise<void>
  /** K2 (fase team-bot): archivia il team (non sveglia i membri, non riceve deleghe) */
  groupArchive(groupId: number): Promise<void>
  /** K2 (fase team-bot): riporta il team archiviato nella barra */
  groupUnarchive(groupId: number): Promise<void>
  /** K2 (fase team-bot): ripristina un team eliminato entro i 30 giorni */
  groupRestore(groupId: number): Promise<void>
  /**
   * Q2 (fase squadra): le approvazioni in attesa di tutti i membri della
   * squadra e dei loro sottoagenti (la coda «Da approvare»).
   */
  /**
   * Q4 (fase squadra): le card di approvazione nate nei turni della squadra
   * (pending e decise), da fondere nella timeline.
   */
  /** The latest jobs of a member for this team, oldest first, with the steps really taken. */
  groupMemberWork(groupId: number, agentId: string): Promise<MemberWork[]>
  /**
   * Q5 (fase squadra): la vista del team del pannello destro — lo stato di
   * ogni membro (lavora/aspetta te/fermo/finito/coordina), i contatori dei
   * turni della squadra, il ruolo e «Prodotto dalla squadra».
   */
  groupOverview(groupId: number): Promise<{
    members: Array<{
      agentId: string
      name: string
      state: 'lavora' | 'aspetta-te' | 'altrove' | 'fermo' | 'finito' | 'coordina'
      role: string
      coordinator: boolean
      pagesRead: number
      filesWritten: number
      subagents: number
    }>
    produced: Array<{ kind: 'document' | 'file'; id?: string; title: string; path?: string; authorName: string; when: number }>
  }>
  groupApprovalCards(groupId: number): Promise<Array<{
    id: number
    agentId: string
    agentName: string
    approvalId: string
    tool: string
    phrase: string
    command?: string
    status: string
    pending: boolean
    fixed: boolean
    when: number
  }>>
  groupPendingApprovals(groupId: number): Promise<{
    pending: SquadPendingApprovalInfo[]
    /** Q2: «Fatto da soli, senza chiederti» (file, comandi, pagine, messaggi) */
    activity: Array<{ id: 'files' | 'commands' | 'pages' | 'bot-messages'; count: number; who: string[] }>
    /** Q2: «Lasciato passare dal revisore», con la concessione revocabile */
    reviewerPassed: Array<{ agentId: string; agentName: string; tool: string; reason: string | null; when: number; grantId: number | null }>
  }>
  /** A1 (fase centro-autorizzazioni): tutte le richieste pendenti, per il centro */
  approvalsPendingAll(): Promise<ApprovalsCenterRow[]>
  /** A3 (fase approvazioni-chiare): il numero sull'icona del Dock (0 lo toglie) */
  setDockBadge(count: number): Promise<void>
  // fase 12: sottoagenti del padre (card + pannello) e bottone Ferma
  listSubagents(parentId: string): Promise<SubagentInfo[]>
  stopSubagent(id: string): Promise<void>
  /** What the person writes inside a job: read at its next step, or it opens the job again. */
  messageSubagent(id: string, text: string): Promise<void>
  /**
   * Fase 19a (V3): lo schermo del bot. screen:open avvia il browser (lazy) e
   * torna l'URL WebSocket con una capability MONOUSO (scade in 30 s); con
   * mode 'control' su bot occupato risponde rpcScreenBotBusy. screen:release
   * chiude il controllo (e riapre il turno se c'era una richiesta in attesa).
   * SV1 (fase schermo-vivo): con `{ peek: true }` (solo view) l'apertura non
   * avvia MAI il browser — spento torna null, accesa torna l'url di oggi con
   * una connessione che NON sospende il timer di inattività.
   */
  screenOpen(agentId: string, mode: 'view' | 'control', opts?: { peek?: boolean; noLaunch?: boolean }): Promise<{ url: string } | null>
  screenRelease(agentId: string, note?: string): Promise<{ ok: boolean }>
  screenStatus(agentId: string): Promise<ScreenStatus>
  /**
   * SV4 (fase schermo-vivo): la finestra PiP. pipOpen stacca lo schermo di un
   * bot (una sola PiP per volta, l'altra si sostituisce); pipClose la chiude;
   * pipFocusMain porta in primo piano Homun sulla scheda Computer del bot.
   */
  pipOpen(agentId: string): Promise<{ ok: boolean }>
  pipClose(): Promise<{ ok: boolean }>
  pipFocusMain(agentId: string): Promise<{ ok: boolean }>
  /** SV6: lo stato della PiP letto dal main (alwaysOnTop incluso) */
  pipState(): Promise<{ open: boolean; agentId: string | null; alwaysOnTop: boolean; mainVisible: boolean }>
  /**
   * Fase 19b (T2): il terminale del bot (solo docker). terminal:open torna
   * l'URL WebSocket con una capability MONOUSO (30 s) per /term/<cap>; il
   * client incapsula l'input nei frame di shared/terminal-frames.
   */
  terminalOpen(agentId: string): Promise<{ url: string }>
  /** fase 19b (T3): l'elenco di una cartella del box (path relativo alla radice) */
  filesList(agentId: string, path: string): Promise<FilesListResult>
  /** fase 19b (T3): l'anteprima di un file (testo, immagine, binario, troppo grande) */
  filesRead(agentId: string, path: string): Promise<FilesReadResult>
  /**
   * Fase 19b (T3.2): il download sul Mac — il MAIN apre la finestra «Salva» e
   * poi chiama files:export del daemon col macPath scelto dall'utente. Il
   * renderer non vede né sceglie mai il path del Mac. null = annullato.
   */
  filesDownload(agentId: string, path: string): Promise<{ ok: boolean; name?: string; bytes?: number } | null>
  /**
   * Fase 19b (T3.2): l'upload dal Mac — il MAIN apre la finestra «Apri»
   * (anche più file) e chiama files:import per ciascuno; il «Sostituire?» di
   * un file che esiste già lo chiede il MAIN col dialog nativo.
   */
  filesUpload(agentId: string, dirPath: string): Promise<Array<{ name: string; ok: boolean; skipped?: boolean; bytes?: number }>>
  /**
   * Fase 19b (T3.2, correzioni U1): il file TRASCINATO dal Finder sul
   * pannello — si passa l'oggetto File del drop e il path del Mac lo calcola
   * SOLO il preload con webUtils.getPathForFile: la pagina non può passare
   * una stringa (un File costruito col codice dà '' e viene rifiutato) e il
   * path non torna mai al renderer; exists lo gestisce la UI con
   * «Sostituire?».
   */
  filesImportDropped(agentId: string, dirPath: string, file: File, overwrite?: boolean): Promise<FilesImportResult>
  /** fase 19b (T4): le ultime voci del feed Attività della famiglia del bot */
  activityList(agentId: string, limit?: number): Promise<{ owner: string; items: ActivityItem[] }>
  /** fase 19b (T4): la coda dell'output di UNA voce (shell) o l'errore (azione) */
  activityOutput(agentId: string, id: string): Promise<{ text: string }>
  /** fase 16c (C5): i dati del feed globale Attività (task, routine, attese) */
  activityGlobal(limit?: number, requests?: boolean): Promise<GlobalActivityData>
  /** fase 16c (C4): ricerca di sola lettura nel registro MCP (finestra Collega app) */
  connectorsSearchRegistry(query: string): Promise<AppsRegistryResult[]>
  // memoria (fase 4): sezione nella vista dell'agente, modifica ed eliminazione
  // fase memoria-engramma (M6): la sezione Memoria sul motore Engramma
  memoryOverview(agentId: string): Promise<MemoryOverview>
  memoryList(agentId: string, opts: { owner: 'bot' | 'user'; tier?: 'core' | 'log'; status?: 'active' | 'quarantined' | 'deleted'; limit?: number; offset?: number }): Promise<{ notes: MemoryNoteInfo[]; more: boolean }>
  memorySearch(agentId: string, query: string, opts?: { explain?: boolean }): Promise<MemorySearchHitInfo[]>
  memoryNote(agentId: string, id: string): Promise<MemoryNoteDetail>
  memorySave(agentId: string, input: { id?: string; body: string; tier: 'core' | 'log'; scope?: 'agent' | 'user' }): Promise<MemoryNoteInfo>
  memoryConfirm(agentId: string, id: string): Promise<void>
  memoryDiscard(agentId: string, id: string): Promise<void>
  memoryDelete(agentId: string, id: string): Promise<void>
  memoryRestore(agentId: string, id: string): Promise<void>
  memoryPurge(agentId: string, id: string): Promise<MemoryPurgeResult>
  memoryModelPull(): Promise<{ started: boolean }>
  // skill (fase 4): elenco con visualizzazione ed eliminazione
  /** fase skill: il SALVATAGGIO dalla finestra — validazione S1, versioni, rename */
  skillsSave(rec: {
    folder?: string
    name: string
    description: string
    body: string
    frontmatter?: Record<string, unknown>
    enabledFor?: string[]
  }): Promise<{ ok: true; name: string } | { ok: false; issues: Array<{ english: string; uiId: string; values?: Record<string, string | number> }> }>
  skillsLibrary(): Promise<{ library: SkillLibraryItem[]; plugins: PluginSkillGroup[] }>
  /** K2: l'elenco `/` del compositore (come invocableSkillsOf, senza i corpi) */
  skillsInvocable(agentId: string): Promise<Array<{ name: string; description: string; imported: boolean }>>
  skillsGet(name: string): Promise<string>
  skillsDelete(name: string): Promise<void>
  skillsSetEnabledFor(name: string, agentIds: string[]): Promise<void>
  /** V5 (fase stato-vivo): l'interruttore Attivo della voce (spenta = nel prompt di nessun bot) */
  skillsSetEnabled(name: string, enabled: boolean): Promise<void>
  skillsReadFile(folder: string, file: string): Promise<string | null>
  skillsVersions(name: string): Promise<SkillVersion[]>
  skillsRestoreVersion(name: string, file: string): Promise<void>
  skillsExportPreview(name: string): Promise<SkillTransferPreview>
  skillsExport(name: string, digest: string): Promise<{ ok: boolean; path: string }>
  skillsShowInFinder(name: string): Promise<boolean>
  skillsGithubPreview(url: string): Promise<{ id: string; preview: SkillGithubPreview }>
  skillsGithubAdd(id: string, choices: Array<{ path: string; name?: string }>, enabledFor: string[]): Promise<Array<{ name?: string; path: string; error?: { english: string; uiId: string; values?: Record<string, string | number> } }>>
  skillsGithubUpdatePreview(name: string): Promise<{ id: string; diff: SkillGithubUpdatePreview }>
  skillsGithubUpdateApply(id: string, name: string): Promise<boolean>
  // fase skill · catalogo (K2/K3): il catalogo curato che vive NEL REPO
  // (nessuna rete per l'elenco) e l'aggiunta dalla finestra, col commit
  // fissato della voce come ref
  skillsCatalog(): Promise<SkillCatalogEntry[]>
  skillsCatalogPreview(id: string): Promise<{ previewId: string; preview: SkillCatalogPreview }>
  skillsCatalogInstall(previewId: string, enabledFor: string[]): Promise<{ ok: true; name: string }>
  // MCP
  apiReads(edit: import('../api-reads').ReadEdit): Promise<import('../api-reads').ReadResult>
  mcpList(): Promise<McpServerInfo[]>
  mcpSave(s: McpServerInfo, secret?: McpServerSecret): Promise<McpServerInfo[]>
  /**
   * E2 (fase mcp-env): «Importa da Cursor, Claude o ZCode» — la scansione
   * (nome, tipo, nomi delle variabili e QUALI sono segreti: mai valori) e la
   * conferma, che crea i server scelti. I file si leggono SOLO al clic.
   * U2 (fase mcp-ui): la riga porta anche il COMANDO (stdio) o l'URL (http)
   * e la VIA del file d'origine, per l'elenco raggruppato e curato.
   * U7 (fase mcp-ui): le app sono OTTO (Cursor, Claude Desktop, ZCode, Claude
   * Code, Codex, Windsurf, Gemini CLI, VS Code) e le voci col FORMATO non
   * capito tornano SALTATE col motivo (mai valori segreti).
   */
  mcpImportScan(): Promise<{
    rows: Array<{ source: string; name: string; transport: 'stdio' | 'http'; envNames: string[]; secretNames: string[]; commandLine?: string; url?: string; sourcePath: string }>
    skipped: Array<{ source: string; name: string; reason: 'env-in-command' | 'env-in-url' | 'header-var' | 'format' }>
  }>
  mcpImportApply(picks: Array<{ source: string; name: string }>): Promise<Array<{ name: string; outcome: 'created' | 'duplicate' | 'missing' }>>
  mcpDelete(id: string): Promise<void>
  mcpTest(id: string, origin?: 'save'): Promise<{ ok: boolean; error?: string; tools?: string[] }>
  /**
   * PP2 (fase plugin-pulita): sostituisce il segreto di un server DOVE VIVE il
   * server (mcp:replace-secret): solo il segreto cifrato, il resto della
   * config non si tocca. Poi il test di connessione parte da solo: `test` è
   * il suo esito (null se non parte: server spento, o ancora senza valori).
   */
  mcpReplaceSecret(id: string, secret: McpServerSecret): Promise<{ ok: boolean; test: { ok: boolean; tools?: string[]; error?: string } | null }>
  /**
   * PP2 (fase plugin-pulita): i NOMI dei segreti salvati di ogni server che
   * ne ha almeno uno (mai i valori): dove c'è un token, come si chiamano le
   * intestazioni e le variabili segrete.
   */
  mcpSecretNames(): Promise<Array<{ id: string; bearer: boolean; headers: string[]; env: string[] }>>
  /** PL2 (fase plugin): gli strumenti di un server MCP per la scheda Autorizzazioni */
  mcpTools(id: string): Promise<Array<{ name: string; description: string; annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; openWorldHint?: boolean }; declaredMode?: PermissionMode | null }>>
  /** PL3 (fase plugin): l'uso degli strumenti per la tabella «Collegati» (indice, non transcript) */
  pluginsUsage(): Promise<Array<{ tool: string; last: number; week: number }>>
  /** PL6 (fase plugin): «Importa skill» — la scansione delle altre app (solo al clic) */
  skillsImportScan(extraDirs?: Array<{ source: string; dir: string }>): Promise<{ rows: SkillImportRowRpc[] }>
  skillsImportPickFolder(): Promise<string | null>
  skillsImportPreview(payload: { picks: Array<{ sources: string[]; name: string }>; mode: 'copy' | 'link'; extraDirs?: Array<{ source: string; dir: string }> }): Promise<SkillTransferPreview[]>
  skillsImportApply(payload: { picks: Array<{ sources: string[]; name: string; digest: string }>; mode: 'copy' | 'link'; extraDirs?: Array<{ source: string; dir: string }> }): Promise<Array<{ name: string; outcome: 'created' | 'linked' | 'duplicate' | 'invalid' | 'missing' }>>
  // fase 5: connettori del catalogo ("Connetti app")
  connectorsList(): Promise<ConnectorInfo[]>
  connectorsConnect(id: string): Promise<{ started: boolean; status: string; message?: string; conflict?: 'composio-key' }>
  connectorsDisconnect(id: string): Promise<void>
  connectorsSetTools(id: string, disabledTools: string[]): Promise<void>
  connectorsSetInstructions(id: string, instructions: string): Promise<void>
  connectorsSaveStaticClient(id: string, clientId: string, clientSecret: string): Promise<void>
  // fase 13: registro, plugin, marketplace, gateway (installazione SOLO dal click)
  connectorsInstalled(): Promise<{ servers: McpServerInfo[]; plugins: unknown[] }>
  /** K3 (fase conversione-chat): `code` è il codice del motivo (installErrorCodeOf) quando l'installazione non riesce: la card lo traduce, l'errore va nei dettagli tecnici */
  connectorsResolveMcpServer(agentId: string, entryId: number, decision: 'add' | 'no'): Promise<{ ok: boolean; installed?: boolean; message?: string; error?: string; code?: string }>
  connectorsSaveServerValues(serverId: string, kind: SecretKind, values: Record<string, string>): Promise<{ ok: boolean }>
  /** fase app (A5): kind 'composio' = toolkit Composio (per-bot, come i server) */
  connectorsSetEnabledFor(kind: 'server' | 'plugin' | 'composio', id: string, agentIds: string[]): Promise<{ ok: boolean }>
  connectorsUninstallServer(id: string): Promise<{ ok: boolean }>
  /** fase 13 (correzione L1): rifà l'OAuth di un server del registro/plugin la cui sessione è scaduta */
  connectorsReconnectServer(id: string): Promise<{ ok: boolean; message?: string; error?: string }>
  /** fase mcp-setup (M3): lo spec del modulo di configurazione di un server (variabili, accesso, token salvato) */
  connectorsServerSetup(id: string): Promise<McpServerSetupSpec | null>
  /** fase mcp-setup (M3): il clic su «Accedi con <Nome>»/«Collega» del modulo (i segreti NON tornano mai) */
  connectorsServerConnect(id: string, input: { vars?: Record<string, string>; token?: string }): Promise<McpServerConnectResult>
  connectorsAddGateway(input: { name: string; url: string; auth: 'oauth' | 'bearer' | 'headers'; preset?: string; headerName?: string; token?: string; headers?: Record<string, string> }): Promise<McpServerInfo>
  connectorsGatewayPresets(): Promise<{ presets: Array<{ id: string; name: string; auth: string; headerName?: string; help: string }>; warning: string }>
  connectorsSetClientMetadataUrl(url: string): Promise<{ ok: boolean }>
  pluginsResolve(agentId: string, entryId: number, decision: 'install' | 'no'): Promise<{ ok: boolean; installed?: boolean; message?: string; error?: string; code?: string }>
  /** V6 (fase stato-vivo): il click su Attiva/Non ora della scheda offer_enable_plugin */
  pluginsEnableCard(agentId: string, entryId: number, decision: 'enable' | 'not-now'): Promise<{ ok: true; status: 'activated' | 'failed' | 'declined'; toolsCount?: number }>
  pluginsUninstall(name: string, marketplace: string): Promise<{ ok: boolean }>
  // fase app (A2): attivazione di Composio con la chiave dell'utente
  composioStatus(): Promise<ComposioStatusInfo>
  composioSetKey(key: string): Promise<{ ok: boolean }>
  /** V5 (fase stato-vivo): l'interruttore Attivo del toolkit (l'account resta collegato) */
  composioSetConnectorEnabled(slug: string, enabled: boolean): Promise<{ ok: boolean }>
  composioTest(): Promise<{ ok: boolean; reason?: 'invalid-key' | 'unreachable' | 'consumer-key' | 'gateway-active'; error?: string }>
  composioDisable(): Promise<{ ok: boolean }>
  // fase app (A4): collega (browser o subito) e scollega un toolkit
  // (il catalogo per la UI è il file curato nel repo: fase catalogo app P7)
  composioConnect(slug: string): Promise<{ started: boolean; developerConfig?: boolean; error?: string }>
  composioDisconnect(slug: string): Promise<{ ok: boolean }>
  // fase Composio OAuth (C5): le app dentro il server Composio collegato col login
  composioGatewayStatus(): Promise<ComposioGatewayStatusInfo>
  composioGatewayRefresh(): Promise<ComposioGatewayStatusInfo>
  // V8 (prova vera): already = c'era GIÀ un account attivo, nessun add
  composioGatewayConnect(slug: string, name?: string, opts?: { another?: boolean; alias?: string }): Promise<{ ok: boolean; already?: boolean; error?: string; accountCount?: number }>
  composioGatewayRemove(slug: string): Promise<{ ok: boolean; error?: string }>
  composioGatewayRenameAccount(slug: string, accountId: string, alias?: string): Promise<{ ok: boolean; error?: string }>
  composioGatewayRemoveAccount(slug: string, accountId: string): Promise<{ ok: boolean; error?: string }>
  composioGatewayCancel(): Promise<{ ok: boolean }>
  /** il clic su «Collega» della card in chat: apre il link e aspetta il login */
  composioGatewayCardConnect(key: string): Promise<{ ok: boolean; error?: string }>
  /**
   * fase catalogo app (P4): «Connetti» in un passo. La riga decide la strada:
   * diretta, login di Composio (phase 'login', poi il daemon prosegue da solo
   * con l'app scelta) o collegamento dell'app (phase 'app'). Con la chiave di
   * progetto attiva risponde conflict (le due strade non stanno insieme).
   */
  appsConnect(appId: string): Promise<AppsConnectResult>
  /** Annulla sempre disponibile durante l'attesa del «Connetti» in un passo */
  appsCancelConnect(appId: string): Promise<{ ok: boolean }>
  marketplaceList(): Promise<Array<{ name: string; source: string; kind: 'github' | 'git'; official: boolean }>>
  marketplaceAdd(source: string): Promise<{ name: string; source: string }>
  marketplaceRemove(source: string): Promise<{ ok: boolean }>
  // vault
  chatProtection(action: 'status' | 'enable'): Promise<'active' | 'busy' | 'off' | 'failed' | 'location' | 'cancelled' | 'unavailable'>
  vaultList(): Promise<string[]>
  vaultStore(name: string, value: string): Promise<void>
  vaultDelete(name: string): Promise<void>
  // fase 14 (punto 7b): vault esteso — login, contatti, concessioni
  vaultItems(): Promise<VaultItemInfoUi[]>
  vaultSaveLogin(input: { id?: string; label: string; origins: string[]; username: string; password: string; totp?: string }): Promise<{ id: string }>
  vaultSaveContact(input: { id?: string; name: string; emails?: string[]; phones?: string[]; address?: string; notes?: string }): Promise<{ id: string }>
  vaultDeleteItem(kind: 'secret' | 'login' | 'contact', key: string): Promise<boolean>
  vaultGetContact(id: string): Promise<{ id: string; name: string; emails: string[]; phones: string[]; address?: string; notes?: string } | null>
  fillGrants(): Promise<FillGrantInfo[]>
  fillGrantRevoke(id: number): Promise<{ ok: boolean }>
  /** fase 14 (punto 7e): l'utente ha compilato il modulo sicuro */
  secureInputSubmit(agentId: string, approvalId: string, values: Record<string, string>): Promise<{ ok: boolean }>
  // fase 14 (punti 1-5): la libreria
  /**
   * B4 (fase b20-bug): il terzo argomento è il filtro «Archiviati» — senza
   * (o false) SOLO le voci in vista; `true` SOLO le archiviate; `'all'` tutte
   * (la pagina aperta cerca la sua voce anche tra le archiviate).
   */
  libraryList(query?: string, kind?: string, archived?: boolean | 'all'): Promise<LibraryItemInfo[]>
  libraryGet(id: string, version?: number): Promise<LibraryContentInfo>
  libraryDelete(id: string): Promise<{ ok: boolean }>
  libraryRename(id: string, title: string): Promise<{ ok: boolean }>
  libraryPin(id: string, pinned: boolean): Promise<{ ok: boolean }>
  /** B4 (fase b20-bug): archivia (`archived` true) o ripristina (false) una voce; non cancella niente */
  /** The person has this version open in front of them. */
  librarySeen(id: string, version: number): Promise<void>
  libraryArchive(id: string, archived: boolean): Promise<{ ok: boolean }>
  pageMarks(id: string, version: number, marks?: import('./library').PageMarks): Promise<import('./library').PageMarks>
  libraryExport(id: string, format: string, version?: number): Promise<{ ok: boolean; path: string; output: string }>
  /** fase pagine (G2): il SVG di una spec Vega-Lite (difese di charts.ts, lato daemon) */
  renderChartSpec(spec: string): Promise<{ svg: string }>
  libraryRestoreVersion(id: string, version: number): Promise<{ ok: boolean; version: number }>
  libraryStats(): Promise<{ bytes: number; warn: boolean; warnBytes: number }>
  // daemon all'accesso — fase rilascio (A3): nell'app impacchettata è
  // SMAppService; requiresApproval dice che macOS aspetta il via dell'utente
  // in Impostazioni › Elementi login (il bottone le apre)
  getLaunchAtLogin(): Promise<{ enabled: boolean; requiresApproval: boolean; mechanism: 'agentService' | 'plist' }>
  setLaunchAtLogin(enabled: boolean): Promise<void>
  openLoginItemsSettings(): Promise<{ opened: boolean }>
  /** fase use-app (U4): apre Privacy → Accessibilità dalle Impostazioni di sistema */
  openAccessibilitySettings(): Promise<{ opened: boolean }>
  // fase rilascio (A7): stato di docker per la UI (installato? avviato?)
  boxDockerStatus(): Promise<{ installed: boolean; running: boolean; path: string; testPrefixInvalid: boolean }>
  boxDockerRetry(): Promise<{ installed: boolean; running: boolean; path: string; testPrefixInvalid: boolean }>
  // fase box-container (BX3): «Spazio su disco» nelle Impostazioni
  boxDiskSpace(): Promise<DiskSpaceInfo>
  boxImageRemove(): Promise<{ ok: boolean; error?: string }>
  boxBoxFilesRemove(): Promise<{ ok: boolean; error?: string }>
  /** U4: freedBytes = spazio libero del disco DOPO meno PRIMA (null se non misurabile). */
  boxSpacePrune(): Promise<{ ok: boolean; error?: string; freedBytes?: number | null }>
  /** CC2 (fase computer-card): lo stato del box (la RPC rilegge e risponde). */
  boxRuntime(): Promise<BoxRuntime>
  /** Restore the bots' network; `consented` names the other containers the person agreed to stop. */
  boxNetworkRepair(consented?: string[]): Promise<{ ok: boolean }>
  memoryModelRemove(): Promise<{ freedBytes: number }>
  // fase box-container (BX4): il motore del computer dei bot
  boxEngineStatus(): Promise<EngineStatusInfo>
  boxEngineSet(engine: string): Promise<EngineStatusInfo>
  boxEngineStart(): Promise<{ ok: boolean; error?: string }>
  boxEngineKernelInstall(): Promise<{ ok: boolean; error?: string }>
  // OB1 (fase onboarding-b): la preparazione del computer del bot
  boxSetupState(): Promise<BoxSetupState | null>
  /** OBD2: il piano — i passi che la preparazione farà (il consenso elenca solo quelli) */
  boxSetupPlan(): Promise<{ steps: BoxSetupRowId[] }>
  boxSetupStart(): Promise<BoxSetupState | null>
  /** MB3 (fase modalita-box): la scelta dell'utente — scrive sandbox.mode E sandbox.modeSet */
  boxModeSet(mode: 'box' | 'host'): Promise<{ mode: string; modeSet: boolean }>
  boxSetupCancel(): Promise<BoxSetupState | null>
  boxSetupRetry(): Promise<BoxSetupState | null>
  boxSetupOpenInstaller(): Promise<BoxSetupState | null>
  /** OB5: «Disinstalla lo strumento di Apple» (guardia sullo script, osascript col comando FISSO) */
  boxEngineUninstall(): Promise<{ ok: boolean; error?: string }>
  // fase rilascio (A8): l'aggiornamento (main process).
  // RP3 (fase rilascio di prova): lo stato porta il canale ('stable'|'beta')
  // e l'interruttore delle Impostazioni lo cambia (effetto immediato)
  updaterStatus(): Promise<{ current: string; canUpdate: boolean; channel: UpdateChannel; needsMove: boolean }>
  updaterCheck(): Promise<{ current: string; available: boolean; version: string | null; error?: string; needsMove?: boolean }>
  setUpdaterChannel(channel: UpdateChannel): Promise<unknown>
  /**
   * RV1 (fase beta.2): ripropone lo spostamento in Applicazioni (lo stesso
   * flusso dell'avvio: dialoghi nativi, daemon fermato prima di sostituire).
   * 'moved' = Electron ha già riavviato l'app dalla nuova posizione.
   */
  moveToApplications(): Promise<{ outcome: 'moved' | 'declined' | 'not-moved' | 'daemon-not-stopped' | 'still-running' }>
  // fase rilascio (A8): la riga del rinnovo da Homun 2 (una volta)
  legacyHomun2(): Promise<{ dir: string } | null>
  legacyHomun2Dismiss(): Promise<{ ok: boolean }>
  revealInFinder(dir: string): Promise<{ ok: boolean }>
  /**
   * W2 (fase avvio-finestra): lo stato del caricamento mentre il daemon si
   * avvia — restartingForUpdate true solo durante il riavvio per
   * aggiornamento («Aggiorno il motore alla versione nuova…»).
   */
  bootStatus(): Promise<{ connected: boolean; restartingForUpdate: boolean }>
  /** W2: il bottone «Riprova» — rifà la connessione (e avvia il daemon se non c'è). */
  bootRetry(): Promise<{ ok: boolean; restarted: boolean }>
  /**
   * P1 (fase primo-avvio): dice al main che React ha montato. `framed` true
   * quando è passato il primo frame dopo il mount; false quando la pagina era
   * nascosta (finestra coperta o mai mostrata) e il segnale è partito lo stesso.
   */
  firstPaint(framed: boolean): Promise<{ ok: true }>
  /**
   * BR4 (fase barra-ritocchi): il nome completo dell'account dell'utente
   * (quello che il Mac mostra), letto dal main una volta all'avvio. Stringa
   * vuota quando non si è potuto leggere: la barra mostra solo il cerchio.
   */
  accountName(): Promise<{ name: string }>
  /** W3: SOLO sonde (SANDBOT_TEST_USER_DATA) — emette l'activate vero, come il clic sul Dock. */
  testEmitActivate(): Promise<{ ok: boolean }>
  /** U6 (fase mcp-ui): il ⌘Q di prova delle sonde (app.quit() VERA) */
  testEmitQuit(): Promise<{ ok: boolean }>
  // fase 17a: il renderer avvisa che la lingua dell'interfaccia è cambiata
  // (il main ricostruisce tray e notifiche nella lingua attiva)
  bootLanguage(): Promise<import('../ui-language').UiLanguageSetting | null>
  uiLanguageChanged(lang: 'it' | 'en'): Promise<void>
  // evento push
  onEvent(cb: (e: SandbotEvent) => void): () => void
}
