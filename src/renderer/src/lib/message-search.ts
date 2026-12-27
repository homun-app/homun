import type { Agent, GroupInfo, SandbotApi, TranscriptEntry } from '../../../shared/types'
import { modelEnvelopes, parseSubagentBrief } from '../../../shared/agent-message'
import { chatRowHidden, isBotReplyEntry } from './chat-rows'
import { openingRowFor } from './opening-rows'
import { excerpt } from './excerpt'

type Source = { id: string | number; name: string }
export type Hit = Source & { post: number; time: number; preview: string }

export function sources(agents: Agent[], groups: GroupInfo[]): Source[] {
  return [
    ...agents.filter(a => !a.parentId && !a.archivedAt && !a.deletedAt),
    ...groups.filter(g => !g.archivedAt && !g.deletedAt)
  ].map(({ id, name }) => ({ id, name }))
}

export function visibleText(e: TranscriptEntry): boolean {
  if (e.meta?.taskId || e.meta?.groupId || e.meta?.agentSend ||
    chatRowHidden(e, { showReasoning: false, debugSteps: false })) return false
  if (e.kind === 'message' && e.role === 'user') {
    return openingRowFor(e).kind === 'user' && !parseSubagentBrief(e.content) && !modelEnvelopes(e.content).length
  }
  const payload = e.meta?.message as { type?: string } | undefined
  return isBotReplyEntry(e) && (!payload || payload.type === 'text')
}

/** Looks when the person stops typing. The function it returns drops that look, before it starts or while it runs. */
export function searchSoon<T>(look: (stale: () => boolean) => Promise<T>, done: (found: T) => void, pause = 250): () => void {
  let stale = false
  const timer = setTimeout(() => { void look(() => stale).then((found) => { if (!stale) done(found) }) }, pause)
  return () => { stale = true; clearTimeout(timer) }
}

// Read only through the same desktop API as an opened chat. Discard each
// transcript before fetching the next. No search terms or index on disk.
export async function searchMessages(api: Pick<SandbotApi, 'groupMessages' | 'getEntries'>,
  scope: Source[], query: string, cancelled: () => boolean) {
  const hits: Hit[] = []
  let incomplete = false
  let more = false
  for (const source of scope) {
    if (cancelled()) break
    const add = (post: number, time: number, body: string) => {
      if (hits.length === 25 && time < hits[24].time && more) return
      const preview = excerpt(body, query)
      if (!preview) return
      hits.push({ ...source, post, time, preview })
      hits.sort((a, b) => b.time - a.time || b.post - a.post)
      if (hits.length > 25) { hits.pop(); more = true }
    }
    try {
      if (typeof source.id === 'number') {
        const posts = await api.groupMessages(source.id)
        if (cancelled()) break
        for (const m of posts) {
          if (m.groupId === source.id && !m.packet && !m.privateReply && !m.mission &&
            (m.authorKind === 'agent' || m.authorKind === 'user')) add(m.id, m.createdAt, m.text)
        }
      } else {
        const entries = await api.getEntries(source.id)
        if (cancelled()) break
        for (const e of entries) {
          if (e.agentId === source.id && visibleText(e)) add(e.id, e.createdAt, e.content)
        }
      }
    } catch { incomplete = true }
  }
  return { hits, incomplete, more }
}
