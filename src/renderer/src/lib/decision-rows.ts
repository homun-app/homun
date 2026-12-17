import type { TranscriptEntry } from '../../../shared/types'
import type { ChatTimelineItem } from './notice-rows'

export type DecisionGroup = { kind: 'decisions'; entries: TranscriptEntry[] }

function settled(entry: TranscriptEntry): boolean {
  const m = entry.meta
  if (!m) return false
  if (entry.kind === 'approval') return !!m.autoApproved || (!!m.approvalId && m.status === 'allowed')
  if (entry.kind !== 'send-message' || m.agentSend) return false
  const type = (m.message as { type?: string } | undefined)?.type
  if (type === 'widget') return m.respondedValue !== undefined
  return (type === 'fill' || type === 'secure-input') && m.status === 'allowed'
}

// Work on visible rows only. A refusal, expiry, pending request or actual
// conversation breaks the run. Never merge duplicates or rewrite the log.
export function groupDecisions(items: ChatTimelineItem[]): (ChatTimelineItem | DecisionGroup)[] {
  const result: (ChatTimelineItem | DecisionGroup)[] = []
  for (const item of items) {
    if (item.kind === 'row' && settled(item.entry)) {
      const prev = result.at(-1)
      if (prev?.kind === 'decisions' && prev.entries[0]!.agentId === item.entry.agentId) {
        prev.entries.push(item.entry)
        continue
      }
      if (prev?.kind === 'row' && prev.entry.agentId === item.entry.agentId && settled(prev.entry)) {
        result[result.length - 1] = { kind: 'decisions', entries: [prev.entry, item.entry] }
        continue
      }
    }
    result.push(item)
  }
  return result
}
