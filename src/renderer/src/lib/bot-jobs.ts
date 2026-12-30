// The jobs of one bot for its right column, from what is already written: its tasks, the runs of its
// routines, its helpers and what it is doing in the chat right now. Pure, and nothing here is a forecast.
import { modelEnvelopeDisplay } from '../../../shared/agent-message'
import type { GlobalActivityData, MemberWork, MemberWorkStep, SubagentInfo, TaskInfo, TranscriptEntry } from '../../../shared/types'
import { activityRows, type ActivityRow } from './activity-rows'
import { refInfo } from '../../../shared/browser-ref'
import { composioArgsOf, hostOf, targetOfArguments } from './activity'
import { chatRowHidden } from './chat-rows'
import { openingRowFor, routineTitleOf } from './opening-rows'

export type JobGroup = 'waiting' | 'working' | 'done'

export interface BotJob {
  key: string
  title: string
  group: JobGroup
  /** how it ended, or what it is doing, in the words of «Attività» */
  row: ActivityRow
  /** the job the bot has in its hands: the live screen and the current action are its own */
  now: boolean
  from: { kind: 'task' | 'helper' | 'chat' } | { kind: 'routine'; id?: number } | { kind: 'bot'; name: string }
  helper?: SubagentInfo
  /** what was written while it did it; a helper has its own transcript */
  entries: TranscriptEntry[]
}

/** Writing to you, asking you and closing the job are not steps: they are already in sight. */
const NOT_STEPS = new Set(['send_to_user', 'ask_user', 'pass', 'post_to_group', 'find_tools', 'use_tool', 'update_task',
  // giving work to a helper is not work of its own: the job is the helper's
  'spawn_subagent', 'message_subagent', 'check_subagent', 'stop_subagent', 'update_job', 'wake_parent', 'update_self'])
/** A word to a job on the way, or a look at how it goes and at what it wrote so far, is part of that job. */
const TO_A_JOB = new Set(['spawn_subagent', 'message_subagent', 'check_subagent', 'stop_subagent'])
const LOOKS = new Set(['read_document', 'recall_memory', 'update_memory', 'search_history', 'read_result'])
const aboutAJob = (written: readonly TranscriptEntry[], steps: readonly MemberWorkStep[]): boolean =>
  steps.every((s) => s.failed || LOOKS.has(s.tool)) && written.some((e) => e.kind === 'tool-call' && TO_A_JOB.has(e.content))
const LATEST = 20

const groupOf = (status: ActivityRow['status']): JobGroup => status === 'waiting' ? 'waiting' : status === 'running' ? 'working' : 'done'

/** A message that starts something of its own in the chat of the bot. The other wake-ups go on with what was there. */
function starts(e: TranscriptEntry): boolean {
  if (e.kind !== 'message' || e.role !== 'user') return false
  const kind = openingRowFor(e).kind
  return e.meta?.initiator === 'ROUTINE' || kind === 'agent' || (kind === 'user' && e.meta?.respondedTo === undefined)
}

/** What you add while the bot works belongs to the job in its hands: it does not close it, and does not rename it. */
const opens = (e: TranscriptEntry): boolean => starts(e) && typeof e.meta?.revisionOf !== 'number'

const elsewhere = (e: TranscriptEntry): boolean => [e.meta?.groupId, e.meta?.squadId, e.meta?.missionRoot].some((v) => v !== undefined && v !== null)
const taskOf = (e: TranscriptEntry): number | null => typeof e.meta?.taskId === 'number' ? e.meta.taskId : null

const TITLE_MAX = 48

/** The first line of a request as a name: an address becomes its site, and it stops at a whole word. The request itself stays inside the job. */
export function jobTitle(request: string): string {
  const line = request.trim().split('\n')[0]!.replace(/https?:\/\/\S+/gi, (url) => hostOf(url)?.replace(/^www\./, '') ?? url).trim()
  if (line.length <= TITLE_MAX) return line
  const cut = line.slice(0, TITLE_MAX)
  const space = cut.lastIndexOf(' ')
  return `${(space > 0 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, '')}…`
}

/** Whether it was you who stopped it. */
export function stoppedByYou(written: readonly TranscriptEntry[]): boolean {
  return written.findLast((e) => e.kind === 'event' && typeof e.meta?.turnEnd === 'string')?.meta?.stoppedByUser === true
}

/** How a request in the chat ended, from the mark its last turn left. Only the last one can still wait for an answer. */
function endOf(written: readonly TranscriptEntry[], last: boolean): ActivityRow['status'] {
  const meta = written.findLast((e) => e.kind === 'event' && typeof e.meta?.turnEnd === 'string')?.meta
  if (meta?.turnEnd === 'AWAITING_USER' && last) return 'waiting'
  if (meta?.turnEnd === 'SUPERSEDED') return 'cancelled'
  if (meta?.turnEnd === 'STOPPED') return meta.stoppedByUser === true || meta.stopReason === 'interrupt' ? 'cancelled' : 'failed'
  return 'done'
}

