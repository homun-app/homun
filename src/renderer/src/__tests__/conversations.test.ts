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

it('what arrives while a conversation loads is kept, and a closed one does not come back', async () => {
  let finish!: (e: TranscriptEntry[]) => void
  stubApiMethod('getEntries', () => new Promise<TranscriptEntry[]>((r) => { finish = r }))
  const loading = get().openConversation('d')
  emit({ type: 'entries', agentId: 'd', entries: [row('d', 31)] })
  finish([row('d', 30)])
  await loading
  expect(entriesOf(get(), 'd').map((e) => e.id)).toEqual([30, 31])
  const again = get().openConversation('d')
  get().closeConversation('d')
  finish([row('d', 30)])
  await again
  expect(entriesOf(get(), 'd')).toEqual([])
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
