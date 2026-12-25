import { describe, expect, it } from 'vitest'
import { batchOrigin } from '../batch-origin'

type Row = Parameters<typeof batchOrigin>[0][number]
const row = (o: Partial<Row> = {}): Row => ({ parent_entry_id: 7, automatic: 0, untrusted: 0, parent_task_id: null, ...o })

describe('batchOrigin', () => {
  it('returns undefined for no rows', () => {
    expect(batchOrigin([])).toBeUndefined()
  })

  it('returns the shared entry id when every row is clean', () => {
    expect(batchOrigin([row()])).toBe(7)
    expect(batchOrigin([row(), row(), row()])).toBe(7)
    expect(batchOrigin([row({ parent_entry_id: 1 })])).toBe(1)
    expect(batchOrigin([row({ parent_entry_id: Number.MAX_SAFE_INTEGER })])).toBe(Number.MAX_SAFE_INTEGER)
  })

  it('returns undefined for mixed entry ids', () => {
    expect(batchOrigin([row(), row({ parent_entry_id: 8 }), row()])).toBeUndefined()
  })

  it.each([[undefined], [null]])('returns undefined for a missing entry id (%s)', (parent_entry_id) => {
    expect(batchOrigin([row({ parent_entry_id })])).toBeUndefined()
    expect(batchOrigin([row(), row({ parent_entry_id })])).toBeUndefined()
  })

  it.each([[0], [-7], [1.5], [NaN], [Infinity], [-Infinity], [Number.MAX_SAFE_INTEGER + 1], ['7'], [true]])('returns undefined for an invalid entry id (%s)', (parent_entry_id) => {
    expect(batchOrigin([row({ parent_entry_id: parent_entry_id as number })])).toBeUndefined()
  })

  it.each([[1], [-1], [0.5], [NaN], [null], ['0']])('returns undefined when automatic is %s', (automatic) => {
    expect(batchOrigin([row({ automatic: automatic as number })])).toBeUndefined()
    expect(batchOrigin([row(), row({ automatic: automatic as number })])).toBeUndefined()
  })

  it.each([[1], [-1], [0.5], [NaN], [null], ['0']])('returns undefined when untrusted is %s', (untrusted) => {
    expect(batchOrigin([row({ untrusted: untrusted as number })])).toBeUndefined()
    expect(batchOrigin([row(), row({ untrusted: untrusted as number })])).toBeUndefined()
  })

  it.each([[0], [1], [42], [-1]])('returns undefined when a parent task (%s) is present', (parent_task_id) => {
    expect(batchOrigin([row({ parent_task_id })])).toBeUndefined()
    expect(batchOrigin([row(), row({ parent_task_id })])).toBeUndefined()
  })

  it('checks every row, not just the first', () => {
    expect(batchOrigin([row(), row(), row({ parent_entry_id: 8 })])).toBeUndefined()
    expect(batchOrigin([row(), row(), row({ automatic: 1 })])).toBeUndefined()
    expect(batchOrigin([row(), row(), row({ untrusted: 1 })])).toBeUndefined()
    expect(batchOrigin([row(), row(), row({ parent_task_id: 3 })])).toBeUndefined()
  })
})
