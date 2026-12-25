import { createHash } from 'node:crypto'
import { extractByPath, splitIdField } from '../shared/triggers'
import type { ConnectorPollTrigger } from '../shared/types'

export const FILTERED_ID_LIMIT = 10_000

function scalar(row: unknown, path: string) {
  let value = row
  for (const key of path.split('.')) {
    if (!value || typeof value !== 'object' || !Object.hasOwn(value, key)) return
    value = (value as Record<string, unknown>)[key]
  }
  if (typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) return value
}

export function acceptsItem(row: unknown, filter: ConnectorPollTrigger['onlyWhen']) {
  if (!filter) return true
  const value = scalar(row, filter.field)
  return value !== undefined && String(value).trim().toLowerCase() === filter.equals.trim().toLowerCase()
}

// Hash only the chosen scalar. An unfinished write, a missing item or a
// conflicting duplicate cannot confirm the candidate from the previous poll.
export type FieldState = [id: string, baseline: string, candidate: string | null][]
export function stableChanges(t: ConnectorPollTrigger, data: unknown, previous: FieldState) {
  const split = splitIdField(t.idField)!
  const readings = new Map<string, { hash: string; matches: boolean } | null>()
  for (const row of extractByPath(data, split.itemsPath)) {
    const key = scalar(row, split.idKey)
    if (typeof key !== 'string' && !Number.isSafeInteger(key)) continue
    const id = String(key)
    if (!id.trim() || id.length > 256) continue
    const stock = t.restockWatch
    if (stock && stock.sku !== id) continue
    const raw = scalar(row, t.stableField!)
    const text = stock && raw !== undefined ? String(raw).trim() : undefined
    const value = !stock ? raw : text === stock.available ? true : text === stock.unavailable ? false : undefined
    const hash = value === undefined ? null : createHash('sha256').update(JSON.stringify(value)).digest('hex')
    const matches = stock ? value === true : acceptsItem(row, t.onlyWhen)
    const old = readings.get(id)
    readings.set(id, !hash || (old !== undefined && (!old || old.hash !== hash || old.matches !== matches))
      ? null : { hash, matches })
  }
  const state = new Map(previous.map(([id, baseline]) => [id, [id, baseline, null] as FieldState[number]]))
  const changes: string[] = []
  for (const [id, reading] of readings) {
    if (reading && !state.has(id)) state.set(id, [id, reading.hash, null])
  }
  // The limit applies to a snapshot, not the lifetime of the routine.
  // Evict absent IDs first. Never drop a current baseline or pending reading.
  for (const id of state.keys()) {
    if (state.size <= FILTERED_ID_LIMIT) break
    if (!readings.has(id)) state.delete(id)
  }
  for (const [id, baseline, candidate] of previous) {
    const reading = readings.get(id)
    if (!reading || reading.hash === baseline) continue
    if (reading.hash !== candidate) state.set(id, [id, baseline, reading.hash])
    else {
      state.set(id, [id, reading.hash, null])
      if (reading.matches) changes.push(id)
    }
  }
  return { state: [...state.values()], changes }
}
