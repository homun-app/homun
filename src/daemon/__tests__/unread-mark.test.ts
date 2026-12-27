// What the person has not looked at yet, for a bot and for a team: it is set by
// who writes, cleared by who looks, and still there after a restart.
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { TEST_TMP_BASE } from '../../test-tmp'

vi.mock('../../main/agent/loop', () => ({ interrupt: () => undefined }))
const { setDataDir, dataDir, db, createAgent, getAgent, updateAgent, appendEntry, promoteReply, heldOutboxForAgent, getEntries } = await import('../../main/store/db')
const groups = await import('../../main/store/groups')
const { deliverDueHeld, deliverHeldForAgent } = await import('../outbox')
const { enqueueUserMessage } = await import('../enqueue')
const { buildApiMethods } = await import('../api')
import type { GroupInfo, SandbotEvent } from '../../shared/types'
import type { JobWorker } from '../worker'

let events: SandbotEvent[] = []
const emit = (e: SandbotEvent) => { events.push(e) }
const api = buildApiMethods(emit, { poke: () => undefined } as unknown as JobWorker) as Record<string, (p: unknown[]) => unknown>
const unreadTeam = async (id: number) => (await api['groups:list']!([]) as GroupInfo[]).find((g) => g.id === id)!.unread
const say = (agentId: string, meta: Record<string, unknown> = {}) =>
  appendEntry({ agentId, kind: 'send-message', role: 'assistant', content: 'ciao', meta: { message: { type: 'text', text: 'ciao' }, ...meta } })
let dir: string

beforeAll(() => {
  dir = mkdtempSync(join(TEST_TMP_BASE, 'unread-'))
  setDataDir(dir)
  dataDir()
  // A profile from before, with a team that has already talked: nothing in it is news.
  const old = new DatabaseSync(join(dir, 'sandbot.db'))
  old.exec(`CREATE TABLE groups (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT DEFAULT '',
    created_by TEXT NOT NULL, coordinator_id TEXT, created_at INTEGER NOT NULL, autonomy TEXT DEFAULT 'box', archived_at INTEGER, deleted_at INTEGER);
    INSERT INTO groups(name, created_by, created_at) VALUES('Acquisti', 'user', 5)`)
  old.close()
  db()
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

it('marks a team when a bot writes in it, not when the person or Homun does', async () => {
  expect(await unreadTeam(1)).toBe(0)
  const post = (authorKind: 'user' | 'agent' | 'system') => groups.addGroupMessage({ groupId: 1, authorKind, authorId: null, authorName: 'x', text: 'ciao' })
  post('user'); post('system')
  expect(await unreadTeam(1)).toBe(0)
  post('agent')
  expect(await unreadTeam(1)).toBe(1)
  groups.updateGroup(1, { name: 'Acquisti e scorte' })
  expect(await unreadTeam(1)).toBe(1)
  post('agent')
  expect(await unreadTeam(1)).toBe(2)
})

it('clears only the team that was looked at, and says so once', async () => {
  const other = groups.createGroup('Fiera', '', 'user', [createAgent('Lea', '').id])
  groups.addGroupMessage({ groupId: other.id, authorKind: 'agent', authorId: null, authorName: 'x', text: 'ciao' })
  events = []
  // one more came after the person looked
  await api['groups:seen']!([1, 1])
  expect([await unreadTeam(1), events]).toEqual([2, []])
  await api['groups:seen']!([1, 2])
  await api['groups:seen']!([1, 2])
  expect([await unreadTeam(1), await unreadTeam(other.id)]).toEqual([0, 1])
  expect(events).toEqual([{ type: 'groups' }])
})

it('clears only the bot that was looked at, and says so once', async () => {
  const a = createAgent('Ada', '').id, b = createAgent('Bea', '').id
  updateAgent(a, { unread: 2 }); updateAgent(b, { unread: 1 })
  events = []
  // one more came after the person looked
  await api['agents:seen']!([a, 1])
  expect([getAgent(a)!.unread, events]).toEqual([2, []])
  await api['agents:seen']!([a, 2])
  await api['agents:seen']!([a, 2])
  await api['agents:seen']!(['nobody', 1])
  expect([getAgent(a)!.unread, getAgent(b)!.unread]).toEqual([0, 1])
  expect(events).toEqual([{ type: 'agents' }])
})

it('marks a bot when a message held for the night is delivered', () => {
  const id = createAgent('Ivo', '').id
  say(id, { held: true })
  expect(getAgent(id)!.unread).toBe(0)
  // the mark cannot be saved: the message stays held, and nobody hears of it
  events = []
  db().exec("CREATE TRIGGER stop BEFORE UPDATE OF unread ON agents BEGIN SELECT RAISE(ABORT, 'disk full'); END")
  try { deliverDueHeld(emit, new Date(2027, 0, 4, 9, 30).getTime(), () => Date.now()) } finally { db().exec('DROP TRIGGER stop') }
  expect([events, heldOutboxForAgent(id).length, getEntries(id)[0]!.meta?.held]).toEqual([[], 1, true])
  deliverDueHeld(emit, new Date(2027, 0, 4, 9, 30).getTime(), () => Date.now())
  expect(getAgent(id)!.unread).toBe(1)
})

it('leaves no mark for a message held for the night when the person opens the chat', () => {
  const id = createAgent('Eva', '').id
  say(id, { held: true })
  expect(deliverHeldForAgent(id, emit, { now: Date.now(), lastSeen: Date.now() })).toHaveLength(1)
  expect(getAgent(id)!.unread).toBe(0)
})

it('counts what a bot writes to the person, in the same saving, and nothing else', () => {
  const id = createAgent('Ugo', '').id
  appendEntry({ agentId: id, kind: 'notice', role: 'system', content: 'x' })
  say(id, { agentSend: { toId: 'z' } })
  expect(getAgent(id)!.unread).toBe(0)
  say(id)
  const draft = appendEntry({ agentId: id, kind: 'thinking', role: 'assistant', content: '' })
  promoteReply(draft.id, id, 'ciao', {})
  expect(getAgent(id)!.unread).toBe(2)
  // the mark cannot be saved: neither is the message, so a restart finds no unmarked answer
  db().exec("CREATE TRIGGER stop BEFORE UPDATE OF unread ON agents BEGIN SELECT RAISE(ABORT, 'disk full'); END")
  try { expect(() => say(id)).toThrow('disk full') } finally { db().exec('DROP TRIGGER stop') }
  expect(db().prepare("SELECT count(*) n FROM entries WHERE agent_id=? AND kind='send-message'").get(id)).toEqual({ n: 3 })
})

it('keeps the mark when Homun queues a message, and drops it when the person writes', () => {
  const id = createAgent('Pia', '').id
  updateAgent(id, { unread: 2 })
  enqueueUserMessage(db(), id, 'collegato', undefined, emit, undefined, 'CONNECTOR_CONNECTED')
  expect(getAgent(id)!.unread).toBe(2)
  enqueueUserMessage(db(), id, 'grazie', undefined, emit)
  expect(getAgent(id)!.unread).toBe(0)
})
