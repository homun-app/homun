/** What a copy of the whole Homun holds: counts, plus the shared notes the person reviews before opening. */
export type CopyMade = { folder: string; bots: number; notes: number; routines: number; squads: number; documents: number; messages: number
  /** null: the bots' computer could not be read, and the copy says so. */
  files: number | null; skipped: number }
export type CopySeen = { digest: string; createdAt: string; existing: boolean; names: string[]; shared: string[]; notes: number; routines: number; squads: number; documents: number; messages: number; files: number }
/** `waiting`: notes that need a confirmation in Memory before any assistant uses them. */
export type CopyOpened = { status: 'created' | 'existing'; waiting: number
  /** The files are safe here and reach the bots' computer when it is on. */
  filesLater?: true }
