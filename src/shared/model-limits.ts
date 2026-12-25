/** Per connection, not per bot. Keep model IDs containing slashes or dots distinct. */
export const limitsPrefix = 'model.limits.'
export const limitsKey = (provider: string, model: string) => limitsPrefix + JSON.stringify([provider, model])

export interface ModelLimits {
  contextWindow?: number
  maxTokens?: number
}

export function validLimits(value: unknown): value is ModelLimits {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const entries = Object.entries(value)
  if (!entries.length || entries.some(([key, n]) =>
    !['contextWindow', 'maxTokens'].includes(key) || !Number.isSafeInteger(n) || n < 1 || n > 2147483647)) return false
  const { contextWindow, maxTokens } = value as ModelLimits
  return !contextWindow || contextWindow > (maxTokens ?? 1)
}

export function boundedLimits(limits: ModelLimits, contextWindow: number, maxTokens: number) {
  const window = Math.min(contextWindow, limits.contextWindow ?? contextWindow)
  const output = Math.min(maxTokens, limits.maxTokens ?? (limits.contextWindow ? Math.max(1, Math.floor(window / 4)) : maxTokens))
  return { contextWindow: window, maxTokens: output }
}
