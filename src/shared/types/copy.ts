/** What a copy of the whole Homun holds: counts, plus the shared notes the person reviews before opening. */
export type CopyMade = { folder: string; bots: number; notes: number; routines: number; squads: number; documents: number; skipped: number }
export type CopySeen = { digest: string; createdAt: string; existing: boolean; names: string[]; shared: string[]; notes: number; routines: number; squads: number; documents: number }
/** `waiting`: notes that need a confirmation in Memory before any assistant uses them. */
export type CopyOpened = { status: 'created' | 'existing'; waiting: number }
