import { describe, expect, it } from 'vitest'
import type { TranscriptEntry } from '../../../shared/types'
import { groupDecisions } from '../lib/decision-rows'
import { groupChatRows } from '../lib/notice-rows'
import { chatRowHidden } from '../lib/chat-rows'

const approval = (id: number, status = 'allowed'): TranscriptEntry => ({
  id, createdAt: id, agentId: 'a', role: 'system', kind: 'approval', content: '',
  meta: { approvalId: String(id), status }
})
const card = (id: number, type: string, meta = {}): TranscriptEntry => ({
  ...approval(id), kind: 'send-message', role: 'assistant', meta: { message: { type }, ...meta }
})
const view = (entries: TranscriptEntry[]) => groupDecisions(groupChatRows(
  entries.filter(e => !chatRowHidden(e, { showReasoning: false, debugSteps: false }))
))

describe('chat decision history', () => {
  it('keeps nine decisions in order even across hidden widget replies and turn markers', () => {
    const rows = [
      approval(1), card(2, 'widget', { respondedValue: 'A' }),
      card(5, 'widget', { respondedValue: ['B'] }), card(6, 'fill', { status: 'allowed' }),
      approval(7), approval(8), card(9, 'widget', { respondedValue: 'C' }), approval(10), approval(11)
    ]
    const result = view([...rows.slice(0, 2),
      { ...approval(3), kind: 'event', meta: { turnEnd: 'WAITING' } },
      { ...approval(4), kind: 'message', role: 'user', meta: { respondedTo: 2 } },
      ...rows.slice(2)])
    expect(result).toEqual([{ kind: 'decisions', entries: rows }])
  })

  it('keeps actionable, failed and conversational rows visible between runs', () => {
    const boundaries: TranscriptEntry[] = [
      approval(3, 'pending'), approval(3, 'denied'), approval(3, 'expired'),
      card(3, 'widget'), card(3, 'fill', { status: 'pending' }), card(3, 'text'),
      { ...approval(3), kind: 'message', role: 'user', meta: null },
      { ...approval(3), kind: 'notice', meta: { ui: { id: 'notice.modelError' } } }
    ]
    for (const boundary of boundaries) {
      expect(view([approval(1), approval(2), boundary, approval(4), approval(5)]))
        .toMatchObject([{ kind: 'decisions' }, { kind: 'row', entry: boundary }, { kind: 'decisions' }])
    }
  })

  it('keeps single decisions inline and separates owners', () => {
    expect(view([approval(1), { ...approval(2), agentId: 'b' }]).map(i => i.kind)).toEqual(['row', 'row'])
    expect(view([card(1, 'secure-input', { status: 'allowed' }),
      { ...approval(2), meta: { autoApproved: true } }])).toMatchObject([{ kind: 'decisions' }])
  })

  it('gathers what you refused on a line of its own, apart from what you allowed', () => {
    const rows = [approval(1, 'allowed'), approval(2, 'allowed'), approval(3, 'denied'), approval(4, 'denied'), approval(5, 'denied'), approval(6, 'pending'), approval(7, 'denied')]
    const out = groupDecisions(rows.map((entry) => ({ kind: 'row' as const, entry, repeat: 1 })))
    expect(out.map((x) => x.kind === 'decisions' ? [x.entries.length, !!x.refused] : x.kind)).toEqual([[2, false], [3, true], 'row', 'row'])
  })
})
