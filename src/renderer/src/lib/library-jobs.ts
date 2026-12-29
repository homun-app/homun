// Every job of every bot for the Library (mockups approved on 29 December 2026): what you asked in a chat
// or in a team, the tasks and the runs of the routines. The same reading as the right column of a bot. Pure.
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { modelEnvelopeDisplay } from '../../../shared/agent-message'
import type { GlobalActivityData, TaskInfo, TranscriptEntry } from '../../../shared/types'
import { activityDayGroups } from './activity-row'
import type { ActivityRow } from './activity-rows'
import { botJobs, jobTalk, jobTitle, stoppedByYou, type BotJob } from './bot-jobs'
import { previewLines } from './page-view'

export type JobFilter = 'all' | 'waiting' | 'running' | 'failed' | 'mine' | 'routines'

export interface LibraryJob {
  key: string
  /** the bot that does it; for a team its coordinator, null when there is none */
  agentId: string | null
  /** set when it was asked to a team */
  team?: { id: number; name: string; message: number }
  title: string
  group: BotJob['group']
  row: ActivityRow
  now: boolean
  from: 'you' | 'routine' | 'bot'
  /** the last thing the bot said, or the summary it left: one line */
  said: string | null
  stoppedByYou: boolean
}

/** What a bot is doing as a whole, from its status. */
export const botState = (status: string | undefined): 'still' | 'working' | 'waiting' =>
  status === 'paused-for-approval' ? 'waiting' : status === 'thinking' || status === 'running' ? 'working' : 'still'

const MANY = 100
const SAID_MAX = 160

function firstLine(text: string | null | undefined): string | null {
  const line = text ? previewLines(modelEnvelopeDisplay(text), '', 1)[0] : undefined
  if (!line) return null
  return line.length > SAID_MAX ? `${line.slice(0, SAID_MAX - 1).trimEnd()}…` : line
}

export function libraryJobs(data: GlobalActivityData, agents: ReadonlyArray<{ id: string; status?: string }>, waitingTeams: ReadonlySet<number> = new Set()): LibraryJob[] {
  const written = new Map<string, TranscriptEntry[]>()
  for (const e of data.requests ?? []) {
    const of = written.get(e.agentId)
    if (of) of.push(e)
    else written.set(e.agentId, [e])
  }
  const out: LibraryJob[] = []
  for (const agent of agents) {
    const jobs = botJobs({
      agentId: agent.id, entries: written.get(agent.id) ?? [], tasks: data.tasks as unknown as TaskInfo[], subagents: [], data, state: botState(agent.status), latest: MANY
    })
    for (const j of jobs) out.push({
      key: `${agent.id}/${j.key}`, agentId: agent.id, title: j.title, group: j.group, row: j.row, now: j.now,
      from: j.from.kind === 'routine' ? 'routine' : j.from.kind === 'bot' ? 'bot' : 'you',
      said: firstLine(j.row.summary ?? jobTalk(j.entries).findLast((e) => e.role !== 'user')?.content),
      stoppedByYou: stoppedByYou(j.entries)
    })
  }
  for (const team of data.teams ?? []) out.push(...teamJobs(team, data.requests ?? [], waitingTeams.has(team.id)))
  return out.sort((a, b) => rank(a) - rank(b) || b.row.at - a.row.at)
}

const rank = (j: LibraryJob): number => j.group === 'waiting' ? 0 : j.group === 'working' ? 1 : 2

/** What was asked to a team: a request, when somebody did something for it. The last one is the one going on. */
function teamJobs(team: NonNullable<GlobalActivityData['teams']>[number], entries: readonly TranscriptEntry[], waits: boolean): LibraryJob[] {
  const asked = team.messages.flatMap((m, i) => m.own ? [i] : [])
  const acts = entries.filter((e) => e.kind === 'tool-call' && Number(e.meta?.squadId) === team.id).map((e) => e.createdAt)
  return asked.flatMap((at, n): LibraryJob[] => {
    const opening = team.messages[at]!, next = asked[n + 1]
    const until = next === undefined ? Infinity : team.messages[next]!.at
    const now = next === undefined && (team.busy || waits)
    if (!now && !acts.some((x) => x >= opening.at && x < until)) return []
    const said = team.messages.slice(at + 1, next).findLast((m) => !m.own)
    const status: ActivityRow['status'] = !now ? 'done' : waits ? 'waiting' : 'running'
    const key = `team:${team.id}:${opening.id}`, title = jobTitle(opening.text)
    return [{
      key, title, agentId: team.coordinatorId, team: { id: team.id, name: team.name, message: opening.id }, now, from: 'you', stoppedByYou: false,
      group: !now ? 'done' : waits ? 'waiting' : 'working', said: firstLine(said?.text),
      row: { key, kind: 'task', agentId: team.coordinatorId ?? '', title, status, at: now ? opening.at : said?.at ?? opening.at, startedAt: opening.at, summary: null, reason: null, taskId: null, routine: false }
    }]
  })
}

export function matchesJob(j: LibraryJob, filter: JobFilter): boolean {
  switch (filter) {
    case 'all': return true
    case 'waiting': return j.group === 'waiting'
    case 'running': return j.group === 'working'
    case 'failed': return j.row.status === 'failed'
    case 'mine': return j.from === 'you'
    case 'routines': return j.from === 'routine'
  }
}

export interface LibraryGroup<T> { key: string; label: MessageDescriptor | string; items: T[] }

/** What is alive on top, then day by day. */
export function jobGroups(jobs: readonly LibraryJob[], now: number = Date.now()): LibraryGroup<LibraryJob>[] {
  const waiting = jobs.filter((j) => j.group === 'waiting'), working = jobs.filter((j) => j.group === 'working')
  return [
    ...(waiting.length ? [{ key: 'waiting', label: msg`Aspetta te`, items: waiting }] : []),
    ...(working.length ? [{ key: 'running', label: msg`In corso`, items: working }] : []),
    ...byDay(jobs.filter((j) => j.group === 'done'), (j) => j.row.at, now)
  ]
}

/** Things by day, the newest first. */
export function byDay<T>(items: readonly T[], at: (item: T) => number, now: number = Date.now()): LibraryGroup<T>[] {
  const sorted = [...items].sort((a, b) => at(b) - at(a))
  return activityDayGroups(sorted.map((item) => ({ item, startedAt: at(item) })), now).map((g) => ({ key: g.key, label: g.label, items: g.items.map((x) => x.item) }))
}
