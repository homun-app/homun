/** What one bot spent on one work, from its recorded calls. */
export interface WorkCostRow {
  work: string
  agentId: string | null
  /** null when no call has a known price */
  usd: number | null
  tokens: number
  calls: number
  priced: number
  /** calls whose usage the provider never reported */
  uncounted: number
}

/** `running` lists the works that still have turns to do. */
export interface WorkCosts { rows: WorkCostRow[]; running: string[] }

export interface WorkCost { usd: number | null; tokens: number; partial: boolean }

export const teamWork = (group: number, root: number): string => `team:${group}:${root}`

/** The mark every row, card and job of a team's work carries, helpers, tasks and resumed turns included. */
export const bornInTeam = (mark: { squadId?: unknown; workKey?: unknown } | null | undefined, group: number): boolean =>
  mark?.squadId === group || (typeof mark?.workKey === 'string' && mark.workKey.startsWith(`team:${group}:`))

/** The bot that opened the work sees all of it, a bot that helped sees its own part. */
export function workCost(rows: readonly WorkCostRow[], work: string, agentId?: string): WorkCost | null {
  const whole = agentId === undefined || work.slice(work.indexOf(':') + 1) === agentId
  const mine = rows.filter(r => r.work === work && (whole || r.agentId === agentId))
  if (!mine.length) return null
  const sum = (pick: (r: WorkCostRow) => number): number => mine.reduce((n, r) => n + pick(r), 0)
  const usd = mine.some(r => r.usd !== null) ? sum(r => r.usd ?? 0) : null
  return { usd, tokens: sum(r => r.tokens), partial: usd === null ? sum(r => r.uncounted) > 0 : sum(r => r.priced) < sum(r => r.calls) }
}
