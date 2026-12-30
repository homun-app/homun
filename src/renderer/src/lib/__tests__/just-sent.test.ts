// A message is in sight from the moment it leaves, and only once.
import { describe, expect, it } from 'vitest'
import type { TranscriptEntry } from '../../../../shared/types'
import { formatSubagentUserMessage } from '../../../../shared/agent-message'
import { unread, yoursInJob } from '../just-sent'

const row = (id: number, content: string, meta: object = {}): TranscriptEntry => ({ id, agentId: 'a', kind: 'message', role: 'user', content, meta, createdAt: id }) as never
const sent = (id: number, text: string, after = 10): Parameters<typeof unread>[0][number] => ({ id, text, at: 1, after })

describe('a message just sent', () => {
  it('stays until the bot reads it', () => {
    expect(unread([sent(1, 'Dopo le 8')], [row(9, 'Dopo le 8'), row(11, 'Altro')])).toHaveLength(1)
    expect(unread([sent(1, 'Dopo le 8')], [row(11, 'Dopo le 8', { revisionOf: 3 })])).toEqual([])
  })
  it('is read inside a job when the job has it, not when its bot says the same', () => {
    expect(unread([sent(1, 'Chiudi così')], [row(11, 'Chiudi così')], yoursInJob)).toHaveLength(1)
    expect(unread([sent(1, 'Chiudi così')], [row(11, formatSubagentUserMessage('Chiudi così'), { initiator: 'AGENT' })], yoursInJob)).toEqual([])
  })
  it('matches equal messages one by one, and never the words of another bot', () => {
    expect(unread([sent(1, 'Sì'), sent(2, 'Sì')], [row(11, 'Sì')]).map((m) => m.id)).toEqual([2])
    expect(unread([sent(1, 'Sì')], [row(11, 'Sì', { fromAgentId: 'b' })])).toHaveLength(1)
  })
})
