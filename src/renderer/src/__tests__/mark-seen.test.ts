// A mark of something to read goes only when its chat is really in front of the person.
import { beforeEach, expect, it, vi } from 'vitest'
import { callsOf, stubApiMethod } from './render-helper-install'

const { useStore } = await import('../store')
let focused = true
vi.stubGlobal('document', { hasFocus: () => focused, addEventListener: () => undefined, documentElement: { classList: { toggle: () => undefined, add: () => undefined, remove: () => undefined }, style: {}, dataset: {}, setAttribute: () => undefined } })
const get = useStore.getState
const bot = (id: string) => ({ id, name: id, status: 'idle', unread: 2, createdAt: 1 })
const team = (id: number) => ({ id, name: 't' + id, members: [], unread: 3 })
const marked = () => [...get().agents.filter((a) => a.unread).map((a) => a.id), ...get().groups.filter((g) => g.unread).map((g) => g.id)]
const asked = () => (['agentSeen', 'groupSeen'] as const).map((m) => callsOf(m).map((c) => c.args[0]))
const since = () => asked().flatMap((ids, i) => ids.slice(before[i]!.length))
const rows = [{ id: 1 }] as never
let before: unknown[][]
const look = () => { before = asked(); get().markSeen(); return since() }

beforeEach(() => {
  focused = true
  useStore.setState({ agents: [bot('a'), bot('b'), bot('c')] as never, groups: [team(1), team(2)] as never, activeId: 'a', openGroupId: null, entries: rows, groupMessages: [], openPageInfo: null, approvalsQueueOpen: false, onboarding: null,
    conversations: {}, settingsOpen: false, activityOpen: false, openLibraryId: null, approvalsOpen: false, pluginOpen: false })
})

it('clears the open chat and the one beside it, once', () => {
  useStore.setState({ conversations: { b: rows } })
  expect(look()).toEqual(['a', 'b'])
  // with how many were seen: the engine keeps the mark if another came meanwhile
  expect(callsOf('agentSeen').at(-1)!.args).toEqual(['b', 2])
  expect(marked()).toEqual(['c', 1, 2])
  expect(look()).toEqual([])
})

it('clears the open team and not the bot chat behind it', () => {
  useStore.setState({ openGroupId: 2 })
  expect(look()).toEqual([])
  useStore.setState({ groupMessages: [{ groupId: 2 }] as never, approvalsQueueOpen: true })
  expect(look()).toEqual([])
  useStore.setState({ approvalsQueueOpen: false })
  expect(look()).toEqual([2])
  expect(callsOf('groupSeen').at(-1)!.args).toEqual([2, 3])
  expect(marked()).toEqual(['a', 'b', 'c', 1])
})

it.each([
  ['the window is behind another one', () => { focused = false }],
  ['the settings cover the chat', () => useStore.setState({ settingsOpen: true })],
  ['the activity covers the chat', () => useStore.setState({ activityOpen: true })],
  ['the library covers the chat', () => useStore.setState({ openLibraryId: '' })],
  ['the requests cover the chat', () => useStore.setState({ approvalsOpen: true })],
  ['the plugins cover the chat', () => useStore.setState({ pluginOpen: true })],
  ['a page covers the chat', () => useStore.setState({ openPageInfo: { id: 'x' } as never })],
  ['the first guide is open', () => useStore.setState({ onboarding: { guideOpen: true } as never })],
  ['the rows are still loading', () => useStore.setState({ entries: [], conversations: { b: [] } })]
])('keeps the mark while %s', (_why, cover) => {
  cover()
  expect(look()).toEqual([])
  expect(marked()).toEqual(['a', 'b', 'c', 1, 2])
})

const settle = () => new Promise((r) => setTimeout(r))

it('keeps the mark of a team while its messages are being read, and when that fails', async () => {
  useStore.setState({ openGroupId: 2, groupMessages: [{ groupId: 2, id: 1 }] as never })
  stubApiMethod('groupMessages', async () => { throw new Error('gone') })
  get().refreshGroupMessages(2)
  expect(look()).toEqual([])
  await settle()
  expect(look()).toEqual([])
  // the same messages as before still count as read
  before = asked()
  stubApiMethod('groupMessages', async () => [{ groupId: 2, id: 1 }])
  get().refreshGroupMessages(2)
  await settle()
  expect(since()).toEqual([2])
})

it('keeps the mark of a bot after a lost connection until its rows are read again', async () => {
  let handler: (e: unknown) => void = () => undefined
  stubApiMethod('onEvent', (cb) => { handler = cb as typeof handler; return () => undefined })
  stubApiMethod('listAgents', async () => [bot('a')])
  stubApiMethod('listGroups', async () => [])
  await get().init()
  await settle()
  useStore.setState({ agents: [bot('a')] as never, activeId: 'a', openGroupId: null, entries: rows })
  let fail: (e: Error) => void = () => undefined
  stubApiMethod('getEntries', () => new Promise((_done, no) => { fail = no }))
  handler({ type: 'reconnected' })
  // the list of bots comes back first, with the rows still on their way
  await settle()
  expect(get().agents[0]!.unread).toBe(2)
  expect(look()).toEqual([])
  fail(new Error('gone'))
  await settle()
  expect(look()).toEqual([])
  stubApiMethod('getEntries', async () => rows)
  await get().select('a')
  useStore.setState({ agents: [bot('a')] as never })
  expect(look()).toEqual(['a'])
})
