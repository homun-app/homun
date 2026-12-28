// Fase 18b (K2): la selezione delle righe dell'editor dei prezzi
// personalizzati della pagina «Uso e costi», estratta in funzione PURA del
// renderer (testata senza React). Prima dell'editor entravano solo le righe
// SENZA costo: appena una chiamata registrava un costo la riga usciva
// dall'editor e un prezzo sbagliato non si poteva più correggere.
import type { ModelPrice, ModelPriceMap, ModelUsageRow } from '../../../shared/types'
import { isLocalModel } from '../../../main/agent/live-models'

/** Una riga dell'editor dei prezzi (providerId+modello, con il kind per l'etichetta). */
export interface PriceEditorRow {
  providerId: string
  model: string
  /** il kind del provider ('' per i modelli con prezzo salvato e SENZA chiamate) */
  providerKind: string
}

/**
 * K2: i modelli che entrano nell'editor dei prezzi. Dalle righe del periodo
 * (vista per modello) entrano i NON LOCALI che valgono almeno una di:
 * - `costUsd === null` (nessun prezzo conosciuto);
 * - `costPartial` (costo parziale: qualcuna senza prezzo);
 * - hanno già un prezzo salvato in `providers.modelPrices`.
 * Si aggiungono poi, SENZA doppioni, i modelli con un prezzo salvato che nel
 * periodo non hanno chiamate: un prezzo salvato si vede sempre (e si può
 * togliere svuotando entrambi i campi), anche se il provider è locale o non
 * esiste più.
 */
export function priceEditorRows(rows: ModelUsageRow[], prices: ModelPriceMap,
  local: (r: ModelUsageRow) => boolean = (r) => isLocalModel(r.providerKind, r.model)): PriceEditorRow[] {
  const out: PriceEditorRow[] = []
  const seen = new Set<string>()
  for (const r of rows) {
    if (!r.providerId || !r.model) continue
    if (local(r)) continue // i locali non hanno un prezzo
    const hasPrice = !!prices[r.providerId]?.[r.model]
    if (r.costUsd !== null && !r.costPartial && !hasPrice) continue // costo noto, niente da scrivere
    const key = `${r.providerId}|${r.model}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ providerId: r.providerId, model: r.model, providerKind: r.providerKind })
  }
  for (const [providerId, models] of Object.entries(prices)) {
    for (const model of Object.keys(models)) {
      const key = `${providerId}|${model}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ providerId, model, providerKind: '' })
    }
  }
  return out
}

/** A price as people write it («0,50», «2.5»); null when it is not one. */
export function readPrice(text: string): number | null {
  const clean = text.trim().replace(',', '.')
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(clean)) return null
  // enough digits read as Infinity, which is saved as nothing
  return Number.isFinite(Number(clean)) ? Number(clean) : null
}

/** The saved prices with this one written, or taken away. The cache rates of the model stay. */
export function withPrice(all: ModelPriceMap, providerId: string, model: string, next: Pick<ModelPrice, 'input' | 'output'> | null): ModelPriceMap {
  const { [model]: before, ...rest } = all[providerId] ?? {}
  return { ...all, [providerId]: next ? { ...rest, [model]: { ...before, ...next } } : rest }
}
