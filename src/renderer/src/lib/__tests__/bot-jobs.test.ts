// The jobs of a bot come from what is written: nothing invented, nothing lost, the one in its hands on top.
import { describe, expect, it } from 'vitest'
import type { GlobalActivityData, SubagentInfo, TaskInfo, TranscriptEntry } from '../../../../shared/types'
import { formatSubagentParentMessage } from '../../../../shared/agent-message'
import { botJobs, jobAt, jobClosing, jobTalk, jobTitle, jobWork, pageBefore, yourWords } from '../bot-jobs'

let id = 0
const entry = (kind: string, role: string, content: string, meta: object = {}): TranscriptEntry =>
  ({ id: ++id, agentId: 'n', kind, role, content, meta, createdAt: id * 10_000 }) as never
const you = (text: string, meta: object = {}): TranscriptEntry => entry('message', 'user', text, meta)
const says = (text: string, meta: object = {}): TranscriptEntry => entry('send-message', 'assistant', text, { message: { type: 'text', text }, ...meta })
const task = (n: number, status: string, over: object = {}): TaskInfo => ({ id: n, agentId: 'n', title: `Lavoro ${n}`, status, createdAt: n, updatedAt: n, summary: null, ...over }) as never
const run = (n: number, over: object = {}): GlobalActivityData['runs'][number] => ({ id: n, routineId: 7, agentId: 'n', title: 'Novità', startedAt: 10_000, endedAt: null, outcome: 'ok', reason: null, ...over }) as never
const jobs = (over: object = {}): ReturnType<typeof botJobs> => { return botJobs({ agentId: 'n', entries: [], tasks: [], subagents: [], data: null, state: 'still', ...over }) }

