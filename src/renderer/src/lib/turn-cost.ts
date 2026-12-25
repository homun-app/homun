import type { ModelUsageRow, TranscriptEntry } from '../../../shared/types'

export interface TurnCost { usd: number | null; partial: boolean; tokens: number }

const opens = (e: TranscriptEntry): boolean => e.kind === 'message' && e.role === 'user' && e.meta?.revisionOf == null

/** The time window of the job that produced a final answer: from its request to just before the next one. */
export function turnWindow(entries: readonly TranscriptEntry[], entryId: number): [number, number | undefined] | null {
  const at = entries.findIndex(e => e.id === entryId)
  if (at < 0 || !entries[at]!.meta?.final) return null
  const start = entries.slice(0, at).findLast(opens)
  const next = entries.slice(at + 1).find(opens)
  return start ? [start.createdAt, next ? next.createdAt - 1 : undefined] : null
}

/** What this bot spent, from usage rows grouped by bot. An unknown price stays unknown. */
export function turnCost(rows: readonly ModelUsageRow[], agentId: string): TurnCost | null {
  const row = rows.find(r => r.agentId === agentId)
  if (!row) return null
  return { usd: row.costUsd, partial: row.costPartial, tokens: row.input + row.output + row.cacheRead + row.cacheWrite }
}
