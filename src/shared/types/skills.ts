// Tipi condivisi — skills. Riesportati da src/shared/types.ts.

// ---- fase skill: la libreria unica (S2) ----

/** Da dove arriva una skill della libreria. */
export type SkillSourceKind = 'user' | 'bot' | 'github' | 'migrated' | 'app'

/** L'origine di una skill importata da GitHub (S6). */
export interface SkillOrigin {
  repo: string
  commit: string
  path: string
  /** fase skill · catalogo (K3): l'id della voce del catalogo da cui viene */
  catalogId?: string
}

/** I metadati di Homun di una skill (NON stanno in SKILL.md: setting `skills.library`). */
export interface SkillLibraryEntry {
  /** id dei bot che la usano ('*' = tutti) */
  enabledFor: string[]
  /**
   * V5 (fase stato-vivo): l'interruttore Attivo della voce — DISTINTO dagli
   * enabledFor per bot: false = la skill non entra nel prompt di NESSUN bot.
   * Assente = accesa (le voci di prima della fase restano accese).
   */
  enabled?: boolean
  source: SkillSourceKind
  createdBy?: string
  origin?: SkillOrigin
  /** K4 (fase skill · catalogo): le note per Homun — il motore le mette in coda alla skill per il modello */
  homunNotes?: string
  /** K5: 'user' = solo con /nome (fuori dal prompt, rifiutata dal tool skill) */
  invocation?: 'user'
  /** PL6 (fase plugin): l'app da cui arriva l'import (Cursor, Codex, ZCode, Claude Code) */
  importedFromApp?: string
  /** PL6: la skill è un COLLEGAMENTO in sola lettura alla cartella originale */
  linkedPath?: string
  createdAt: number
  updatedAt: number
}

export type SkillLibrarySettings = Record<string, SkillLibraryEntry>

/** Una voce dell'elenco della finestra «Skill» (senza il corpo). */
export interface SkillLibraryItem {
  name: string
  folder: string
  description: string
  enabledFor: string[]
  /** V5 (fase stato-vivo): l'interruttore Attivo della voce (assente = accesa) */
  enabled?: boolean
  source: SkillSourceKind
  createdBy?: string
  origin?: SkillOrigin
  createdAt: number
  updatedAt: number
  files: string[]
  valid: boolean
  /** K4: importata da GitHub e poi modificata dall'utente — resta di terzi */
  importedModified?: boolean
  /** K4 (fase skill · catalogo): le note per Homun, in sola lettura nella finestra */
  homunNotes?: string
  /** K5: la voce di libreria dice «solo con /» */
  invocation?: 'user'
  /** K5: si usa solo con /nome (disable-model-invocation nel frontmatter o invocation 'user') */
  userOnly?: boolean
  /** PL6 (fase plugin): l'app da cui arriva l'import */
  importedFromApp?: string
  /** PL6: collegamento in sola lettura alla cartella originale */
  linkedPath?: string
  issues: Array<{ english: string; uiId: string; values?: Record<string, string | number> }>
}

/** PL6 (fase plugin): una skill trovata nelle altre app (Cursor, Codex, ZCode, Claude Code). */
export interface SkillTransferPreview {
  name: string
  source: string
  destination: string
  files: Array<{ path: string; text: string }>
  digest: string
}

export interface SkillImportRowRpc {
  name: string
  description: string
  sources: string[]
  paths: Record<string, string>
  valid: boolean
  issues: Array<{ english: string; uiId: string }>
  files: string[]
  existing: boolean
}

/** L'anteprima di una skill trovata in un repository GitHub (S6.3). */
export interface SkillGithubPreviewItem {
  /** il nome nel frontmatter (validato S1) */
  name: string
  description: string
  /** percorso della cartella della skill nel repository */
  path: string
  fileCount: number
  license?: string
  valid: boolean
  issues: Array<{ english: string; uiId: string; values?: Record<string, string | number> }>
}

export interface SkillGithubPreview {
  repo: string
  commit: string
  skills: SkillGithubPreviewItem[]
}

/** La differenza fra la skill installata e quella del repository (S6.5). */
export interface SkillGithubUpdatePreview {
  repo: string
  oldCommit: string
  newCommit: string
  added: string[]
  removed: string[]
  changed: string[]
  skill: SkillGithubPreviewItem
}

/** Una versione precedente di SKILL.md (S5). */
export interface SkillVersion {
  file: string
  ts: number
  origin: string
  by?: string
}

// ---- fase skill · catalogo (K3): l'anteprima di una voce del catalogo curato ----

/**
 * L'anteprima di una voce del catalogo, scaricata al COMMIT FISSATO: i file
 * che entreranno (esclusioni applicate), la fonte, la licenza e le note per
 * Homun. Lo staging resta nel daemon (id opaco), come l'import da GitHub.
 */
export interface SkillCatalogPreview {
  /** l'id della voce (= il nome della cartella) */
  id: string
  /** il name e la description dello SKILL.md scaricato */
  name: string
  description: string
  repo: string
  commit: string
  path: string
  license: string
  /** i file che entreranno, relativi alla cartella della skill (SKILL.md e LICENSE* sempre) */
  files: string[]
  homunNotes: string
  invocation?: 'user'
  /** la skill scaricata rispetta il formato (altrimenti «Aggiungi» è spento col motivo) */
  valid: boolean
  issues: Array<{ english: string; uiId: string; values?: Record<string, string | number> }>
}

/** Le skill dei plugin per la finestra «Skill» (sola lettura). */
export interface PluginSkillGroup {
  plugin: string
  /** i bot per cui il plugin è abilitato ('*' = tutti) */
  enabledFor: string[]
  skills: Array<{ name: string; description: string }>
}
