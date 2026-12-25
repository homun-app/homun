import { describe, expect, it } from 'vitest'
import { boundedLimits, limitsKey, validLimits } from '../model-limits'

describe('personal model limits', () => {
  it('keeps providers and models independent including separator characters', () => {
    expect(limitsKey('a','b/c')).not.toBe(limitsKey('a/b','c'))
    expect(limitsKey('a','b')).not.toBe(limitsKey('c','b'))
  })
  it.each([null, {}, { maxTokens: -1 }, { maxTokens: 0 }, { contextWindow: 1 }, { contextWindow: 1.5 },
    { maxTokens: 8192, contextWindow: 8192 }, { maxTokens: 8193, contextWindow: 8192 }, { maxTokens: '32' },
    { maxTokens: Infinity }, { contextWindow: 99999999999 }, { other: 42 }])('refuses %j', v => expect(validLimits(v)).toBe(false))
  it('does not increase physical ceilings', () => {
    expect(boundedLimits({ contextWindow: 12000, maxTokens: 5000 }, 8192, 1024)).toEqual({ contextWindow: 8192, maxTokens: 1024 })
    expect(boundedLimits({ contextWindow: 8192 }, 128000, 16384).maxTokens).toBe(2048)
  })
})