const wroteIt = (e: TranscriptEntry): boolean => e.kind === 'message' && e.role === 'user' && !e.meta?.initiator && !e.meta?.fromAgentId

/** Your last words, while the bot is still on them: until its turn ends, or a job of their own takes them on. */
export function justAsked(entries: readonly TranscriptEntry[], sent: readonly TranscriptEntry[] = []): TranscriptEntry | null {
  const waiting = sent.at(-1)
  if (waiting) return waiting
  const chat = entries.filter((e) => taskOf(e) === null && !elsewhere(e))
  const at = chat.findLastIndex((e) => e.kind === 'message' && e.role === 'user')
  if (at < 0 || !wroteIt(chat[at]!)) return null
  const taken = chat.slice(at + 1).some((e) => (e.kind === 'tool-call' && TO_A_JOB.has(e.content)) || typeof e.meta?.turnEnd === 'string')
  return taken ? null : chat[at]!
}

/** Where a job opened from the chat is now: what you had just asked may have become a job of its own, or gone to one on the way. */
export function jobAt(key: string | null, jobs: readonly BotJob[], entries: readonly TranscriptEntry[]): BotJob | undefined {
  const same = jobs.find((j) => j.key === key)
  if (same || !key?.startsWith('chat:')) return same
  const id = Number(key.slice(5))
  // words not read yet have no number of their own: they are the last ones
  const at = id < 0 ? entries.findLastIndex(wroteIt) : entries.findIndex((e) => e.id === id)
  if (at < 0) return undefined
  const next = entries.findIndex((e, i) => i > at && opens(e))
  const after = entries.slice(at + 1, next < 0 ? undefined : next)
  const helper = after.map((e) => cardOf(e) ?? (e.kind === 'tool-call' && e.content === 'message_subagent' ? argumentsOf(e).id : undefined)).find((x) => typeof x === 'string')
  return jobs.find((j) => j.key === `chat:${entries[at]!.id}` || (helper !== undefined && j.key === `helper:${String(helper)}`)) ?? jobs.find((j) => j.entries.some((e) => e.id === entries[at]!.id))
}

