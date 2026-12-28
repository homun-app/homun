// What one bot did for one team, job by job: the actions already written in its history, never a guess and
// never a word of the model. Nothing of its private chats or of other teams goes in.
import type { MemberWork, MemberWorkStep } from '../../shared/types'
import { bornInTeam } from '../../shared/work-cost'
import { activityOf } from '../agent/loop-guard'
import { db, latestActions } from './db'
import { isGroupMember, missionTeam } from './groups'
import { activeJobForAgent } from './jobs'
import { workOf } from './work-context'

/** Writing to the team, or staying silent, is not a step: the words are already on the screen. */
const NOT_STEPS = new Set(['post_to_group', 'pass', 'find_tools', 'use_tool'])
const LATEST_WORKS = 20
// The column asks again every few seconds while a bot works, so a long history must not weigh.
const LATEST_ROWS = 3000

type Meta = { id?: unknown; callId?: unknown; error?: unknown; notRun?: unknown; mcpApp?: unknown; arguments?: unknown
  squadId?: unknown; workKey?: unknown; missionRoot?: unknown }

function inputOf(meta: Meta): Record<string, unknown> {
  try {
    const input: unknown = JSON.parse(String(meta.arguments ?? '{}'))
    return input && typeof input === 'object' ? input as Record<string, unknown> : {}
  } catch { return {} }
}

/** The latest jobs of a member for this team, oldest first. The one going on has `running`. */
export function memberWork(groupId: number, agentId: string): MemberWork[] {
  if (!isGroupMember(groupId, agentId)) return []
  const ofTeam = (mark: Meta): boolean => bornInTeam(mark, groupId) || missionTeam(mark.missionRoot) === groupId
  const blank = (key: string): MemberWork => {
    // the message of the team that opened it, to show the steps under what was asked
    const root = key.startsWith(`team:${groupId}:`) ? Number(key.split(':')[2]) : NaN
    return { key, message: Number.isSafeInteger(root) ? root : null, startedAt: null, endedAt: null, running: false, steps: [] }
  }
  const works = new Map<string, MemberWork>()
  const calls = new Map<unknown, MemberWorkStep>()
  const rows = latestActions(agentId, LATEST_ROWS)
  for (const e of rows) {
    const meta = (e.meta ?? {}) as Meta
    if (typeof meta.workKey !== 'string' || !ofTeam(meta)) continue
    let work = works.get(meta.workKey)
    if (!work) {
      works.set(meta.workKey, work = { ...blank(meta.workKey), startedAt: e.createdAt })
    }
    work.endedAt = e.createdAt
    if (e.kind === 'tool-call' && !NOT_STEPS.has(e.content)) {
      const { tool, target, app, args } = activityOf(e.content, inputOf(meta), typeof meta.mcpApp === 'string' ? meta.mcpApp : undefined)
      // what a command says stays in «Comandi», where it is asked for
      const step: MemberWorkStep = { tool, target: tool === 'run-command' || tool === 'comando_mac' ? '' : target, at: e.createdAt, doneAt: null, failed: false, ...(app ? { app } : {}), ...(args ? { args } : {}) }
      work.steps.push(step)
      if (meta.id !== undefined) calls.set(meta.id, step)
    } else if (e.kind === 'tool-result') {
      const step = calls.get(meta.callId)
      if (step) { step.doneAt = e.createdAt; step.failed = meta.error === true || meta.notRun === true }
    }
  }
  const job = activeJobForAgent(db(), agentId)
  if (job && ofTeam({ ...job.payload, missionRoot: job.payload.missionId, ...(job.payload.groupId === groupId ? { squadId: groupId } : {}) })) {
    const key = workOf(db(), job)
    const going = works.get(key) ?? blank(key)
    // it may have gone back to an older job: the one going on is the last
    works.delete(key)
    works.set(key, Object.assign(going, { running: true, endedAt: null }))
  }
  // the oldest job may have lost its beginning: better not told than told by half
  if (rows.length === LATEST_ROWS && works.size > 1) works.delete(works.keys().next().value!)
  return [...works.values()].slice(-LATEST_WORKS)
}
