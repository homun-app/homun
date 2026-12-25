import { describe, expect, it } from 'vitest'
import { triggerShapeErrors } from '../../shared/triggers'
import { stableChanges, type FieldState } from '../field-watch'

const t = {
  type: 'connector_poll', connectorId: 'shop', tool: 'read', intervalMin: 5,
  idField: 'items[].sku', stableField: 'stock',
  restockWatch: { sku: 'SKU-1', available: 'true', unavailable: 'false' }
} as const

function alerts(stocks: unknown[], sku = 'SKU-1') {
  let state: FieldState = []
  return stocks.map(stock => {
    const items = (Array.isArray(stock) ? stock : [stock]).map(value => ({ sku, stock: value }))
    const result = stableChanges(t, { items }, state)
    state = result.state
    return result.changes.length
  })
}

describe('restock watch', () => {
  it('matches only the exact SKU and normalizes booleans', () => {
    expect(alerts([false, true, true], 'sku-1')).toEqual([0, 0, 0])
    expect(alerts([false, true, 'true', true])).toEqual([0, 0, 1, 0])
  })
  it('keeps the last known state across unknown, absent and conflicting readings', () => {
    for (const gap of ['maybe', null, [], [true, false]]) {
      expect(alerts([false, true, gap, true, true])).toEqual([0, 0, 0, 0, 1])
      expect(alerts([gap, true, true, gap, true, true])).toEqual([0, 0, 0, 0, 0, 0])
    }
  })
  it('requires two consecutive readings to rearm', () => {
    expect(alerts([true, false, 'maybe', false, true, true, false, false, true, true])).toEqual([0,0,0,0,0,0,0,0,0,1])
  })
  it('requires an unambiguous mapping without another filter or preset', () => {
    expect(triggerShapeErrors(t)).toEqual([])
    for (const patch of [{ stableField: undefined }, { stableField: 'sku' }, { preset: 'email' as const },
      { priceWatch: { field: 'price' } }, { onlyWhen: { field: 'x', equals: '1' } },
      { restockWatch: { ...t.restockWatch, sku: ' ' } }, { restockWatch: { ...t.restockWatch, available: 'false' } }]) {
      expect(triggerShapeErrors({ ...t, ...patch }).length).toBeGreaterThan(0)
    }
  })
})
