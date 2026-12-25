import { getAgent } from '../store/db'
import { groupMemberIds, groupsOfMember } from '../store/groups'

export type TeamScope = { groupId?: number; mission?: number }

function activeBot(id: string) {
  const bot = getAgent(id)
  return bot && !bot.parentId && bot.archivedAt == null && bot.deletedAt == null ? bot : null
}

export function coordinatedTeams(owner: string, scope: TeamScope) {
  if (!activeBot(owner)) return []
  return groupsOfMember(owner).filter(group =>
    group.coordinator_id === owner && (scope.groupId === undefined || scope.groupId === group.id) &&
    group.archived_at == null && group.deleted_at == null)
}

export function resolveTeammate(owner: string, recipient: string, scope: TeamScope) {
  const matches = coordinatedTeams(owner, scope).flatMap(group => {
    const ids = groupMemberIds(group.id, scope.mission)
    if (!ids.includes(owner)) return []
    return ids.filter(id => id !== owner && activeBot(id)?.name === recipient)
      .map(id => ({ id, groupId: group.id, team: group.name }))
  })
  if (matches.length !== 1) return null
  return matches[0]!
}
