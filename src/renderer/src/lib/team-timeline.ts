// What the chat of a team shows in the centre, on the mockups approved on 27 December 2026: the words of
// the coordinator, and who worked as a chip that opens their work in the right column. The words of a
// specialist stay in full whenever nobody has answered in their place: an answer is never lost.
import type { GroupMessageInfo } from '../../../shared/types'

export interface RelayPayload { to?: string; toName?: string; text?: string; reply?: boolean }
export function relayOf(m: Pick<GroupMessageInfo, 'text'>): RelayPayload {
  try { return JSON.parse(m.text) as RelayPayload } catch { return { text: m.text } }
}

export interface Chip { id: string; name: string }
/** For each message that is not shown in full: the chip it becomes, or null when another row stands for it. */
export function teamTimeline(messages: readonly GroupMessageInfo[], coordinatorId: string | null, working: ReadonlySet<string> = new Set()): Map<number, Chip | null> {
  const folded = new Map<number, Chip | null>()
  const rounds: GroupMessageInfo[][] = [[]]
  for (const m of messages) {
    if (m.authorKind === 'user') rounds.push([])
    rounds.at(-1)!.push(m)
  }
  rounds.forEach((round, n) => {
    const words = (m: GroupMessageInfo): boolean => m.authorKind === 'agent' && !m.mission && !m.privateReply && !m.summary
    // while the team is still at work the coordinator has yet to answer
    const answering = n === rounds.length - 1 && working.size > 0
    const lastWord = round.findLastIndex((m) => m.authorKind === 'agent' && m.authorId === coordinatorId)
    const party = (m: GroupMessageInfo): Chip | null => {
      const { to, toName } = relayOf(m)
      return to && to !== coordinatorId ? { id: to, name: toName ?? '' } : m.authorId ? { id: m.authorId, name: m.authorName } : null
    }
    const asked = new Set<string>()
    // who speaks in full in this round needs no chip
    const heard = new Set<string>()
    round.forEach((m, i) => {
      if (m.authorKind === 'relay') { const who = party(m); if (who) asked.add(who.id) }
      else if (words(m) && m.authorId && m.authorId !== coordinatorId && !(asked.has(m.authorId) && (answering || i < lastWord))) heard.add(m.authorId)
    })
    asked.clear()
    const shown = new Set<string>()
    round.forEach((m, i) => {
      let who: Chip | null = null
      if (m.authorKind === 'relay') {
        who = party(m)
        if (!who) return
        asked.add(who.id)
      } else if (words(m) && m.authorId && m.authorId !== coordinatorId && asked.has(m.authorId) && (answering || i < lastWord)) who = { id: m.authorId, name: m.authorName }
      else return
      const other = heard.has(who.id) || shown.has(who.id) || (n === rounds.length - 1 && working.has(who.id))
      shown.add(who.id)
      folded.set(m.id, other ? null : who)
    })
  })
  return folded
}
