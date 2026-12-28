// contextUsage.test.ts
import { describe, expect, it } from 'vitest';
import { contextKey, contextUsage, requestInput } from '../contextUsage';

describe('contextUsage', () => {
  it('returns null when either value is missing', () => {
    expect(contextUsage()).toBeNull();
    expect(contextUsage(undefined, 100)).toBeNull();
    expect(contextUsage(10, undefined)).toBeNull();
    expect(contextUsage(null, 100)).toBeNull();
    expect(contextUsage(10, null)).toBeNull();
    expect(contextUsage(null, null)).toBeNull();
  });

  it('returns null for negative values', () => {
    expect(contextUsage(-1, 100)).toBeNull();
    expect(contextUsage(10, -100)).toBeNull();
    expect(contextUsage(-1, -100)).toBeNull();
  });

  it('returns null for non-safe-integer values', () => {
    expect(contextUsage(1.5, 100)).toBeNull();
    expect(contextUsage(10, 1.5)).toBeNull();
    expect(contextUsage(NaN, 100)).toBeNull();
    expect(contextUsage(10, NaN)).toBeNull();
    expect(contextUsage(Infinity, 100)).toBeNull();
    expect(contextUsage(10, Infinity)).toBeNull();
    expect(contextUsage(-Infinity, 100)).toBeNull();
    expect(contextUsage(2 ** 53, 100)).toBeNull();
    expect(contextUsage(10, 2 ** 53)).toBeNull();
  });

  it('returns null when limit is zero', () => {
    expect(contextUsage(0, 0)).toBeNull();
    expect(contextUsage(5, 0)).toBeNull();
  });

  it('returns the exact shape with integer percentages summing to 100', () => {
    expect(contextUsage(25, 100)).toEqual({
      used: 25,
      limit: 100,
      percent: 25,
      remainingPercent: 75,
    });
  });

  it('reports 0% only when nothing is used', () => {
    expect(contextUsage(0, 100)).toEqual({
      used: 0,
      limit: 100,
      percent: 0,
      remainingPercent: 100,
    });
  });

  it('reports 100% when exactly full', () => {
    expect(contextUsage(100, 100)).toEqual({
      used: 100,
      limit: 100,
      percent: 100,
      remainingPercent: 0,
    });
  });

  it('clamps over-usage to 100%', () => {
    expect(contextUsage(150, 100)).toEqual({
      used: 150,
      limit: 100,
      percent: 100,
      remainingPercent: 0,
    });
  });

  it('never shows 100% before the context is full', () => {
    expect(contextUsage(999, 1000)?.percent).toBe(99);
    expect(contextUsage(999, 1000)?.remainingPercent).toBe(1);
  });

  it('never shows 0% when something is used', () => {
    expect(contextUsage(1, 1000)?.percent).toBe(1);
    expect(contextUsage(1, 1000)?.remainingPercent).toBe(99);
  });

  it('handles safe integer extremes', () => {
    const max = Number.MAX_SAFE_INTEGER;
    expect(contextUsage(max, max)?.percent).toBe(100);
    expect(contextUsage(1, max)?.percent).toBe(1);
    expect(contextUsage(0, max)?.percent).toBe(0);
  });

  it('keeps percentages as integers in 0..100 summing to 100 across inputs', () => {
    const cases: Array<[number, number]> = [
      [0, 1],
      [1, 1],
      [1, 2],
      [1, 3],
      [2, 3],
      [1, 7],
      [3, 7],
      [5, 7],
      [6, 7],
      [1, 1000000],
      [999999, 1000000],
      [12345, 99999],
      [500, 500],
      [501, 500],
    ];

    for (const [used, limit] of cases) {
      const result = contextUsage(used, limit);
      expect(result).not.toBeNull();

      const { percent, remainingPercent } = result!;

      expect(Number.isInteger(percent)).toBe(true);
      expect(Number.isInteger(remainingPercent)).toBe(true);
      expect(percent).toBeGreaterThanOrEqual(0);
      expect(percent).toBeLessThanOrEqual(100);
      expect(percent + remainingPercent).toBe(100);

      if (used >= limit) {
        expect(percent).toBe(100);
      } else {
        expect(percent).toBeLessThan(100);
      }

      if (used > 0) {
        expect(percent).toBeGreaterThan(0);
      }
    }
  });

  it('is pure: identical input yields identical output', () => {
    expect(contextUsage(42, 200)).toEqual(contextUsage(42, 200));
  });
});

it('only measures known input, including cached tokens once', () => {
  expect(requestInput({ input: 120, cacheRead: 90, cacheWrite: 10 })).toBe(220)
  expect(requestInput({ input: 0, cacheRead: 20 })).toBe(20)
  expect(requestInput({ input: 0 })).toBeNull()
  expect(requestInput({ input: 1, cacheRead: -1 })).toBeNull()
  expect(requestInput()).toBeNull()
})

it('a private chat, a team and the chat beside it never share a count', () => {
  const keys = [{ agentId: 'a' }, { agentId: 'a', groupId: 1 }, { agentId: 'a', groupId: 1, direct: true }, { agentId: 'b', groupId: 1, direct: true }, { agentId: 'a', groupId: 2 }].map(contextKey)
  expect(new Set(keys).size).toBe(5)
  expect(contextKey({ agentId: 'b', groupId: 1 })).not.toBe(keys[1])
})
