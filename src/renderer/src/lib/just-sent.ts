// What you have just written, in sight at once. A bot at work reads a message at its next step, and one that
// is about to start may first shorten its memory: until then the words are yours, already in the chat.
import type { TranscriptEntry } from '../../../shared/types'
import { modelEnvelopeDisplay } from '../../../shared/agent-message'

export interface JustSent {
  id: number
  text: string
  at: number
  /** the last row of the chat when it left: the real message comes after it */
  after: number
}

const yours = (e: TranscriptEntry): boolean => e.kind === 'message' && e.role === 'user' && !e.meta?.initiator && !e.meta?.fromAgentId

/** What you wrote inside a job, not what its bot told it. */
export const yoursInJob = (e: TranscriptEntry): boolean => e.kind === 'message' && e.role === 'user' && e.content.startsWith('<messaggio_nel_lavoro>')

/** The messages the bot has not read yet. Two equal ones are matched one by one. */
export function unread(sent: readonly JustSent[], entries: readonly TranscriptEntry[], mine = yours): JustSent[] {
  const used = new Set<number>()
  return sent.filter((m) => {
    const read = entries.find((e) => e.id > m.after && !used.has(e.id) && mine(e) && modelEnvelopeDisplay(e.content) === m.text)
    if (read) used.add(read.id)
    return !read
  })
}

/** The same row it will have once it is read. */
export const sentRow = (agentId: string, m: JustSent): TranscriptEntry =>
  ({ id: -m.id, agentId, kind: 'message', role: 'user', content: m.text, meta: {}, createdAt: m.at }) as TranscriptEntry
