// Le RPC dei modelli (elenco, capacità) e del riepilogo dei consumi.
import * as store from '../../main/store/db'
import * as providers from '../../main/agent/providers'
// fase 18b (H5.1): il catalogo pi-ai per l'unione di models:list (l'adattatore
// resta l'unico file che importa pi-ai; qui si importa l'adattatore)
import { catalogModelInfos, modelCapabilities } from '../../main/agent/llm'
import type { ModelInfo, ModelPriceMap } from '../../shared/types'
// fase 18b (K3): la lettura /api/show condivisa col check dei tool e col loop
import { readOllamaCapabilities } from '../../main/agent/live-models'
// fase 17c (C2/C3): testi del catalogo UI — errori RPC nella lingua
// dell'interfaccia, meta.ui sui messaggi [sistema] (il testo per il modello
// resta inglese) e sulle notice
import { uiError } from '../../main/ui-language'
import { UI } from '../../shared/ui-messages'
import type { ApiContext } from './context'

export function modelsMethods(ctx: ApiContext): Record<string, (params: unknown[]) => unknown> {
  return {
    'models:list': async ([providerId]) => {
      const p = providers.getProvider(providerId as string)
      if (!p) throw uiError(UI.rpcProviderNotFoundLower)
      // fase 18b (H5.1): l'UNIONE del catalogo pi-ai (per i 7 kind che lo
      // hanno) e dell'elenco vivo del provider; le capacità di ogni voce
      // vengono da modelCapabilities (cache Ollama e prezzi custom inclusi)
      const prices = store.getSetting<ModelPriceMap>('providers.modelPrices', {})
      const catalog = catalogModelInfos(p, prices)
      let live: ModelInfo[] = []
      let liveError: unknown = null
      try {
        live = await providers.listProviderModels(p)
      } catch (e) {
        liveError = e
      }
      // il vivo fallisce ma il catalogo c'è → si restituisce il catalogo,
      // NESSUN errore; si lancia solo se falliscono entrambi (o il kind non
      // ha catalogo e il vivo fallisce)
      if (live.length === 0 && catalog.length === 0) {
        if (liveError) {
          const error = liveError instanceof Error ? liveError.message : String(liveError)
          throw uiError(UI.rpcModelsListFailed, { error })
        }
        return []
      }
      const byId = new Map<string, ModelInfo>()
      for (const c of catalog) byId.set(c.id, c)
      for (const l of live) {
        const cur = byId.get(l.id)
        byId.set(l.id, cur
          ? { ...cur, ...(l.label ? { label: l.label } : {}), source: 'both' }
          : l)
      }
      // le capacità di OGNI voce vengono da modelCapabilities (cache Ollama e
      // prezzi custom inclusi, H1.2/H1.3); la finestra di contesto resta quella
      // del catalogo (del sintetico sarebbe un reload a caso)
      return [...byId.values()].map((m) => {
        const caps = modelCapabilities(p, m.id, prices)
        return {
          ...m,
          vision: caps.vision,
          tools: caps.tools,
          thinkingLevels: caps.thinkingLevels,
          cost: caps.cost,
          costSource: caps.costSource
        }
      })
    },
    // fase 18b (K3): le capacità di UN modello, SENZA l'elenco completo — per
    // i provider di catalogo nessuna rete (solo modelCapabilities); per
    // ollama, con la cache vuota, UNA sola /api/show per quel modello
    // (helper condiviso col check dei tool, 1500 ms; errori ignorati → null)
    'models:capabilities': async ([providerId, model]) => {
      const p = providers.getProvider(providerId as string)
      if (!p) throw uiError(UI.rpcProviderNotFoundLower)
      if (p.kind === 'ollama') await readOllamaCapabilities(p, model as string)
      return modelCapabilities(p, model as string)
    },
    // fase 18a (E4) → 18b (H6.1): uso registrato dei modelli, aggregato per
    // provider+modello (default), bot o origine in una finestra [fromMs, toMs]
    // facoltativa — solo numeri, mai testo dei messaggi
    'usage:works': ([works]) =>
      store.workCosts(Array.isArray(works) ? works.filter((w): w is string => typeof w === 'string').slice(0, 2000) : []),
    'usage:work-count': ([fromMs, toMs]) =>
      store.usageWorkCount(typeof fromMs === 'number' ? fromMs : undefined, typeof toMs === 'number' ? toMs : undefined),
    'usage:summary': ([fromMs, toMs, groupBy]) =>
      store.modelUsageSummary(
        typeof fromMs === 'number' ? fromMs : undefined,
        typeof toMs === 'number' ? toMs : undefined,
        groupBy === 'agent' || groupBy === 'source' ? groupBy : 'model'
      )
  }
}
