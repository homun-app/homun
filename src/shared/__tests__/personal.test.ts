import { describe, expect, it } from 'vitest'
import { measurePersonal, parsePersonal, ROLE_BYTES } from '../portable-role'

const base = () => ({ format: 'homun-personal', version: 1, name: ' Ada ', instructions: ' Help ', routines: [{ title: ' R1 ', prompt: ' P1 ', schedule: ' 0 9 * * * ' }, { title: 'R2', prompt: 'P2', schedule: '0 9 * * 1' }], notes: [' a ', 'b'] })
const ok = (o: unknown) => parsePersonal(JSON.stringify(o))
const bad = (o: unknown) => expect(() => ok(o)).toThrow()

describe('parsePersonal', () => {
  it('accepts valid input and trims strings', () => {
    expect(ok(base())).toEqual({ format: 'homun-personal', version: 1, name: 'Ada', instructions: 'Help', routines: [{ title: 'R1', prompt: 'P1', schedule: '0 9 * * *' }, { title: 'R2', prompt: 'P2', schedule: '0 9 * * 1' }], notes: ['a', 'b'] })
  })
  it('measures the normalized UTF-8 file and rejects one byte over the limit', () => {
    const value = { ...base(), notes: Array.from({ length: 11 }, (_, i) => String(i) + '界'.repeat(3900)) }
    const measured = measurePersonal(value)
    expect(measured.bytes).toBe(Buffer.byteLength(JSON.stringify(ok(value), null, 2)))
    value.notes.push('x')
    const remaining = ROLE_BYTES - measurePersonal(value).bytes
    expect(remaining).toBeGreaterThan(0)
    value.notes[11] += 'x'.repeat(remaining)
    expect(measurePersonal(value).bytes).toBe(ROLE_BYTES)
    expect(ok(value).notes).toEqual(value.notes)
    value.notes[11] += 'x'
    expect(measurePersonal(value).bytes).toBe(ROLE_BYTES + 1)
    expect(Buffer.byteLength(JSON.stringify(value))).toBeLessThan(ROLE_BYTES)
    bad(value)
  })
  it('accepts empty routines and notes', () => {
    const r = ok({ ...base(), routines: [], notes: [] })
    expect(r.routines).toEqual([])
    expect(r.notes).toEqual([])
  })
  it('rejects unknown keys, non-strings, malformed nested items, wrong format', () => {
    bad({ ...base(), extra: 1 })
    bad({ ...base(), format: 'homun-role' })
    bad({ ...base(), version: 2 })
    bad({ ...base(), name: 7 })
    bad({ ...base(), instructions: null })
    bad({ ...base(), notes: [1] })
    bad({ ...base(), routines: [{ title: 'T', prompt: 'P' }] })
    bad({ ...base(), routines: [{ title: 'T', prompt: 'P', schedule: '0 9 * * *', extra: true }] })
    bad({ ...base(), routines: [{ title: 'T', prompt: 2, schedule: '0 9 * * *' }] })
    bad({ ...base(), notes: [''] })
    bad({ ...base(), notes: ['a', ' a '] })
    bad('nope')
    bad([])
    bad(null)
    bad({ ...base(), routines: {} })
  })
  it('rejects limits, secrets, hidden chars, oversized files', () => {
    const b = base()
    bad({ ...b, routines: Array.from({ length: 21 }, () => b.routines[0]) })
    bad({ ...b, notes: Array.from({ length: 51 }, (_, i) => 'n' + i) })
    bad({ ...b, instructions: 'auth Bearer ABCDEFGHIJKL now' })
    bad({ ...b, name: 'a\u202Eb' })
    expect(() => parsePersonal(JSON.stringify({ ...b, instructions: 'x'.repeat(131072) }))).toThrow()
  })
})
