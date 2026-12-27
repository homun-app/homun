import type { GroupMessageInfo, TranscriptEntry } from '../../../shared/types'

/** Where each work shows its cost: on the last thing it sent to this chat. The work in progress has no place yet. */
export function workSpots(entries: readonly TranscriptEntry[], busy: boolean): Map<number, string> {
  const last = new Map<string, number>()
  for (const e of entries) {
    if (typeof e.meta?.workKey !== 'string' || e.kind !== 'send-message' || e.role !== 'assistant') continue
    if (e.meta.taskId || e.meta.groupId || e.meta.held || e.meta.agentSend) continue
    last.set(e.meta.workKey, e.id)
  }
  const current = busy ? entries.findLast(e => typeof e.meta?.workKey === 'string')?.meta?.workKey : undefined
  return new Map([...last].filter(([work]) => work !== current).map(([work, id]) => [id, work]))
}

/** In a team chat, the last bot message of each request. */
export const teamSpots = (messages: readonly GroupMessageInfo[]): Map<number, string> =>
  new Map([...new Map(messages.flatMap(m => m.work ? [[m.work, m.id] as const] : []))].map(([work, id]) => [id, work]))

/** A plain answer shows the cost beside its bubble, any other card shows it underneath. */
export function plainAnswer(entry: TranscriptEntry): boolean {
  const type = (entry.meta?.message as { type?: string } | undefined)?.type
  return entry.kind === 'send-message' && (type === undefined || type === 'text')
}
