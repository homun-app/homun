import type { Agent, GroupInfo } from '../../../shared/types'

type Bots = ReadonlyArray<Pick<Agent, 'id' | 'archivedAt' | 'deletedAt'>>

/** The members that can answer for the team: the engine refuses an archived or deleted bot. */
export function canCoordinate(group: Pick<GroupInfo, 'members'>, bots: Bots): GroupInfo['members'] {
  return group.members.filter((m) => bots.some((b) => b.id === m.agentId && !b.archivedAt && !b.deletedAt))
}
