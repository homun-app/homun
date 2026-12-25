// Tipi condivisi — memory. Riesportati da src/shared/types.ts.

// ---- memoria e skill (fase 4) ----

/**
 * Fase memoria-engramma (M6): una nota della memoria come la vede la sezione
 * Memoria — dal motore Engramma (cella bot-<id> = owner 'bot', cella
 * utente = owner 'user'). Le date sono RFC 3339 come le dà il motore.
 */
export interface MemoryNoteInfo {
  /** ULID completo */
  id: string
  /** le ultime 8 cifre: l'id che il bot vede in recall_memory */
  shortId: string
  owner: 'bot' | 'user'
  /** il bot e l'entry della conversazione da cui viene (source homun:chat/<bot>/<entry>) */
  agentId: string | null
  entryId: number | null
  body: string
  tier: 'core' | 'log'
  /** stated | inferred | external */
  confidence: string
  /** active | quarantined (in attesa di conferma) */
  status: string
  source: string
  validFrom: string | null
  validTo: string | null
  createdAt: string
  updatedAt: string
  version: number
}

/** Una versione dello storico di una nota (lo stato PRIMA dell'operazione registrata). */
export interface MemoryVersionInfo {
  version: number
  note: MemoryNoteInfo
}

/** Il dettaglio di una nota: la nota (assente per una lapide) e lo storico. */
export interface MemoryNoteDetail {
  state: 'active' | 'quarantined' | 'deleted'
  note: MemoryNoteInfo | null
  history: MemoryVersionInfo[]
}

/** La spiegazione di un richiamo (explain del motore, senza contenuti nuovi). */
export interface MemoryHitExplain {
  lists?: string[]
  matchedTerms?: string[]
  bm25Rank?: number
  semanticRank?: number
  graphRank?: number
  cosine?: number
  support?: string
  via?: string
  graph?: { weight: number; off?: string; gap?: number; agreement?: boolean }
  fusedScore?: number
}

/** Un risultato della ricerca della sezione Memoria (stesso motore del bot). */
export interface MemorySearchHitInfo {
  id: string
  shortId: string
  owner: 'bot' | 'user'
  body: string
  tier: 'core' | 'log'
  score: number
  support: string | null
  updatedAt: string
  explain?: MemoryHitExplain
}

/** Lo stato della memoria per l'interfaccia: motore, modello, conteggi. */
export interface MemoryBackupStatus {
  date: string
  schema: number
  state: 'registry' | 'unknown' | 'incomplete'
}

export interface MemoryOverview {
  backups?: MemoryBackupStatus[] | null
  /**
 * Lo stato del motore per l'interfaccia. `reason` è un CODICE del catalogo:
 * 'space' (fase memoria-engramma v0.6.19, E1) dice che non c'è lo spazio
 * per copiare le celle prima di aggiornarle, e `neededBytes` quanti byte mancano;
 * 'schema-too-new' (E3) che una cella è stata aggiornata da un Engramma più
 * recente del motore: la memoria non si tocca, l'utente aggiorna Homun.
 */
engine: { available: boolean; reason?: 'module' | 'open' | 'closed' | 'space' | 'schema-too-new' | 'migration-required'; error?: string; version?: string; neededBytes?: number }
  model: { present: boolean; id?: string; bytes?: number; pulling: boolean }
  counts: { own: number; shared: number; pending: number; deleted: number }
  /** l'indicizzazione iniziale delle conversazioni è fatta? */
  storyIndexed: boolean
}

/** L'esito di «Dimentica per sempre» (purge): scrubbed false = qualcosa trattiene ancora byte. */
export interface MemoryPurgeResult {
  forgotten: number
  scrubbed: boolean
  pending: string[]
  /** le viste non raggiunte (nessun contenuto di note) */
  views: Array<{ viewId: string | null; root: string; reason: string }>
}
