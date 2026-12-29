// Tipi condivisi — connectors. Riesportati da src/shared/types.ts.

import type { Localized } from './messages'
import type { AppConnectFailureInfo, AppConnectPhase, AppConnectFailReason } from '../app-connect'

// ---- connettori del catalogo (fase 5: "Connetti app") ----

export type ConnectorStatusInfo = 'not_connected' | 'connected' | 'needs_auth' | 'error'

export interface ConnectorToolInfoShared {
  name: string
  description: string
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; openWorldHint?: boolean }
  /** the names of its arguments: a trigger finds where the filter goes */
  inputNames?: string[]
}

/** Un connettore del catalogo come lo vede la UI (catalogo + stato + tool). */
export interface ConnectorInfo {
  id: string
  name: string
  logo: string
  mcpUrl: string
  clientRegistration: 'dynamic' | 'static'
  scopes?: string[]
  docsUrl: string
  notes: string
  /** fase 16c (C4): la categoria per i filtri della finestra Collega app */
  category?: ConnectorCategory
  /** fase 16c (C4): mezza riga localizzata sotto il nome (per esempio «Pagine e database») */
  tagline?: Localized
  /** fase Composio OAuth (C1/C6): la voce è un «gateway» di app (dentro si collegano altre app) */
  gateway?: boolean
  state: {
    status: ConnectorStatusInfo
    error?: string
    disabledTools: string[]
    instructions: string
  }
  tools: ConnectorToolInfoShared[]
  hasStaticCredentials?: boolean
}

// ---- fase app: Composio con la chiave dell'utente (A2–A5) ----

/** La definizione di uno strumento come la costruisce il daemon (stessa forma dei ToolDef del loop). */
export interface ToolDefLike {
  name: string
  description: string
  parameters: Record<string, unknown>
}

/** A3: le curate vincono — id della curata → slug del toolkit Composio (tabella in codice). */
export const CURATED_COMPOSIO_SLUGS: Record<string, string> = {
  gmail: 'gmail',
  gcalendar: 'googlecalendar',
  gdrive: 'googledrive',
  notion: 'notion',
  linear: 'linear',
  stripe: 'stripe',
  sentry: 'sentry',
  cloudflare: 'cloudflare'
}

/** Un toolkit Composio collegato (A4): ACTIVE o «da ricollegare». */
export interface ComposioConnectedApp {
  slug: string
  name: string
  status: 'ACTIVE' | 'RECONNECT'
  accountId: string | null
  toolsCount: number
  /** per quali bot è abilitato il toolkit (['*'] = tutti, predefinito) */
  enabledFor: string[]
  /** R4 (ritocchi): le azioni del toolkit per la tabella del dettaglio (nome nella lingua della UI) */
  tools: Array<{ slug: string; name: string }>
}

/** A2: lo stato di Composio per la UI (mai la chiave: solo hasKey e le ultime 4). */
export interface ComposioStatusInfo {
  active: boolean
  hasKey: boolean
  keyHint: string | null
  /** il collegamento in attesa del login nel browser (Annulla = composioDisconnect) */
  pending: { slug: string; name: string; since: number } | null
  connected: ComposioConnectedApp[]
  /** V5 (fase stato-vivo): i toolkit SPENTI dall'interruttore Attivo (l'account resta collegato) */
  disabled?: string[]
}

// fase catalogo app (P7): le righe del catalogo Composio per la UI stavano
// qui (A3) — ora l'elenco è il file CURATO nel repo (shared/app-catalog) e
// non serve una RPC che lo scarichi; il bot continua a usare il metodo
// catalog() del manager (tipo ComposioCatalogRowRpc lì dove serve).

// ---- fase Composio OAuth (C5): le app collegate DENTRO il server Composio ----

/** Un account collegato di un'app del gateway (CA1). */
export interface ComposioGatewayAccountInfo {
  accountId: string | null
  alias?: string
  email?: string
  status: 'ACTIVE' | 'RECONNECT' | 'FAILED'
  isDefault?: boolean
}

/** Un'app collegata tramite il server Composio (login C1, non la chiave di progetto). */
export interface ComposioGatewayAppInfo {
  slug: string
  name: string
  status: 'ACTIVE' | 'RECONNECT' | 'FAILED'
  accountId: string | null
  /** V8 (prova vera): l'email dell'account quando `list` la dà (user_info.email) */
  email?: string
  /** CA1 (fase composio-account): TUTTI gli account dell'app, per la finestra App */
  accounts?: ComposioGatewayAccountInfo[]
}