describe('the jobs of a bot', () => {
  it('puts what waits first, then what is going on, then what is done, and leaves the other bots out', () => {
    id = 0
    const all = jobs({ tasks: [task(1, 'done'), task(2, 'working'), task(3, 'needs_input'), task(4, 'failed'), { ...task(5, 'working'), agentId: 'altro' }] })
    expect(all.map((j) => [j.title, j.group])).toEqual([['Lavoro 3', 'waiting'], ['Lavoro 2', 'working'], ['Lavoro 4', 'done'], ['Lavoro 1', 'done']])
  })

  it('knows which task is in its hands from the last message, and when that one waits for you', () => {
    id = 0
    const entries = [you('Uno', { taskId: 1 }), says('Fatto', { taskId: 1 }), you('Due', { taskId: 2 })]
    const tasks = [task(1, 'working'), task(2, 'working')]
    expect(jobs({ entries, tasks, state: 'working' }).map((j) => [j.title, j.now])).toEqual([['Lavoro 2', true], ['Lavoro 1', false]])
    expect(jobs({ entries, tasks, state: 'waiting' }).map((j) => [j.title, j.group])).toEqual([['Lavoro 2', 'waiting'], ['Lavoro 1', 'working']])
    expect(jobs({ entries, tasks }).some((j) => j.now)).toBe(false)
  })

  it('shows what you asked in the chat while it works on it', () => {
    id = 0
    const entries = [you('Prima'), says('Ecco'), you('Cerca i prezzi\ndi gennaio'), entry('tool-call', 'assistant', 'web_fetch', { id: 'a' })]
    const [now, ...rest] = jobs({ entries, state: 'working' })
    expect([now!.title, now!.from, now!.entries.length, rest.length]).toEqual(['Cerca i prezzi', { kind: 'chat' }, 2, 0])
  })

  it('keeps what you asked in the chat once it is over, with how it ended, and leaves plain talk out', () => {
    id = 0
    const step = (n: string): TranscriptEntry[] => [entry('tool-call', 'assistant', 'web_fetch', { id: n }), entry('tool-result', 'tool', 'x', { callId: n })]
    const end = (turnEnd: string, more: object = {}): TranscriptEntry => entry('event', 'system', turnEnd, { turnEnd, ...more })
    const entries = [you('Ciao'), says('Ciao a te'), end('FINISHED'), you('Uno'), ...step('a'), says('Ecco'), end('FINISHED'), you('Due'), ...step('b'), end('STOPPED', { stopReason: 'interrupt' }),
      you('Tre'), ...step('c'), end('STOPPED', { stopReason: 'model-error' }), you('Per la squadra', { groupId: 3 }), ...step('d').map((e) => ({ ...e, meta: { ...e.meta, groupId: 3 } })), you('Quattro'), ...step('e'), end('AWAITING_USER')]
    expect(jobs({ entries }).map((j) => [j.title, j.group, j.row.status, j.now])).toEqual([['Quattro', 'waiting', 'waiting', false], ['Tre', 'done', 'failed', false], ['Due', 'done', 'cancelled', false], ['Uno', 'done', 'done', false]])
    // whoever is inside a job stays inside when it ends
    const alone = [you('Uno'), ...step('f')]
    expect(jobs({ entries: alone }).map((j) => j.key)).toEqual(jobs({ entries: alone, state: 'working' }).map((j) => j.key))
  })

  it('keeps one job when you add something while it works, with the name it had', () => {
    id = 0
    const first = you('Confronta treno e pullman')
    const entries = [first, entry('tool-call', 'assistant', 'web_fetch', { id: 'a' }), entry('tool-result', 'tool', 'x', { callId: 'a' }), you('Non prima delle 8', { revisionOf: first.id }), entry('tool-call', 'assistant', 'web_fetch', { id: 'b' })]
    const all = jobs({ entries, state: 'working' })
    expect(all.map((j) => [j.title, j.now, j.entries.length])).toEqual([['Confronta treno e pullman', true, 5]])
    expect(jobTalk(all[0]!.entries).map((e) => e.content)).toEqual(['Confronta treno e pullman', 'Non prima delle 8'])
  })

  it('gives one job to a request that was handed over: the helper, not the chat that answered', () => {
    id = 0
    const entries = [you('Come torno a Napoli?'), entry('tool-call', 'assistant', 'spawn_subagent', { id: 'a' }), entry('tool-result', 'tool', 'ok', { callId: 'a' })]
    expect(jobs({ entries, state: 'working' })).toEqual([])
    expect(jobs({ entries: [...entries, says('Cerco e ti preparo il documento')] })).toEqual([])
  })

  it('shows what you have just asked at once, and leads to the job that takes it on', () => {
    id = 0
    const call = (n: string, args: object = {}): TranscriptEntry => entry('tool-call', 'assistant', n, { id: n + id, arguments: JSON.stringify(args) })
    const card = (sub: string): TranscriptEntry => entry('send-message', 'assistant', sub, { message: { type: 'subagent', subagentId: sub, title: sub } })
    const helper = (n: string): SubagentInfo => ({ id: n, parentId: 'n', title: n, status: 'running', summary: null, createdAt: 1, startedAt: 1, finishedAt: null, agentStatus: 'running', pendingApprovals: [] }) as never
    const unreadYet = { ...you('Come torno a Napoli?'), id: -1 } as TranscriptEntry
    expect(jobs({ sent: [unreadYet] }).map((j) => [j.key, j.title, j.group, j.now])).toEqual([['chat:-1', 'Come torno a Napoli?', 'working', true]])
    const first = you('Come torno a Napoli?')
    const thinking = [first, call('find_tools')]
    expect(jobs({ entries: thinking, state: 'working', sent: [] }).map((j) => [j.key, j.title])).toEqual([[`chat:${first.id}`, 'Come torno a Napoli?']])
    expect(jobAt('chat:-1', jobs({ entries: thinking, state: 'working', sent: [] }), thinking)?.key).toBe(`chat:${first.id}`)
    const given = [...thinking, call('spawn_subagent'), card('napoli')]
    const after = jobs({ entries: given, state: 'working', sent: [], subagents: [helper('napoli')] })
    expect(after.map((j) => j.key)).toEqual(['helper:napoli'])
    expect(jobAt(`chat:${first.id}`, after, given)?.key).toBe('helper:napoli')
    // what you add meanwhile has its own line until the bot gives it to somebody
    const more = you('Non prima delle 8', { revisionOf: first.id })
    const added = [...given, more]
    expect(jobs({ entries: added, state: 'working', sent: [], subagents: [helper('napoli')] }).map((j) => j.title)).toEqual(['Non prima delle 8', 'napoli'])
    const told = [...added, call('message_subagent', { id: 'napoli', text: 'x' })]
    expect(jobAt(`chat:${more.id}`, jobs({ entries: told, state: 'working', sent: [], subagents: [helper('napoli')] }), told)?.key).toBe('helper:napoli')
    // an answer in words leaves nothing behind
    expect(jobs({ entries: [you('Ciao'), says('Ciao a te'), entry('event', 'system', 'x', { turnEnd: 'FINISHED' })], sent: [] })).toEqual([])
  })

  it('shows inside a job your own words, not the ones the bot wrote for it', () => {
    id = 0
    const call = (n: string, args: object): TranscriptEntry => entry('tool-call', 'assistant', n, { id: n + id, arguments: JSON.stringify(args) })
    const card = (sub: string): TranscriptEntry => entry('send-message', 'assistant', sub, { message: { type: 'subagent', subagentId: sub, title: sub } })
    const first = you('Come torno a Napoli?'), more = you('Non prima delle 8', { revisionOf: 1 })
    const text = 'Aggiornamento dall’utente: considera SOLO le partenze dalle 08:00.'
    const chat = [first, call('spawn_subagent', {}), card('napoli'), more, call('message_subagent', { id: 'napoli', text }), you('<risultati_sottoagenti>', { initiator: 'SUBAGENTS_DONE' }), card('altro'),
      you('Riepilogo', { initiator: 'ROUTINE' }), card('routine')]
    const told = you(formatSubagentParentMessage('Viaggi', text))
    expect(yourWords(chat, 'napoli')).toBe(first)
    expect(yourWords(chat, 'napoli', told)).toBe(more)
    // started on what another job brought back: your request is still the last one
    expect(yourWords(chat, 'altro')).toBe(more)
    // nobody's words: neither the ones of a routine, nor those of a call that is not there
    expect(yourWords(chat, 'routine')).toBeNull()
    expect(yourWords(chat, 'napoli', you(formatSubagentParentMessage('Viaggi', 'Altro')))).toBeNull()
  })

  it('ends a job with its words for you, or with the start of its report without names of the machine', () => {
    id = 0
    const end = (args: object): TranscriptEntry[] => [entry('tool-call', 'assistant', 'wake_parent', { id: 'w', arguments: JSON.stringify(args) })]
    const report = 'Fatto: documento lib_78a9e470 v2 completo, con la sezione «### Bagaglio».\n\nCONSIGLIO: treno via Tirano.'
    expect(jobClosing(end({ summary: report, closing: 'Conviene il treno via Tirano.' }), report, true)).toBe('Conviene il treno via Tirano.')
    expect(jobClosing(end({ summary: report }), report, true)).toBe('Fatto: documento completo, con la sezione «Bagaglio».')
    expect(jobClosing(end({ summary: report }), report, false)).toContain('CONSIGLIO: treno via Tirano.')
    expect(jobClosing([], null, false)).toBeNull()
  })

  it('ties a run of a routine to what was written then, once', () => {
    id = 0
    const entries = [you('Fai il riepilogo', { initiator: 'ROUTINE', routineTitle: 'Novità' }), says('Tre novità'), you('Grazie')]
    const done = jobs({ entries, data: { tasks: [], runs: [run(1, { endedAt: 25_000 })], waiting: [] } })
    expect(done.map((j) => [j.title, j.group, j.from, j.entries.length])).toEqual([['Novità', 'done', { kind: 'routine', id: 7 }, 2]])
    const live = jobs({ entries: entries.slice(0, 1), state: 'working', data: { tasks: [], runs: [run(1)], waiting: [] } })
    expect(live.map((j) => [j.key, j.now])).toEqual([['run:1', true]])
  })

  it('leaves out what it does for a team', () => {
    id = 0
    expect(jobs({ entries: [you('Controlla', { groupId: 3 })], state: 'working' })).toEqual([])
  })

  it('does not make a job of a look at the one on the way, but keeps what was really done besides', () => {
    id = 0
    const call = (n: string): TranscriptEntry => entry('tool-call', 'assistant', n, { id: n + id })
    const entries = [you('dammi quello che hai'), call('check_subagent'), call('read_document'), says('Finora ho questo'),
      you('Leggi il contratto'), call('read_document'), says('Dice così'), you('E intanto cerca un hotel'), call('check_subagent'), call('web_search'), says('Eccoli')]
    expect(jobs({ entries }).map((j) => j.title)).toEqual(['E intanto cerca un hotel', 'Leggi il contratto'])
  })

  it('leaves out what was refused and what a job brings back later, unless it waits for you', () => {
    id = 0
    const call = (n: string, more: object = {}): TranscriptEntry[] => { const k = n + ++id; return [entry('tool-call', 'assistant', n, { id: k }), entry('tool-result', 'system', 'x', { callId: k, ...more })] }
    const asked = [you('dammi quello che hai'), ...call('check_subagent'), ...call('update_memory'), ...call('use-app', { notRun: true }), says('Finora ho questo')]
    const back = [you('<risultati_sottoagenti>', { initiator: 'SUBAGENTS_DONE' }), ...call('edit_document')]
    expect(jobs({ entries: [...asked, ...back] })).toEqual([])
    expect(jobs({ entries: [...asked, ...back], state: 'working' })).toEqual([])
    expect(jobs({ entries: [...asked, ...back], state: 'waiting' }).map((j) => j.group)).toEqual(['waiting'])
  })

  it('lists its helpers, and the ones that need an answer wait', () => {
    const helper = (n: string, over: object): SubagentInfo => ({ id: n, parentId: 'n', title: n, status: 'running', summary: null, createdAt: 1, startedAt: 1, finishedAt: null, agentStatus: 'running', pendingApprovals: [], ...over }) as never
    const all = jobs({ subagents: [helper('a', {}), helper('b', { agentStatus: 'paused-for-approval' }), helper('c', { status: 'stopped', finishedAt: 5 }), helper('d', { parentId: 'altro' })] })
    expect(all.map((j) => [j.title, j.group, j.row.status])).toEqual([['b', 'waiting', 'waiting'], ['a', 'working', 'running'], ['c', 'done', 'cancelled']])
  })
})

