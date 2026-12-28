/** The last provider request, including cached input. No conversation totals. */
export function contextUsage(used?: number | null, limit?: number | null) {
  if (typeof used !== 'number' || typeof limit !== 'number' ||
      !Number.isSafeInteger(used) || !Number.isSafeInteger(limit) || used < 0 || limit <= 0) return null
  const percent = used >= limit ? 100 : used === 0 ? 0 : Math.min(99, Math.max(1, Math.round(used / limit * 100)))
  return { used, limit, percent, remainingPercent: 100 - percent }
}

export function requestInput(usage?: { input: number; cacheRead?: number; cacheWrite?: number }) {
  if (!usage) return null
  const counts = [usage.input, usage.cacheRead ?? 0, usage.cacheWrite ?? 0]
  if (!counts.every(n => Number.isSafeInteger(n) && n >= 0)) return null
  const total = counts.reduce((a, b) => a + b, 0)
  return total && Number.isSafeInteger(total) ? total : null
}

/** The chat a count belongs to: the private one of a bot, its part in a team, or the one with it beside that team. */
export const contextKey = (e: { agentId: string; groupId?: number; direct?: boolean }): string =>
  e.groupId === undefined ? e.agentId : `${e.direct ? 'beside' : 'team'}:${e.groupId}:${e.agentId}`
