import { expect, it } from 'vitest'
import type { TranscriptEntry } from '../../../../shared/types'
import { workSpots } from '../work-spots'

const entry = (id: number, work: string, meta: object = {}, kind = 'send-message') =>
  ({ id, agentId: 'a', kind, role: 'assistant', content: '', createdAt: id, meta: { workKey: work, ...meta } }) as unknown as TranscriptEntry

it('puts the cost of each job on the last thing it sent, once it is over', () => {
  const list = [entry(1, 'x'), entry(2, 'x', { message: { type: 'takeover-request' } }), entry(3, 'x', {}, 'event'),
    entry(4, 'y'), entry(5, 'y', { held: true }), entry(6, 'y', { taskId: 3 })]
  expect([...workSpots(list, false)]).toEqual([[2, 'x'], [4, 'y']])
  expect([...workSpots(list, true)]).toEqual([[2, 'x']])
})
