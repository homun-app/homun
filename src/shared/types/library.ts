// Tipi condivisi — library. Riesportati da src/shared/types.ts.

// ---- libreria (fase 14, punti 1-5) ----

/** Una voce della libreria come la vede la UI. */
export interface LibraryItemInfo {
  id: string
  kind: 'document' | 'chart' | 'file'
  title: string
  authorAgentId: string
  createdAt: number
  updatedAt: number
  pinned: boolean
  tainted: boolean
  currentVersion: number
  chartKind?: 'vega-lite' | 'mermaid' | null
  fileName?: string | null
  fileSize?: number | null
  fileMime?: string | null
  hasTotp?: boolean
  /**
   * B4 (fase b20-bug): archiviata dall'utente — fuori dalla vista normale,
   * dentro il filtro «Archiviati». Assente (record o chiamante vecchio) =
   * non archiviata.
   */
  archived?: boolean
  /** A bot created or changed it and the person has not opened the latest version yet */
  isNew?: boolean
}

/** Il contenuto di una voce (documento: markdown della versione; grafico: sorgente; file: base64 per le immagini). */
export interface PageMarks {
  note: string
  checks: Record<string, boolean>
}

export interface LibraryContentInfo {
  kind: 'document' | 'chart' | 'file'
  /** document: il markdown; chart: spec/diagramma; file: null (si usa fileData) */
  content: string | null
  /** chart vega-lite: l'SVG generato dal daemon */
  svg: string | null
  /** file: contenuto base64 quando è un'immagine png/jpg/svg (altrimenti null) */
  fileBase64: string | null
  fileMime: string | null
  versions: number[]
  authorName: string
}

/** Una voce del vault come la vede la UI (mai i valori). */
export interface VaultItemInfoUi {
  kind: 'secret' | 'login' | 'contact'
  /** U8: la CHIAVE con cui la UI elimina/modifica (secret: nome; login/contact: id) */
  key: string
  label: string
  origins?: string[]
  hasTotp?: boolean
  createdAt: number
  /** campi in più che il daemon manda da sempre (diagnosi): l'id del vault, il nome grezzo */
  id?: string
  name?: string
}

/** Una concessione "Sempre per questo sito" di fill_credential, revocabile. */
export interface FillGrantInfo {
  id: number
  loginId: string
  label: string
  origin: string
  /** the only bot it holds for; null: every bot */
  agentId: string | null
  createdAt: number
}
