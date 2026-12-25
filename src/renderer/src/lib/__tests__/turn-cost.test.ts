import { describe, expect, it } from 'vitest'
import type { ModelUsageRow, TranscriptEntry } from '../../../../shared/types'
import { turnCost, turnWindow } from '../turn-cost'

const entry = (id: number, kind: string, role: string, createdAt: number, meta: object = {}) =>
  ({ id, agentId: 'a', kind, role, content: '', createdAt, meta }) as unknown as TranscriptEntry
const row = (agentId: string, input: number, output: number, costUsd: number | null, costPartial = false) =>
  ({ agentId, input, output, cacheRead: 0, cacheWrite: 0, costUsd, costPartial, calls: 1 }) as unknown as ModelUsageRow

describe('the cost of a finished job', () => {
  const list = [
    entry(1, 'message', 'user', 100), entry(2, 'tool-call', 'assistant', 150), entry(3, 'send-message', 'assistant', 200, { final: true }),
    entry(4, 'message', 'user', 900), entry(5, 'send-message', 'assistant', 950, { final: true })
  ]
  it('covers one job, from its request to the next one', () => {
    expect(turnWindow(list, 3)).toEqual([100, 899])
    expect(turnWindow(list, 5)).toEqual([900, undefined])
    expect(turnWindow(list, 99)).toBeNull()
  })
  it('belongs to the final answer only', () => {
    expect(turnWindow([entry(1, 'message', 'user', 100), entry(2, 'send-message', 'assistant', 200)], 2)).toBeNull()
  })
  it('counts only this bot and never invents a price', () => {
    expect(turnCost([row('a', 1000, 20, 0.024), row('b', 9, 9, 5)], 'a')).toEqual({ usd: 0.024, partial: false, tokens: 1020 })
    expect(turnCost([row('a', 1000, 20, null)], 'a')).toEqual({ usd: null, partial: false, tokens: 1020 })
    expect(turnCost([row('a', 1000, 20, 0.01, true)], 'a')?.partial).toBe(true)
    expect(turnCost([row('b', 9, 9, 5)], 'a')).toBeNull()
  })
})
