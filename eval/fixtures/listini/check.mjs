// Offline oracle for these synthetic files only. No model or production code.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
const read = file => readFileSync(new URL(file, import.meta.url), 'utf8').trim()
function prices(file) {
  const [header, ...rows] = read(file).split(/\r?\n/)
  assert.equal(header, 'SKU,descrizione,EUR')
  const map = new Map()
  for (const row of rows) {
    const [sku, , price] = row.split(',')
    assert.match(price, /^\d+\.\d{2}$/)
    map.set(sku, map.has(sku) ? null : BigInt(price.replace('.', '')))
  }
  return map
}
const expected = JSON.parse(read('atteso.json'))
for (const [file, groups] of Object.entries(expected)) {
  test(file, () => {
    const before = prices('prima.csv')
    const after = prices(file)
    const actual = Object.fromEntries(Object.keys(groups).map(k => [k, []]))
    for (const sku of new Set([...before.keys(), ...after.keys()])) {
      const a = before.get(sku), b = after.get(sku)
      const group = a === null || b === null ? 'ambiguous'
        : a === undefined ? 'added' : b === undefined ? 'removed'
        : a === 0n ? 'zeroBase' : a === b ? 'unchanged'
        : b * 100n > a * 105n ? 'above' : b * 100n === a * 105n ? 'atLimit' : 'below'
      actual[group].push(sku)
    }
    assert.deepEqual(actual, groups)
  })
}