function argumentsOf(e: TranscriptEntry): Record<string, unknown> {
  try {
    const read: unknown = JSON.parse(String(e.meta?.arguments ?? '{}'))
    return read && typeof read === 'object' ? read as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

const cardOf = (e: TranscriptEntry): string | undefined => {
  const message = e.meta?.message as { type?: string; subagentId?: string } | undefined
  return message?.type === 'subagent' ? message.subagentId : undefined
}

/** The words of yours behind what the bot told a job: what it wrote for the job itself is not for you to read. */
export function yourWords(chat: readonly TranscriptEntry[], helper: string, told?: TranscriptEntry): TranscriptEntry | null {
  const text = told && modelEnvelopeDisplay(told.content)
  const at = told === undefined ? chat.findIndex((e) => cardOf(e) === helper)
    : chat.findLastIndex((e) => {
      if (e.kind !== 'tool-call' || e.content !== 'message_subagent') return false
      const said = argumentsOf(e)
      return said.id === helper && String(said.text ?? '').trim() === text
    })
  // what a job brings back is not a request: the one before it still is
  const asked = chat.slice(0, Math.max(0, at)).findLast((e) => e.kind === 'message' && e.role === 'user' && e.meta?.initiator !== 'SUBAGENTS_DONE')
  return asked && wroteIt(asked) ? asked : null
}

/** The last words of a finished job for you. Without them, what it told the bot: no internal names, and only the start when a document says the rest. */
export function jobClosing(entries: readonly TranscriptEntry[], summary: string | null, document: boolean): string | null {
  const end = entries.findLast((e) => e.kind === 'tool-call' && e.content === 'wake_parent')
  const closing = end ? argumentsOf(end).closing : undefined
  const own = typeof closing === 'string' ? closing.trim() : ''
  const text = (own || (summary ?? '')).replace(/\s*\(?\b(?:lib|sub)_[0-9a-z]+\b(?: v\d+)?\)?/g, '').replace(/#{1,6} +/g, '').trim()
  return (!own && document ? text.split(/\n\s*\n/)[0]! : text) || null
}

export function botJobs({ agentId, entries, tasks, subagents, data, state, sent, latest: many = LATEST }: {
  agentId: string
  entries: readonly TranscriptEntry[]
  tasks: readonly TaskInfo[]
  subagents: readonly SubagentInfo[]
  /** null until it is read: who started a task and the runs of the routines */
  data: GlobalActivityData | null
  /** what the bot is doing as a whole */
  state: 'still' | 'working' | 'waiting'
  /** what you have just written and the bot has not read yet; without it, only what is written counts */
  sent?: readonly TranscriptEntry[]
  /** how many finished jobs to keep */
  latest?: number
}): BotJob[] {
  const automatic = new Map(data?.tasks.map((t) => [t.id, t.automatic]))
  const rows = activityRows({
    tasks: tasks.filter((t) => t.agentId === agentId).map((t) => ({ ...t, automatic: automatic.get(t.id) ?? 0 })),
    runs: data?.runs.filter((r) => r.agentId === agentId) ?? [],
    waiting: []
  }, 'all', '')
  const chat = entries.filter((e) => taskOf(e) === null && !elsewhere(e))
  const opened = chat.flatMap((e, i) => opens(e) ? [i] : [])
  const from = (at: number): TranscriptEntry[] => chat.slice(at, opened.find((i) => i > at) ?? chat.length)
  const last = entries.findLast((e) => e.kind === 'message' && e.role === 'user')
  const busy = state !== 'still' && last !== undefined && !elsewhere(last)
  const inTask = busy ? taskOf(last) : null
  const latest = busy && inTask === null ? opened.at(-1) : undefined
  const live = state === 'waiting' ? 'waiting' as const : 'running' as const
  const runs = new Map(data?.runs.map((r) => [`run:${r.id}`, r]))
  let shown = false

  const jobs = rows.map((row): BotJob => {
    const run = runs.get(row.key)
    if (!run) {
      const now = row.taskId === inTask && groupOf(row.status) !== 'done'
      const status = now && live === 'waiting' ? live : row.status
      return { key: row.key, title: row.title, group: groupOf(status), row: { ...row, status }, now, from: row.routine ? { kind: 'routine' } : { kind: 'task' }, entries: entries.filter((e) => taskOf(e) === row.taskId) }
    }
    // the run is written as it starts: its message is the first with that title from then on
    const at = opened.find((i) => routineTitleOf(chat[i]!.meta) === run.title && chat[i]!.createdAt >= run.startedAt - 5000 && chat[i]!.createdAt <= (run.endedAt ?? Infinity))
    const now = at !== undefined && at === latest && run.endedAt === null
    if (now) shown = true
    const status = now ? live : row.status
    return { key: row.key, title: row.title, group: groupOf(status), row: { ...row, status }, now, from: { kind: 'routine', id: run.routineId }, entries: at === undefined ? [] : from(at) }
  })

  for (const at of opened) {
    // what a job brings back is about that job, not about the last thing you said: only a question for you stays in sight here
    const whole = from(at)
    const back = whole.findIndex((e) => e.meta?.initiator === 'SUBAGENTS_DONE')
    const now = at === latest && (back < 0 || live === 'waiting')
    if (now && shown) continue
    const opening = chat[at]!
    const routine = opening.meta?.initiator === 'ROUTINE'
    const written = back < 0 || now ? whole : whole.slice(0, back)
    // what is over stays, if the bot did something for it: words alone are a conversation, and a routine has its own runs
    // and the chat that is only answering, or handing work over, is not a job either: its sign is in the chat
    const did = jobWork('', written, false).steps
    if (did.length === 0 || aboutAJob(written, did) ? !(now && live === 'waiting') && !(now && routine) : !now && routine) continue
    const status = now ? live : endOf(written, at === opened.at(-1))
    const title = routine ? routineTitleOf(opening.meta) ?? '' : jobTitle(modelEnvelopeDisplay(opening.content))
    jobs.push({
      key: `chat:${opening.id}`, title, group: groupOf(status), now, entries: written,
      from: routine ? { kind: 'routine' } : opening.meta?.fromAgentId ? { kind: 'bot', name: String(opening.meta.fromAgentName ?? '') } : { kind: 'chat' },
      row: { key: `chat:${opening.id}`, kind: routine ? 'routine' : 'task', agentId, title, status, at: now ? opening.createdAt : written.at(-1)!.createdAt, startedAt: opening.createdAt, summary: null, reason: null, taskId: null, routine }
    })
  }

  // what you have just asked is in sight at once, under your own words, before the bot knows who will do it
  const asked = sent && ((state === 'working' && inTask === null) || sent.length > 0) ? justAsked(entries, sent) : null
  if (asked && !jobs.some((j) => j.now)) {
    const title = jobTitle(modelEnvelopeDisplay(asked.content))
    jobs.push({
      key: `chat:${asked.id}`, title, group: 'working', now: true, from: { kind: 'chat' }, entries: [asked],
      row: { key: `chat:${asked.id}`, kind: 'task', agentId, title, status: 'running', at: asked.createdAt, startedAt: asked.createdAt, summary: null, reason: null, taskId: null, routine: false }
    })
  }

  for (const helper of subagents) {
    if (helper.parentId !== agentId) continue
    const open = helper.status === 'queued' || helper.status === 'running'
    const status: ActivityRow['status'] = open ? (helper.agentStatus === 'paused-for-approval' || helper.pendingApprovals.length > 0 ? 'waiting' : 'running')
      : helper.status === 'done' ? 'done' : helper.status === 'failed' || helper.status === 'expired' ? 'failed' : 'cancelled'
    jobs.push({
      key: `helper:${helper.id}`, title: helper.title, group: groupOf(status), now: helper.status === 'running', from: { kind: 'helper' }, helper, entries: [],
      row: { key: `helper:${helper.id}`, kind: 'task', agentId: helper.id, title: helper.title, status, at: helper.finishedAt ?? helper.createdAt, startedAt: helper.startedAt ?? helper.createdAt, summary: helper.summary, reason: null, taskId: null, routine: false }
    })
  }
  const newest = (a: BotJob, b: BotJob): number => b.row.at - a.row.at
  return [
    ...jobs.filter((j) => j.group === 'waiting').sort(newest),
    ...jobs.filter((j) => j.group === 'working').sort((a, b) => Number(b.now) - Number(a.now) || newest(a, b)),
    ...jobs.filter((j) => j.group === 'done').sort(newest).slice(0, many)
  ]
}

const isPage = (e: TranscriptEntry): boolean => e.kind === 'tool-result' && e.content.includes('[ref=')

/** The page the browser was left on when a job began: a request that goes on with the one before starts from there. */
export function pageBefore(all: readonly TranscriptEntry[], job: readonly TranscriptEntry[]): string | null {
  const first = job[0]
  return first ? all.findLast((e) => e.id < first.id && isPage(e))?.content ?? null : null
}

const LABEL_MAX = 40

function labelOf(tool: string, input: string | undefined, page: string | null): string {
  if (!input || !page || !tool.startsWith('browser_')) return ''
  try {
    const ref = (JSON.parse(input) as { ref?: unknown }).ref
    const name = typeof ref === 'string' ? refInfo(page, ref)?.name.trim() ?? '' : ''
    return name.length > LABEL_MAX ? `${name.slice(0, LABEL_MAX - 1).trimEnd()}…` : name
  } catch {
    return ''
  }
}

/** What the daemon writes on a step you stopped, or put other words in the place of: it did not run, and nothing went wrong. */
const YOUR_CHOICE = new Set(['Superseded by a new user message', 'Interrupted by the user'])

/** The steps really taken, in the shape the column already draws. */
export function jobWork(key: string, entries: readonly TranscriptEntry[], running: boolean, before: string | null = null): MemberWork {
  const calls = new Map<unknown, MemberWorkStep>()
  const steps: MemberWorkStep[] = []
  // the last page it read: an action names an element by its mark there
  let page = before
  for (const e of entries) {
    const meta = e.meta ?? {}
    if (e.kind === 'tool-call' && !NOT_STEPS.has(e.content)) {
      const input = typeof meta.arguments === 'string' ? meta.arguments : undefined
      const args = composioArgsOf(e.content, input)
      const label = labelOf(e.content, input, page)
      const step: MemberWorkStep = { tool: e.content, target: e.content.startsWith('mcp__') ? e.content.split('__')[1] ?? '' : targetOfArguments(input), at: e.createdAt, doneAt: null, failed: false,
        ...(typeof meta.mcpApp === 'string' ? { app: meta.mcpApp } : {}), ...(args ? { args } : {}), ...(label ? { label } : {}) }
      steps.push(step)
      if (meta.id !== undefined) calls.set(meta.id, step)
    } else if (e.kind === 'tool-result') {
      const step = calls.get(meta.callId)
      if (step?.tool.startsWith('browser_') && isPage(e)) page = e.content
      if (step && YOUR_CHOICE.has(e.content)) step.stopped = true
      else if (step) { step.doneAt = e.createdAt; step.failed = meta.error === true || meta.notRun === true }
    }
  }
  return { key, message: null, startedAt: entries[0]?.createdAt ?? null, endedAt: running ? null : entries.at(-1)?.createdAt ?? null, running, steps }
}

/** What was said in a job, by you and by the bot. The first message is what was asked. */
export function jobTalk(entries: readonly TranscriptEntry[]): TranscriptEntry[] {
  return entries.filter((e) => (e.kind === 'send-message' || (e.kind === 'message' && (e.role === 'assistant' || starts(e) || e === entries[0]))) &&
    e.content.trim() !== '' && !(e !== entries[0] && chatRowHidden(e, { showReasoning: false, debugSteps: false })))
}
