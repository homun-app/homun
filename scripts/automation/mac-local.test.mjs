import test from 'node:test'
import assert from 'node:assert/strict'
import { assertSnapshot, context } from './mac-local.mjs'
const head = 'a'.repeat(40)
const other = 'b'.repeat(40)
test('Mac evidence is scoped to an exact main revision', () => {
  assert.equal(context(head), 'homun/local-mac/' + head)
  assert.notEqual(context(head), context(other))
  assert.throws(() => context('main'))
})
test('dirty, abbreviated or changed checkouts cannot attest', () => {
  assertSnapshot(head, head, '')
  assert.throws(() => assertSnapshot(head, head, ' M package.json'))
  assert.throws(() => assertSnapshot(head, other, ''))
  assert.throws(() => assertSnapshot('123', '123', ''))
})
