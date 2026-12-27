import { callsOf, stubApiMethod } from './render-helper-install'
import { beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { Agent, SandbotEvent, TranscriptEntry } from '../../../shared/types'

// Two bots at once: «a» is the open chat, «b» is shown beside it. Whatever is
// written, answered or allowed in one must never reach the other.
const { useStore, entriesOf } = await import('../store')
const get = useStore.getState
let emit!: (e: SandbotEvent) => void

const row = (agentId: string, id: number, content = `${agentId}${id}`, meta: TranscriptEntry['meta'] = null): TranscriptEntry =>
  ({ id, agentId, kind: 'send-message', role: 'assistant', content, createdAt: id, meta })
const card = (agentId: string, id: number, approvalId: string): TranscriptEntry =>
  ({ ...row(agentId, id), kind: 'approval', role: 'system', meta: { approvalId, tool: 'run-command', status: 'pending' } })
const widget = (agentId: string, id: number): TranscriptEntry =>
  row(agentId, id, 'Where?', { message: { type: 'widget', prompt: 'Where?', options: [] } })
const bot = (id: string) => ({ id, name: id, status: 'idle', unread: 0 }) as Agent
let rows: Record<string, TranscriptEntry[]>

beforeAll(async () => {
  stubApiMethod('listAgents', () => [])
  stubApiMethod('listProviders', () => [])
  stubApiMethod('getPermissions', () => ({}))
  stubApiMethod('settingsGet', (...args) => args[1])
  stubApiMethod('getEntries', () => [])
  stubApiMethod('onboardingState', () => ({ needed: false, state: null, sequence: ['welcome', 'model', 'approvals', 'chat'], modelReady: true, guideOpen: false }))
  await get().init()
  emit = callsOf('onEvent')[0]!.args[0] as typeof emit
})
beforeEach(async () => {
  rows = { a: [row('a', 1), card('a', 3, 'pa')], b: [row('b', 2), card('b', 4, 'pb')] }
  stubApiMethod('getEntries', (id) => rows[id as string] ?? [])
  useStore.setState({ agents: [bot('a'), bot('b')], activeId: 'a', entries: rows.a, conversations: {}, liveReply: {}, reasoning: {}, widgetDrafts: {}, openSubagentId: null, subEntries: [] })
  await get().openConversation('b')
})

it('two bots writing together each stay in their own conversation', () => {
  emit({ type: 'live-reply', agentId: 'a', entryId: 11, text: 'from a' })
  emit({ type: 'live-reply', agentId: 'b', entryId: 12, text: 'from b' })
  expect(get().liveReply).toEqual({ a: { entryId: 11, text: 'from a' }, b: { entryId: 12, text: 'from b' } })
  emit({ type: 'entries', agentId: 'b', entries: [row('b', 12, 'done b')] })
  emit({ type: 'entries', agentId: 'a', entries: [row('a', 11, 'done a')] })
  emit({ type: 'delta', agentId: 'b', entryId: 12, text: '!' })
  expect(entriesOf(get(), 'a').map((e) => e.content)).toEqual(['a1', 'a3', 'done a'])
  expect(entriesOf(get(), 'b').map((e) => e.content)).toEqual(['b2', 'b4', 'done b!'])
})

it('a bot nobody is watching writes in no conversation', () => {
  emit({ type: 'entries', agentId: 'c', entries: [row('c', 20)] })
  emit({ type: 'live-reply', agentId: 'c', entryId: 21, text: 'c' })
  expect([...get().entries, ...entriesOf(get(), 'b')].some((e) => e.agentId === 'c')).toBe(false)
  expect(entriesOf(get(), 'c')).toEqual([])
  expect(get().liveReply.c).toBeUndefined()
})

it('a message and a stop go to the bot they name, not to the open chat', async () => {
  const sendMessage = vi.fn(async () => 1), interrupt = vi.fn(async () => undefined)
  stubApiMethod('sendMessage', sendMessage)
  stubApiMethod('interrupt', interrupt)
  await get().send('b', ' hello ')
  get().interrupt('b')
  expect(sendMessage.mock.calls.map((c) => (c as unknown[]).slice(0, 2))).toEqual([['b', 'hello']])
  expect(interrupt.mock.calls).toEqual([['b']])
})

it('an answer to a card of b reaches b, also when the open chat changes meanwhile', async () => {
  rows.b = [widget('b', 5)]
  await get().openConversation('b')
  const respond = vi.fn(async () => ({ ok: true }))
  stubApiMethod('widgetRespond', respond)
  const pending = get().widgetRespond('b', 5, 'Rome')
  useStore.setState({ activeId: 'c', entries: [] })
  await pending
  expect(respond.mock.calls).toEqual([['b', 5, 'Rome']])
  expect(entriesOf(get(), 'b')[0]?.meta?.respondedValue).toBe('Rome')
  expect(get().entries).toEqual([])
})

it('a card cannot be answered in the name of another bot', async () => {
  rows.b = [widget('b', 5)]
  await get().openConversation('b')
  const respond = vi.fn(async () => ({ ok: true }))
  stubApiMethod('widgetRespond', respond)
  await get().widgetRespond('a', 5, 'Rome')
  expect(respond).not.toHaveBeenCalled()
})

it('a permission is decided for its own bot and marked only there', () => {
  const resolve = vi.fn(async () => undefined)
  stubApiMethod('resolveApproval', resolve)
  get().resolveApproval('b', 'pb', 'allow', 'once')
  expect(resolve.mock.calls).toEqual([['b', 'pb', 'allow', 'once', 'chat']])
  const status = (id: string) => entriesOf(get(), id).find((e) => e.kind === 'approval')?.meta?.status
  expect([status('a'), status('b')]).toEqual(['pending', 'allowed'])
})

it('a proposed rule is accepted for the bot that proposed it', () => {
  const decide = vi.fn(async () => undefined)
  stubApiMethod('autoreviewRuleDecision', decide)
  get().autoreviewRuleDecision('b', 7, 'add')
  expect(decide.mock.calls).toEqual([['b', 7, 'add']])
})

/** Holds every reading of the rows until the test lets it go, in the order it wants. */
function holdReadings() {
  const held: Array<{ id: string; finish: (e: TranscriptEntry[]) => void; fail: (e: Error) => void }> = []
  stubApiMethod('getEntries', (id) => new Promise<TranscriptEntry[]>((finish, fail) => { held.push({ id: id as string, finish, fail }) }))
  return held
}
const settle = () => new Promise((r) => setTimeout(r))
const words = (id: string) => entriesOf(get(), id).map((e) => e.content)

it('what arrives while the rows are read is kept, also when it changes a row already there', async () => {
  const held = holdReadings()
  const beside = get().openConversation('d')
  emit({ type: 'entries', agentId: 'd', entries: [row('d', 30, 'final'), row('d', 31, 'new')] })
  held[0]!.finish([row('d', 29, 'old'), row('d', 30, 'draft')])
  await beside
  expect(words('d')).toEqual(['old', 'final', 'new'])
  const open = get().select('c')
  emit({ type: 'entries', agentId: 'c', entries: [row('c', 40, 'final'), row('c', 41, 'new')] })
  held[1]!.finish([row('c', 40, 'draft')])
  await settle()
  expect(get().entries.map((e) => e.content)).toEqual(['final', 'new'])
  // the second reading, after what was held back for the night
  held[2]!.finish([row('c', 40, 'final'), row('c', 41, 'new'), row('c', 42, 'held')])
  await open
  await settle()
  expect(get().entries.map((e) => e.content)).toEqual(['final', 'new', 'held'])
})

it('what closes or grows while the rows are read is applied to what the reading brings, in order', async () => {
  const held = holdReadings()
  const opening = get().openConversation('d')
  emit({ type: 'queue-closed', agentId: 'd', jobId: 7 })
  emit({ type: 'approval', agentId: 'd', approval: { id: 'p1', status: 'allowed' } as never })
  emit({ type: 'delta', agentId: 'd', entryId: 28, text: '!' })
  emit({ type: 'entries', agentId: 'd', entries: [row('d', 32, 'later')] })
  emit({ type: 'entries', agentId: 'd', entries: [row('d', 31, 'Hello')] })
  emit({ type: 'delta', agentId: 'd', entryId: 31, text: '!' })
  held[0]!.finish([
    row('d', 28, 'Whole!'),
    { ...row('d', 29, 'queued', { queueJobId: 7 } as TranscriptEntry['meta']), kind: 'notice' },
    row('d', 30, 'asks', { approvalId: 'p1', status: 'pending' } as TranscriptEntry['meta'])
  ])
  await opening
  expect(words('d')).toEqual(['Whole!', 'queued', 'asks', 'Hello!', 'later'])
  expect(entriesOf(get(), 'd').slice(1, 3).map((e) => [e.meta?.queueClosed, e.meta?.status])).toEqual([[true, undefined], [undefined, 'allowed']])
})

it('an earlier reading that ends last changes nothing, whoever asked for it', async () => {
  const held = holdReadings()
  emit({ type: 'reconnected' })
  const first = held.find((h) => h.id === 'a')!
  void get().select('c')
  void get().select('a')
  held.filter((h) => h.id === 'a')[1]!.finish([row('a', 90, 'latest')])
  await settle()
  first.finish([row('a', 90, 'stale')])
  await settle()
  expect(get().entries.map((e) => e.content)).toEqual(['latest'])
})

it('a bot open and beside shows the same rows in both places after any reading', async () => {
  useStore.setState({ activeId: 'b', entries: [], conversations: { b: [] } })
  stubApiMethod('getEntries', () => [row('b', 80, 'step')])
  await get().openConversation('b')
  expect([get().entries, get().conversations.b!].map((l) => l.map((e) => e.content))).toEqual([['step'], ['step']])
})

it('a closed conversation does not come back, and a reopened one ignores the earlier reading', async () => {
  const held = holdReadings()
  const first = get().openConversation('d')
  get().closeConversation('d')
  held[0]!.finish([row('d', 30, 'first')])
  await first
  expect(get().conversations.d).toBeUndefined()
  const second = get().openConversation('d')
  get().closeConversation('d')
  const third = get().openConversation('d')
  held[2]!.finish([row('d', 30, 'latest')])
  held[1]!.finish([row('d', 30, 'stale')])
  await Promise.all([second, third])
  expect(words('d')).toEqual(['latest'])
})

it('after a disconnection each conversation is read on its own, and a finished live answer goes away', async () => {
  emit({ type: 'live-reply', agentId: 'b', entryId: 12, text: 'half' })
  const held = holdReadings()
  emit({ type: 'reconnected' })
  held.find((h) => h.id === 'a')!.fail(Error('offline'))
  held.find((h) => h.id === 'b')!.finish([row('b', 12, 'whole')])
  await settle()
  expect(words('b')).toEqual(['whole'])
  expect(words('a')).toEqual(['a1', 'a3'])
  expect(get().liveReply).toEqual({})
})

it('closing a conversation forgets its live answer, not that of the open chat', () => {
  emit({ type: 'live-reply', agentId: 'a', entryId: 11, text: 'from a' })
  emit({ type: 'live-reply', agentId: 'b', entryId: 12, text: 'from b' })
  get().closeConversation('b')
  expect(Object.keys(get().liveReply)).toEqual(['a'])
})

it('a discarded draft closes in every place when the same bot is open and beside', async () => {
  const draft = () => row('b', 60, 'mail', { status: 'pending', message: { type: 'text' } } as TranscriptEntry['meta'])
  useStore.setState({ activeId: 'b', entries: [draft()], conversations: { b: [draft()] }, openSubagentId: 'b', subEntries: [draft()] })
  stubApiMethod('draftDiscard', () => ({ ok: true }))
  await get().draftDiscard('b', 60, 'x' as never)
  expect([get().entries, get().conversations.b!, get().subEntries].map((l) => l[0]!.meta?.status)).toEqual(['discarded', 'discarded', 'discarded'])
})

it('a helper closed and opened again shows the last reading', async () => {
  const held = holdReadings()
  get().openSubagent('h')
  get().openSubagent(null)
  get().openSubagent('h')
  held[1]!.finish([row('h', 70, 'latest')])
  await settle()
  held[0]!.finish([row('h', 70, 'stale')])
  await settle()
  expect(get().subEntries.map((e) => e.content)).toEqual(['latest'])
})

it('the helper opened last keeps its own rows when the first one answers late', async () => {
  let late!: (e: TranscriptEntry[]) => void
  stubApiMethod('getEntries', (id) => id === 'h1' ? new Promise<TranscriptEntry[]>((r) => { late = r }) : Promise.resolve([row('h2', 41)]))
  get().openSubagent('h1')
  get().openSubagent('h2')
  await vi.waitFor(() => expect(get().subEntries).toHaveLength(1))
  late([card('h1', 40, 'ph')])
  await new Promise((r) => setTimeout(r))
  expect(get().subEntries.map((e) => e.agentId)).toEqual(['h2'])
})

it('a queue that closes marks only the notice of its bot, also beside the open chat', () => {
  const notice = (agentId: string, id: number): TranscriptEntry => ({ ...row(agentId, id), kind: 'notice', role: 'system', meta: { queueJobId: 9 } })
  emit({ type: 'entries', agentId: 'a', entries: [notice('a', 50)] })
  emit({ type: 'entries', agentId: 'b', entries: [notice('b', 51)] })
  emit({ type: 'queue-closed', agentId: 'b', jobId: 9 })
  const closed = (id: string) => entriesOf(get(), id).at(-1)?.meta?.queueClosed
  expect([closed('a'), closed('b')]).toEqual([undefined, true])
})
