import { describe, expect, it } from 'vitest'
import { auxiliaryHistory } from '../auxiliary-history'
import type { TranscriptEntry } from '../../../shared/types'

type E = TranscriptEntry
const e = (id: number, kind: E['kind'], role: E['role'], meta: Record<string, unknown> | null = null): E =>
  ({ id, agentId: 'a1', kind, role, content: `c${id}`, meta, createdAt: id })
const ids = (r: E[]) => r.map((x) => x.id)

describe('auxiliaryHistory', () => {
  it('question: user + assistant send-message in eligible context, dropping held/agentSend', () => {
    expect(ids(auxiliaryHistory([
      e(1, 'send-message', 'assistant'), e(2, 'message', 'user'), e(3, 'send-message', 'assistant'),
      e(4, 'send-message', 'assistant', { held: true }), e(5, 'tool-call', 'assistant'),
      e(6, 'message', 'user', { taskId: 't' }), e(7, 'send-message', 'assistant'), e(8, 'message', 'user'),
      e(9, 'send-message', 'assistant', { agentSend: true }), e(10, 'send-message', 'assistant'),
    ], 'question'))).toEqual([2, 3, 8, 10])
  })
  it('routine: only user messages and tool-calls until excluded', () => {
    expect(ids(auxiliaryHistory([
      e(1, 'message', 'user'), e(2, 'send-message', 'assistant'), e(3, 'tool-call', 'assistant'), e(4, 'message', 'assistant'),
      e(5, 'message', 'user', { routineTitle: 'R' }), e(6, 'tool-call', 'assistant'), e(7, 'message', 'user', { fromAgentId: 'a2' }),
      e(8, 'tool-call', 'assistant'), e(9, 'event', 'assistant'),
    ], 'routine'))).toEqual([1, 3])
  })
  it('volume: last 20 (question) / 40 (routine) after filtering', () => {
    const all = Array.from({ length: 100 }, (_, i) => e(i + 1, i % 2 ? 'tool-call' : 'message', i % 2 ? 'assistant' : 'user'))
    expect(ids(auxiliaryHistory(all, 'question'))).toEqual(Array.from({ length: 20 }, (_, i) => 61 + i * 2))
    expect(ids(auxiliaryHistory(all, 'routine'))).toEqual(Array.from({ length: 40 }, (_, i) => 61 + i))
  })
})
it.each([{ groupId: 7 }, { groupChain: [2] }, { missionRoot: 8 }, { initiator: 'LOOK_AROUND' }])(
  'excludes unmarked replies following a scoped opening %o', meta => {
    const history = [e(1, 'message', 'user'), e(2, 'message', 'user', meta), e(3, 'send-message', 'assistant'), e(4, 'tool-call', 'assistant')]
    expect(ids(auxiliaryHistory(history, 'question'))).toEqual([1])
    expect(ids(auxiliaryHistory(history, 'routine'))).toEqual([1])
  })