describe('inside a job', () => {
  it('counts only real steps, with how they ended', () => {
    id = 0
    const work = jobWork('k', [you('Vai'), entry('tool-call', 'assistant', 'web_fetch', { id: 'a', arguments: '{"url":"https://esempio.it"}' }), entry('tool-result', 'tool', 'x', { callId: 'a' }),
      entry('tool-call', 'assistant', 'send_to_user', { id: 'b' }), entry('tool-call', 'assistant', 'run-command', { id: 'c' }), entry('tool-result', 'tool', 'x', { callId: 'c', error: true }), entry('tool-call', 'assistant', 'browser_open', { id: 'd' })], true)
    expect(work.steps.map((s) => [s.tool, s.doneAt !== null, s.failed])).toEqual([['web_fetch', true, false], ['run-command', true, true], ['browser_open', false, false]])
    expect([work.startedAt, work.endedAt, work.running]).toEqual([10_000, null, true])
  })
  it('a step you gave up is left halfway: neither done nor gone wrong', () => {
    id = 0
    const step = (n: string, content: string, meta: object): TranscriptEntry[] => [entry('tool-call', 'assistant', 'run-command', { id: n }), entry('tool-result', 'system', content, { callId: n, ...meta })]
    // the job goes on: the command it gave up is not shown as running
    const going = jobWork('k', [you('Vai'), ...step('a', 'Superseded by a new user message', { notRun: true })], true)
    expect(going.steps[0]!.stopped).toBe(true)
    const { steps } = jobWork('k', [you('Vai'), ...step('a', 'Superseded by a new user message', { notRun: true }), ...step('b', 'Interrupted by the user', {}), ...step('c', 'x', { notRun: true })], false)
    expect(steps.map((s) => [s.doneAt !== null, s.failed])).toEqual([[false, false], [false, false], [true, true]])
  })
  it('names what it acts on from the page it read, never what it typed', () => {
    id = 0
    const call = (n: string, tool: string, args: object, result = 'ok'): TranscriptEntry[] => [entry('tool-call', 'assistant', tool, { id: n, arguments: JSON.stringify(args) }), entry('tool-result', 'tool', result, { callId: n })]
    const page = '- textbox "Partenza" [ref=e31]\n- button "Cerca" [ref=e40]\n- button [ref=e41]'
    const steps = jobWork('k', [you('Vai'), ...call('a', 'browser_click', { ref: 'e40' }), ...call('b', 'browser_snapshot', {}, page), ...call('c', 'browser_type', { ref: 'e31', text: 'segreto' }),
      ...call('d', 'browser_click', { ref: 'e40' }), ...call('e', 'browser_click', { ref: 'e41' })], false).steps
    expect(steps.map((s) => s.label)).toEqual([undefined, undefined, 'Partenza', 'Cerca', undefined])
    expect(JSON.stringify(steps)).not.toContain('segreto')
    const next = [you('Ancora'), ...call('f', 'browser_click', { ref: 'e40' })]
    expect(jobWork('k', next, false, pageBefore([...call('g', 'browser_snapshot', {}, page).map((e) => ({ ...e, id: 0 })), ...next], next)).steps[0]!.label).toBe('Cerca')
  })
  it('gives a request a short name', () => {
    expect(jobTitle('Cerca i prezzi\ndi gennaio')).toBe('Cerca i prezzi')
    expect(jobTitle('Apri https://www.esempio.it/a?b=1 e guarda')).toBe('Apri esempio.it e guarda')
    expect(jobTitle('Prepara un riepilogo delle fatture di dicembre, divise per fornitore')).toBe('Prepara un riepilogo delle fatture di dicembre…')
  })
  it('keeps what was said and leaves the steps out', () => {
    id = 0
    expect(jobTalk([you('Vai'), entry('tool-call', 'assistant', 'web_fetch', { id: 'a' }), says('Fatto')]).map((e) => e.content)).toEqual(['Vai', 'Fatto'])
  })
})
