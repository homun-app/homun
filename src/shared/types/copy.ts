/** What a copy of the whole Homun holds. Counts only: contents stay in the folder. */
export type CopyMade = { folder: string; bots: number; notes: number; routines: number; squads: number; documents: number; skipped: number }
export type CopySeen = { digest: string; createdAt: string; existing: boolean; names: string[]; notes: number; routines: number; squads: number; documents: number }
