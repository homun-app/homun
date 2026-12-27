// Tipi condivisi — models. Riesportati da src/shared/types.ts.

// ---- Provider / modelli personalizzati ----
export type ProviderKind =
  | 'ollama'
  | 'lmstudio'
  | 'homun-local'
  | 'openai-compatible'
  | 'openai'
  | 'anthropic'
  | 'mistral'
  | 'openrouter'
  | 'zai'
  | 'xai'
  | 'deepseek'
  | 'groq'
  | 'custom'

export interface ProviderConfig {
  id: string
  name: string
  kind: ProviderKind
  baseUrl: string
  apiKey: string
  enabled: boolean
  discovered?: boolean
}

/**
 * Fase 16c (C1): envelope cifrato della chiave API di un provider — a riposo
 * nel setting 'providers' c'è SOLO questo, mai il chiaro.
 */
export interface SealedKey {
  sandVault: 1
  data: string
}

/**
 * Fase 16c (C1): un provider come lo vede il RENDERER: `apiKey` sempre vuota,
 * `hasKey` dice se c'è una chiave e `keyHint` ne mostra gli ultimi 4 caratteri
 * («…a1b2»). Nessuna RPC restituisce mai la chiave intera.
 */
export type ProviderPublic = Omit<ProviderConfig, 'apiKey'> & {
  apiKey: ''
  hasKey: boolean
  keyHint?: string
}

/**
 * Fase 16c (C1): il salvataggio di un provider — `apiKey` vuota o assente
 * CONSERVA la chiave esistente; una chiave nuova la sostituisce; `clearKey`
 * la toglie.
 */
export type ProviderSaveInput = Omit<ProviderConfig, 'apiKey'> & {
  apiKey?: string
  clearKey?: boolean
}

/** Fase 16c (C3.4): l'esito di providers:probe — error è un CODICE leggibile, mai la chiave. */
export interface ProviderProbeResult {
  ok: boolean
  /** gli id dei modelli visti (solo quando ok) */
  models?: string[]
  /** 'invalid-key' | 'unreachable' | 'error' (solo quando !ok) */
  error?: string
}

/** Fase 16c (C3.3): il modello principale («il cervello dei bot»). Setting models.main. */
/**
 * Fase locale (L4): lo stato del modello integrato che la scheda Impostazioni
 * polla (niente eventi push): non-installato / download (byte) / pronto /
 * in esecuzione, con i dati del modello, l'idoneità della macchina e lo
 * stato del processo affiancato.
 * Fase locale correzioni (LC2): il .part senza download attivo è paused
 * (Riprendi col Range / Ricomincia cancellando il .part); error è l'ultimo
 * tentativo fallito, col messaggio nella lingua dell'utente.
 */
export interface LocalModelStatusRpc {
  state: 'not-installed' | 'downloading' | 'paused' | 'error' | 'ready' | 'running'
  progress?: { bytes: number; total: number }
  /** solo con state 'error': il messaggio dell'ultimo tentativo fallito */
  error?: string
  model: {
    id: string
    label: string
    sizeGb: number
    license: string
    source: string
    ramUseGb: number
    minRamGb: number
  }
  eligibility: { status: 'ok' | 'discouraged' | 'unsupported' | 'no-space'; neededGb?: number; freeGb?: number }
  server: { running: boolean; port: number | null; startedAt: number | null; lastError: string | null }
}

export interface MainModel {
  providerId: string
  model: string
  thinking?: ThinkingSetting | null
}

/**
 * Fase 18b (H3): il livello di ragionamento. 'default' = il comportamento
 * della 18a (nessuna opzione reasoning); 'off' è un livello valido di pi-ai.
 * In thinkingLevels di un modello NON compare mai 'default': è sempre disponibile.
 */
export type ThinkingSetting = 'default' | 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'

/**
 * Fase 18b (H5.1): una voce dell'elenco modelli — catalogo pi-ai, elenco vivo
 * del provider o entrambi. I campi sono OBBLIGATORI (null = sconosciuto).
 */
export interface ModelInfo {
  id: string
  label?: string
  /** da dove arriva la voce: catalogo pi-ai, elenco vivo del provider, entrambi */
  source: 'catalog' | 'live' | 'both'
  /** finestra di contesto in token (undefined = sconosciuta) */
  contextWindow?: number
  /** il modello ci vede (immagini)? null = sconosciuto */
  vision: boolean | null
  /** il modello usa i tool? null = sconosciuto */
  tools: boolean | null
  /** livelli di ragionamento controllabili ([] = non controllabile da noi) */
  thinkingLevels: ThinkingSetting[]
  /** prezzo in dollari per milione di token (null = sconosciuto/locale) */
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number } | null
  costSource: 'catalog' | 'custom' | null
  /** provider tutto locale (ollama, lmstudio…): costo nullo per definizione */
  local: boolean
}

/**
 * Fase 18b (H1.3): prezzo personalizzato di un modello, in DOLLARI PER
 * MILIONE DI TOKEN — la stessa unità del catalogo pi-ai (ModelCostRates:
 * "Input cost in USD per million tokens").
 */
export interface ModelPrice {
  input: number
  output: number
  cacheRead?: number
  cacheWrite?: number
}

/** Setting providers.modelPrices: Record<providerId, Record<modelId, prezzo>>. */
export type ModelPriceMap = Record<string, Record<string, ModelPrice>>

/**
 * Fase 18b (H1.2 → K3): le capacità di UN modello, come le vede il daemon.
 * Vive in shared perché la RPC models:capabilities la restituisce alla UI
 * (il tipo dell'adattatore pi-ai re-esporta questo). Senza prezzo
 * personalizzato: `cost`/`costSource` parlano solo del catalogo.
 */
export interface ModelCapabilities {
  contextWindow: number
  /** il modello ci vede? null = sconosciuta (sintetico senza cache Ollama) */
  vision: boolean | null
  reasoning: boolean
  /** il modello usa i tool? null = sconosciuto */
  tools: boolean | null
  /** livelli di ragionamento controllabili ([] = non controllabile da noi) */
  thinkingLevels: ThinkingSetting[]
  /** prezzo $/1M token (null = sconosciuto o locale) */
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number } | null
  costSource: 'catalog' | 'custom' | null
  fromCatalog: boolean
}

/** Fase 18b (H2.1): un anello della catena delle riserve. */
export interface FallbackRoute {
  providerId: string
  model: string
}

/** The distinct jobs of a period, and the calls that belong to none. */
export interface UsageWorkCount {
  works: number
  callsOutside: number
}

/** Fase 18b (H6.1): una riga aggregata di usage:summary. */
export interface ModelUsageRow {
  calls: number
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  /** null solo se TUTTE le righe del gruppo hanno costo null */
  costUsd: number | null
  /** true se ALCUNE righe del gruppo hanno costo e altre no */
  costPartial: boolean
  /** chiave del gruppo: valorizzata secondo groupBy (stringa vuota se non è la chiave) */
  providerId: string
  providerKind: string
  model: string
  source: string
  /** solo groupBy 'agent': null per le chiamate senza bot (etichetta «Sistema») */
  agentId: string | null
  agentName: string | null
}
