import type { ConnectorPollTrigger } from '../shared/types'
import { extractByPath, splitIdField, triggerShapeErrors } from '../shared/triggers'

type Quote = { price: number; country?: string; urgent?: boolean; currency?: string }
type Reference = [id: string, price: number, currency?: string | null]
export type PriceState = { references: Reference[]; issues: number }
export type PriceChange = Quote & { id: string; previousPrice: number }

// Only direct fields of this article are read. Do not retain arbitrary connector data.
function quote(row: Record<string, unknown>, field: string): Quote | null {
  const raw = row[field]
  const price = typeof raw === 'string' && /^\d+(?:\.\d+)?$/.test(raw) ? Number(raw) : raw
  if (typeof price !== 'number' || !Number.isFinite(price) || price < 0 || price > Number.MAX_SAFE_INTEGER) return null
  const { country, urgent, currency } = row
  if (currency !== undefined && (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency))) return null
  return {
    price,
    ...(typeof country === 'string' && country.length <= 64 ? { country } : {}),
    ...(typeof urgent === 'boolean' ? { urgent } : {}),
    ...(typeof currency === 'string' ? { currency } : {})
  }
}

export function comparePrices(t: ConnectorPollTrigger, parsed: unknown, prior: Reference[]) {
  const changes: PriceChange[] = []
  const watch = t.priceWatch
  const split = splitIdField(t.idField)
  if (!watch || !split || triggerShapeErrors(t).length) return { state: { references: prior, issues: 1 }, changes }
  const groups = new Map<string, Quote | null>()
  // A missing branch may hide a conflicting quote for an ID on another
  // page. Validate the entire list structure before updating any reference.
  let lists: unknown[]
  try {
    lists = extractByPath(parsed, split.itemsPath.slice(0, -2), { requireAllBranches: true })
  } catch {
    return { state: { references: prior, issues: 1 }, changes }
  }
  if (!lists.every(Array.isArray)) return { state: { references: prior, issues: 1 }, changes }
  let issues = 0
  for (const list of lists) {
    for (const row of list) {
      const raw = row?.[split.idKey]
      const id = typeof raw === 'string' || Number.isSafeInteger(raw) ? String(raw) : ''
      if (!id.trim() || id.length > 256) { issues++; continue }
      const value = quote(row, watch.field)
      const previous = groups.get(id)
      // A bad row or conflicting duplicate invalidates the whole ID, regardless of order.
      groups.set(id, previous !== undefined && JSON.stringify(previous) !== JSON.stringify(value) ? null : value)
    }
  }
  // Absence from a page is not evidence that an article was removed.
  // At capacity, report untracked IDs rather than evicting valid prices.
  const prices = new Map(prior.map(entry => [entry[0], entry]))
  for (const [id, value] of groups) {
    const old = prices.get(id)
    if (!value || (old && (old[2] ?? undefined) !== value.currency)
      // An invalid country cannot establish an excluded market's price.
      || (watch.country && !/^[A-Z]{2}$/.test(value.country ?? ''))
      || (watch.urgentOnly && value.urgent === undefined)
      || (!old && prices.size >= 10000)) {
      issues++
      continue
    }
    // A valid but excluded reading still advances the baseline. A filter
    // change alone must never be reported as a price change.
    prices.set(id, [id, value.price, value.currency ?? null])
    if (old && old[1] !== value.price && (!watch.country || value.country === watch.country)
      && (!watch.urgentOnly || value.urgent)) changes.push({ id, previousPrice: old[1], ...value })
  }
  return { state: { references: [...prices.values()], issues }, changes }
}
