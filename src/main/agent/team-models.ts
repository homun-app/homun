// Which models a specialist may use in a team mission, and when it may climb to the next one.
// The decision never comes from a model: only from a missing, late or malformed answer, or from
// arithmetic that does not add up. A model the user did not approve on the bot is never called.
import type { DatabaseSync } from 'node:sqlite'
import type { FallbackRoute, ModelPriceMap, ProviderConfig } from '../../shared/types'
import { emptyTeamModels, staysLocal, teamModelsKey, validTeamModels, type TeamModels } from '../../shared/team-models'
import { getSetting } from '../store/db'
import { modelCapabilities } from './llm-pi'
import { getProvider } from './providers'

/** Reasoning and answer together. It bounds the worst case before a paid call starts. */
export const TEAM_OUTPUT_TOKENS = 8192

export function teamModels(agentId: string): TeamModels {
  const saved = getSetting<unknown>(teamModelsKey(agentId), null)
  return validTeamModels(saved) ? saved : emptyTeamModels()
}

/** The approved models that can answer now, in the user's order. */
export function approvedRoutes(agentId: string): FallbackRoute[] {
  return teamModels(agentId).routes.filter(r => {
    const p = getProvider(r.providerId)
    return !!p && p.enabled !== false
  })
}

/** Upper bound in dollars, 0 on the user's own network, null when the price is unknown. */
export function worstCost(provider: ProviderConfig, model: string, characters: number): number | null {
  if (staysLocal(provider, model)) return 0
  const price = modelCapabilities(provider, model, getSetting<ModelPriceMap>('providers.modelPrices', {})).cost
  if (!price) return null
  // Two characters per token is pessimistic for every language we ship.
  return (Math.ceil(characters / 2) * price.input + TEAM_OUTPUT_TOKENS * price.output) / 1e6
}

/** What this bot already spent on paid models in the mission. Null when a call has no known price. */
export function spentOnMission(db: DatabaseSync, root: number, agentId: string): number | null {
  const rows = db.prepare(`SELECT u.provider_id AS provider, u.model, u.cost_usd AS cost FROM mission_usage l
    JOIN model_usage u ON u.id=l.usage_id WHERE l.root=? AND u.agent_id=?`).all(root, agentId)
  let sum = 0
  for (const r of rows) {
    const p = getProvider(String(r.provider))
    if (p && staysLocal(p, String(r.model))) continue
    if (r.cost === null) return null
    sum += Number(r.cost)
  }
  return sum
}

/** Every value a written number can have: "1.600" is 1600 in Italian and 1.6 in English. */
function readings(text: string): { value: number; decimals: number }[] {
  const out: { value: number; decimals: number }[] = []
  for (const [group, point] of [['.', ','], [',', '.']] as const) {
    const [whole, fraction, ...more] = text.split(point)
    if (more.length || (fraction !== undefined && !/^\d+$/.test(fraction))) continue
    const parts = whole!.split(group)
    if (parts.some((x, i) => !/^\d+$/.test(x) || (i > 0 && x.length !== 3) || (i === 0 && parts.length > 1 && x.length > 3))) continue
    out.push({ value: Number(parts.join('') + '.' + (fraction ?? '0')), decimals: fraction?.length ?? 0 })
  }
  return out
}

/** True only when a product written in the text is wrong however its numbers are read. */
export function wrongProduct(text: string): boolean {
  const n = String.raw`(\d+(?:[.,]\d+)*)`, unit = String.raw`[ \t]{0,3}(?:€|\$|\p{L}{1,15})?[ \t]{0,3}`
  for (const m of text.matchAll(new RegExp(`${n}${unit}[×x*]${unit}${n}${unit}=${unit}${n}`, 'gu'))) {
    const before = text.slice(Math.max(0, m.index - 12), m.index), after = text.slice(m.index + m[0].length, m.index + m[0].length + 12)
    // Part of a longer expression, or a number grouped with spaces.
    if (/[\d+−*/×x-][ \t]*$/u.test(before) || /^[ \t'’]*(?:\d|[+−*/×-][ \t]*\d)/u.test(after)) continue
    const total = readings(m[3]!)
    if (!total.length) continue
    const right = readings(m[1]!).some(a => readings(m[2]!).some(b => total.some(t =>
      Math.abs(a.value * b.value - t.value) <= 0.5 * 10 ** -t.decimals + 1e-9)))
    if (!right) return true
  }
  return false
}
