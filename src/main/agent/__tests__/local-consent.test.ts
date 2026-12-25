import { describe, expect, it } from 'vitest'
import { grantsCurrent } from '../local-consent'

const g = (id: number, expiresAt?: number | null) => ({ id, expiresAt })

describe('grantsCurrent', () => {
  it('grants when every required id is live and unexpired', () => {
    expect(grantsCurrent([1, 2], [g(1), g(2, 200)], 100)).toBe(true)
  })
  it('rejects an empty required list', () => {
    expect(grantsCurrent([], [g(1)], 100)).toBe(false)
  })
  it('rejects missing, exactly-expired, and expired ids; allows a future expiry', () => {
    expect(grantsCurrent([1, 3], [g(1), g(2)], 100)).toBe(false)
    expect(grantsCurrent([1], [g(1, 100)], 100)).toBe(false)
    expect(grantsCurrent([1], [g(1, 99)], 100)).toBe(false)
    expect(grantsCurrent([1], [g(1, 101)], 100)).toBe(true)
  })
  it('rejects non-positive or unsafe required ids', () => {
    expect(grantsCurrent([1], [g(1, Infinity)], 100)).toBe(false)
    expect(grantsCurrent([0], [g(0)], 100)).toBe(false)
    expect(grantsCurrent([-1], [g(-1)], 100)).toBe(false)
    expect(grantsCurrent([1.5], [g(1.5)], 100)).toBe(false)
    expect(grantsCurrent([Number.MAX_SAFE_INTEGER + 2], [g(Number.MAX_SAFE_INTEGER + 2)], 100)).toBe(false)
  })
  it('handles duplicates, order, and no reissued-id substitution', () => {
    expect(grantsCurrent([2, 2, 1], [g(1), g(2, null)], 0)).toBe(true)
    expect(grantsCurrent([2], [g(1), g(3)], 0)).toBe(false)
  })
});