import { isDeepStrictEqual } from 'node:util'
import { nextCronRun } from '../../daemon/cron'
import { createRoutine, listRoutines } from '../store/db'
import { currentMission } from '../store/mission-context'

import { resolveTeammate, type TeamScope } from './team-member'

const fields = new Set(['target', 'action', 'recipient', 'name', 'schedule', 'timezone', 'prompt'])

export function routineProposal(owner: string, input: Record<string, unknown>, scope: TeamScope) {
  if (input.target !== 'routine' || input.action !== 'delegate' || Object.keys(input).some(k => !fields.has(k))) return null
  const read = (key: string) => typeof input[key] === 'string' ? input[key].trim() : ''
  const recipient = read('recipient'), title = read('name'), prompt = read('prompt')
  const schedule = read('schedule'), timezone = read('timezone')
  if (!recipient || !title || !prompt || !timezone || schedule.split(/\s+/).length !== 5) return null
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone })
    if (nextCronRun(schedule, Date.now(), timezone) === null) return null
  } catch { return null }
  const member = resolveTeammate(owner, recipient, scope)
  if (!member) return null
  return { ...member, owner, recipient, title, prompt, schedule, timezone, mission: scope.mission }
}

export type RoutineProposal = NonNullable<ReturnType<typeof routineProposal>>

// Only the turn loop can supply the approved snapshot. No await between
// rechecking live membership, looking for a retry and saving for the recipient.
export function saveDelegatedRoutine(owner: string, input: Record<string, unknown>, approved?: RoutineProposal) {
  const next = approved && routineProposal(owner, input, { groupId: approved.groupId, mission: currentMission() })
  if (!next || !isDeepStrictEqual(next, approved)) {
    return { output: 'No routine created. Approval or team membership is no longer valid.', meta: { denied: true } }
  }
  const { id, title, prompt, timezone, schedule, recipient } = next
  const existing = listRoutines(id).find(r => r.title === title && r.prompt === prompt &&
    r.timezone === timezone && r.schedule === schedule && !r.trigger)
  if (existing) return { output: `Identical routine already exists for ${recipient} (${existing.enabled ? 'active' : 'paused'}). No change.`, meta: {} }
  const routine = createRoutine(id, title, prompt, schedule, { enabled: 1, provenance: 'agent', timezone })
  return {
    output: `Created ACTIVE for ${recipient}: ${title}. The recipient runs it with their own permissions.`,
    meta: { automation: { action: 'create', id: routine.id, name: title + ' · ' + recipient, active: true, recipientId: id } }
  }
}