/** Lo stato del gateway Composio per la UI (mai link, mai token). */
export interface ComposioGatewayStatusInfo {
  /** il server Composio è collegato con il login */
  active: boolean
  connected: ComposioGatewayAppInfo[]
  /** il collegamento in attesa del login nel browser (Annulla = cancel) */
  pending: { slug: string; name: string; since: number; failed?: boolean } | null
  /**
   * B3 (fase b20-bug): l'esito negativo dell'ultima prova di «Connetti» in un
   * passo (null = nessuno). Sta qui perché la riga rilegge questo stato
   * mentre un flusso è in corso: i flussi che continuano in background (il
   * login di Composio, il connettore diretto) dicono da qui come sono finiti.
   * Un vecchio daemon non lo manda (undefined): vale come nessuno.
   */
  appConnect?: AppConnectFailureInfo | null
}

/**
 * B3 (fase b20-bug): la risposta di apps:connect — OGNI esito è leggibile.
 * `started` true: il collegamento è avviato (la pagina di login è aperta nel
 * browser di sistema) e la riga aspetta. `started` false: non è partito, e
 * c'è il motivo — `conflict` (la chiave di progetto è attiva), `reason`
 * 'unknown-app', oppure `reason` e `error` (il motivo in parole, già nella
 * lingua dell'interfaccia; `detail` è il dettaglio tecnico ripulito, se c'è).
 */
export interface AppsConnectResult {
  started: boolean
  phase?: AppConnectPhase
  conflict?: 'composio-key'
  reason?: 'unknown-app' | AppConnectFailReason
  error?: string
  detail?: string
  /** il clic ha sostituito l'intenzione di quest'altra riga (login di Composio già in corso) */
  replaces?: string
}

// ---- fase 15 (S5): stato dei provider di ricerca web (RPC websearch:status) ----

/** Lo stato di un provider: disponibile, in raffreddamento fino a (epoch ms) o con ultimo errore. */
export interface WebSearchProviderStatusRpc {
  name: 'you' | 'exa' | 'tavily' | 'ollama'
  label: string
  cooldownUntil?: number
  lastError?: { kind: string; status?: number; at: number }
}

export interface WebSearchStatusRpc {
  /** il setting webSearch.keyless (interruttore delle Impostazioni) */
  keyless: boolean
  /** true se c'è un provider con chiave configurato (Ollama) */
  keyedConfigured: boolean
  providers: WebSearchProviderStatusRpc[]
}

// ---- fase 16c: attività globale (C5) e ricerca del registro (C4) ----

/** Fase 16c (C5): il motivo di un fallimento, in CODICE — la UI lo traduce, mai il testo grezzo del provider. */
export type ActivityFailReason = 'credit' | 'not-responding' | 'rate-limit' | 'cancelled' | 'unverified' | 'other'

/** Fase 16c (C5): i dati grezzi di activity:global (l'ordine e i filtri li fa la funzione pura del renderer). */
export interface GlobalActivityData {
  tasks: Array<{
    id: number
    agentId: string
    title: string
    status: 'working' | 'needs_input' | 'done' | 'failed' | 'cancelled'
    automatic: 0 | 1
    createdAt: number
    updatedAt: number
    summary: string | null
  }>
  runs: Array<{
    id: number
    routineId: number
    agentId: string
    title: string
    startedAt: number
    endedAt: number | null
    outcome: 'ok' | 'failed' | 'cancelled' | 'input_requested'
    reason: ActivityFailReason | null
  }>
  /** i bot che aspettano te (approvazione o card in sospeso): i loro id */
  waiting: string[]
  /** the latest rows of every chat, without what the tools answered: only when asked for */
  requests?: import('./messages').TranscriptEntry[]
  /** the same for the chats of the teams */
  teams?: Array<{ id: number; name: string; coordinatorId: string | null; busy: boolean; messages: Array<{ id: number; own: boolean; text: string; at: number }> }>
}

/** Fase 16c (C4): una riga «dal registro» della ricerca in Collega app. */
export interface AppsRegistryResult {
  id: string
  name: string
  trustKind: 'verified-domain' | 'github-account' | 'unverified'
  description: string
  /** come gira: remote-oauth | remote-key | box-npm | not-installable */
  runtime: string
}

/** Fase 16c (C4): la categoria di un connettore del catalogo (i filtri della finestra Collega app). */
export type ConnectorCategory = 'mail-calendar' | 'documents' | 'development' | 'communication'
