// The models a bot may use for team work, in order, chosen by the user on the bot itself.
// The built-in model always comes first and is not part of the list. An empty list is the
// default: the assignment never leaves the Mac.
import type { FallbackRoute } from './types'
import { hostOfBaseUrl, isLocalProvider, isPrivateNetworkHost } from './network-host'

export const teamModelsPrefix = 'agent.teamModels.'
export const teamModelsKey = (agentId: string): string => teamModelsPrefix + agentId
export const MAX_TEAM_MODELS = 3
/** Dollars for one job, chosen by the person. Zero asks before every paid call. */
export const DEFAULT_TEAM_CAP = 0.2

export interface TeamModels {
  routes: FallbackRoute[]
  cap: number
}

export const emptyTeamModels = (): TeamModels => ({ routes: [], cap: DEFAULT_TEAM_CAP })
export const sameRoute = (a: FallbackRoute, b: FallbackRoute): boolean => a.providerId === b.providerId && a.model === b.model

/** Whole cents, never negative; the ceiling only keeps out numbers that are not an amount. */
export const validTeamCap = (cap: unknown): cap is number =>
  typeof cap === 'number' && cap >= 0 && cap < 1_000_000 && Number(cap.toFixed(2)) === cap

export function validTeamModels(value: unknown): value is TeamModels {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const { routes, cap, ...rest } = value as TeamModels
  return !Object.keys(rest).length && validTeamCap(cap) && Array.isArray(routes) && routes.length <= MAX_TEAM_MODELS &&
    routes.every((r, i) => r && Object.keys(r).length === 2 && typeof r.providerId === 'string' && !!r.providerId.trim() &&
      r.providerId !== 'homun-local' && typeof r.model === 'string' && !!r.model.trim() && !routes.slice(0, i).some(x => sameRoute(x, r)))
}

/**
 * Whether the text stays on the user's network. The address decides: an Ollama or LM Studio
 * can also be reached over the internet. Without one they use this computer. Ollama also
 * serves models that run in its cloud and are billed: those leave as well.
 */
export function staysLocal(p: { kind?: string; baseUrl?: string | null }, model: string): boolean {
  if (!isLocalProvider(p) || (p.kind === 'ollama' && /[:-]cloud$/i.test(model.trim()))) return false
  const address = (p.baseUrl ?? '').trim()
  if (!address) return true
  const host = hostOfBaseUrl(address)
  return host !== null && isPrivateNetworkHost(host)
}
