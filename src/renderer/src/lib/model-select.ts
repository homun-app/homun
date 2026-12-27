// Fase impostazioni (I1): le funzioni PURE del ModelSelect — raggruppamento
// per provider, filtro della ricerca, i tipi ancora da collegare e il primo
// modello «adatto» dopo un collegamento. Nessun componente qui: si testano
// senza montare niente.
import type { Agent, FallbackRoute, ModelInfo, ProviderKind, ProviderPublic } from '../../../shared/types'
import { providerPlace } from '../../../shared/network-host'
import { isLocalModel } from '../../../main/agent/live-models'

/** Una voce del popover: provider + modello, con la chiave stabile `pid::mid`. */
export interface ModelEntry {
  key: string
  providerId: string
  providerName: string
  model: ModelInfo
}

/** Le voci dei modelli pronti, raggruppate per provider (l'ordine dei provider). */
export function modelEntries(
  providers: ProviderPublic[],
  byProvider: Record<string, ModelInfo[]>
): ModelEntry[] {
  return providers.flatMap((p) =>
    (byProvider[p.id] ?? []).map((m) => ({
      key: `${p.id}::${m.id}`,
      providerId: p.id,
      providerName: p.name,
      model: m
    }))
  )
}

/** Il filtro della ricerca: id o etichetta contengono la query (case-insensitive). */
export function filterModelEntries(entries: ModelEntry[], query: string): ModelEntry[] {
  const q = query.trim().toLowerCase()
  if (!q) return entries
  return entries.filter(
    (e) => e.model.id.toLowerCase().includes(q) || (e.model.label ?? '').toLowerCase().includes(q)
  )
}

/** I tipi di provider che si possono collegare, col gruppo del foglio di collegamento. */
export const CONNECTABLE_KINDS: ReadonlyArray<{ kind: ProviderKind; group: 'mac' | 'key' | 'server' }> = [
  { kind: 'ollama', group: 'mac' },
  { kind: 'lmstudio', group: 'mac' },
  { kind: 'anthropic', group: 'key' },
  { kind: 'openai', group: 'key' },
  { kind: 'mistral', group: 'key' },
  { kind: 'zai', group: 'key' },
  { kind: 'openrouter', group: 'key' },
  { kind: 'xai', group: 'key' },
  { kind: 'deepseek', group: 'key' },
  { kind: 'groq', group: 'key' },
  { kind: 'openai-compatible', group: 'server' }
]

/**
 * R12 (fase ritocchi-beta31): variante della mezza riga del provider (PURA).
 * Un provider Ollama sul Mac con almeno un modello cloud (`:cloud`/`-cloud`,
 * tramite `isLocalModel` di R7) non è «gratis e privato» ma «alcuni nel cloud
 * di Ollama, a consumo».
 */
export type ProviderPlaceLineSpec =
  | { kind: 'mac-local'; count: number | undefined }
  | { kind: 'mac-ollama-cloud'; count: number; cloud: number }
  | { kind: 'network'; count: number | undefined }
  | { kind: 'api-key'; count: number | undefined }
  | { kind: 'external'; count: number | undefined }

export function providerPlaceLineSpec(
  p: Pick<ProviderPublic, 'kind' | 'baseUrl' | 'discovered' | 'hasKey'>,
  models?: ReadonlyArray<Pick<ModelInfo, 'id'>>
): ProviderPlaceLineSpec {
  const count = models?.length
  const place = providerPlace(p)
  if (place === 'mac') {
    const cloud = p.kind === 'ollama' ? (models ?? []).filter((m) => !isLocalModel(p.kind, m.id)).length : 0
    if (cloud > 0) return { kind: 'mac-ollama-cloud', count: count!, cloud }
    return { kind: 'mac-local', count }
  }
  if (place === 'rete') return { kind: 'network', count }
  return { kind: p.hasKey ? 'api-key' : 'external', count }
}

/**
 * What a model costs and where it runs, only as far as the data tells: a server on
 * this Mac or on the network that is not Ollama or LM Studio may pass the text on.
 */
export type ModelCostSpec =
  | { kind: 'free-local' }
  | { kind: 'ollama-cloud' }
  | { kind: 'price'; input: number; output: number }
  | { kind: 'mac' | 'network' | 'unknown' }

export function modelCostSpec(
  p: Pick<ProviderPublic, 'kind' | 'baseUrl' | 'discovered'>,
  m: Pick<ModelInfo, 'id' | 'cost'>
): ModelCostSpec {
  if (p.kind === 'ollama' && !isLocalModel(p.kind, m.id)) return { kind: 'ollama-cloud' }
  const place = providerPlace(p)
  if (place === 'mac' && (p.kind === 'ollama' || p.kind === 'lmstudio')) return { kind: 'free-local' }
  if (m.cost) return { kind: 'price', input: m.cost.input, output: m.cost.output }
  return { kind: place === 'mac' ? 'mac' : place === 'rete' ? 'network' : 'unknown' }
}

const sameRoute = (a: FallbackRoute, b: FallbackRoute): boolean => a.providerId === b.providerId && a.model === b.model

/** The models already in use, once each: the chosen one, the main one, then those of the bots. */
export function usedRoutes(
  chosen: FallbackRoute | null,
  main: FallbackRoute | null | undefined,
  agents: ReadonlyArray<Pick<Agent, 'providerId' | 'model'>>,
  max = 5
): FallbackRoute[] {
  const out: FallbackRoute[] = []
  for (const r of [chosen, main, ...agents]) {
    if (!r?.providerId || !r.model) continue
    const route = { providerId: r.providerId, model: r.model }
    if (!out.some((x) => sameRoute(x, route))) out.push(route)
  }
  return out.slice(0, max)
}

/** The rows shown of a long list: the first ones, and always the one to keep in sight. */
export function shownEntries(entries: ModelEntry[], keep: string | null, max = 50): ModelEntry[] {
  if (entries.length <= max) return entries
  const head = entries.slice(0, max)
  const kept = keep ? entries.find((e) => e.key === keep) : undefined
  return kept && !head.includes(kept) ? [kept, ...head.slice(0, max - 1)] : head
}

/**
 * Il primo modello «adatto» di un elenco (I1.2): quello che dichiara di usare
 * i tool (tools !== false); a parità di dichiarazione vince il predefinito
 * del kind quando c'è. Serve all'evidenziazione dopo un collegamento riuscito.
 */
export function firstSuitableModel(models: ModelInfo[], preferred?: string | null): number {
  if (models.length === 0) return -1
  if (preferred) {
    const idx = models.findIndex((m) => m.id === preferred)
    if (idx >= 0 && models[idx]!.tools !== false) return idx
  }
  const withTools = models.findIndex((m) => m.tools !== false)
  return withTools >= 0 ? withTools : 0
}
