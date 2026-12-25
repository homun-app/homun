import type { FallbackRoute } from './types'

export const screenKey = 'models.screen'
export function validScreenRoutes(value: unknown): value is FallbackRoute[] {
  return Array.isArray(value) && value.length <= 2 && value.every(r =>
    r && typeof r.providerId === 'string' && r.providerId.trim() &&
    typeof r.model === 'string' && r.model.trim() &&
    Object.keys(r).every(k => k === 'providerId' || k === 'model')) &&
    (value.length < 2 || value[0].model !== value[1].model || value[0].providerId !== value[1].providerId)
}
