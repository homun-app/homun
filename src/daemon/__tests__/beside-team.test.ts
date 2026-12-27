// The user can talk with one bot of a team beside the team chat. That bot alone answers, the
// coordinator can read it, the other members never see it, and the team chat goes on by itself.
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../test-tmp'

const interrupted = vi.hoisted(() => [] as string[])
vi.mock('../../main/agent/loop', () => ({ interrupt: (id: string) => interrupted.push(id) }))

const { setDataDir, db, createAgent, setSetting, updateAgent, setAgentArchived } = await import('../../main/store/db')
const teams = await import('../../main/store/groups')
const { listJobs } = await import('../../main/store/jobs')
const { buildApiMethods } = await import('../api')
const { runGroupTurnJob } = await import('../group-runner')
import type { JobWorker } from '../worker'

const api = buildApiMethods(() => undefined, { poke: () => undefined } as unknown as JobWorker)
const dir = mkdtempSync(join(TEST_TMP_BASE, 'beside-team-'))
beforeAll(() => {
  setDataDir(dir)
  db()
  setSetting('providers', [{ id: 'prov', name: 'Prov', kind: 'openai', baseUrl: 'http://127.0.0.1:9', enabled: true }])
})
afterAll(() => { db().close(); rmSync(dir, { recursive: true, force: true }) })

function team() {
  const [ada, lia, marco] = ['Ada', 'Lia', 'Marco'].map((name) => {
    const bot = createAgent(name, '')
    updateAgent(bot.id, { providerId: 'prov', model: 'm1' })
    return bot.id
  }) as [string, string, string]
  const { id } = teams.createGroup('Studio', '', ada, [lia, marco], ada)
  const send = async (text: string, to?: string) => (await api['groups:send-user']!([id, text, undefined, to]) as { id: number }).id
  const queued = () => listJobs(db()).filter((j) => j.payload.groupId === id && j.status === 'queued')
  /** Runs the turn waiting for this bot and gives what it was shown. */
  const turn = async (bot: string, reply?: string) => {
    const job = queued().find((j) => j.agent_id === bot)!
    let shown = '', called: boolean | undefined
    await runGroupTurnJob(db(), {
      runTurn: async (_id, text, _e, _i, opts = {}) => {
        shown = text
        called = opts.groupTurn?.called
        const at = opts.groupTurn!
        if (reply) teams.postGroupMessage({ groupId: id, authorKind: 'agent', authorId: bot, authorName: bot, text: reply, depth: at.readMaxDepth + 1, rootId: at.rootId })
      },
      interrupt: () => undefined, now: Date.now, armTimeout: () => () => undefined
    }, job, () => undefined)
    db().prepare("UPDATE jobs SET status='done' WHERE id=?").run(job.id)
    return { shown, called }
  }
  return { id, ada, lia, marco, send, turn, waiting: () => queued().map((j) => j.agent_id) }
}

it('only the chosen bot answers, whoever the text names, and nobody else is woken', async () => {
  const t = team()
  await t.send('@Marco costa troppo?', t.lia)
  expect(t.waiting()).toEqual([t.lia])
  const lia = await t.turn(t.lia, 'No, sta nel budget')
  expect(lia.called).toBe(true)
  expect(lia.shown).toContain('writing to you alone')
  expect(t.waiting()).toEqual([])
  const shown = await api['groups:messages']!([t.id]) as { text: string; direct?: string }[]
  expect(shown.map((m) => m.direct)).toEqual([t.lia, t.lia])
})

it('the coordinator reads it later without taking it for a request, the others never see it', async () => {
  const t = team()
  await t.send('preferisco la mattina', t.lia)
  await t.turn(t.lia, 'Segno la mattina')
  await t.send('@Marco @Ada a che punto siamo?')
  const ada = await t.turn(t.ada)
  expect(ada.shown).toContain('(only between the user and Lia, for you to know): preferisco la mattina')
  const marco = await t.turn(t.marco)
  expect(marco.shown).toContain('a che punto siamo?')
  expect(marco.shown).not.toContain('mattina')
})

it('work given in the team chat and a private word do not swallow each other', async () => {
  const t = team()
  await t.send('@Lia cerca tre alberghi')
  await t.turn(t.ada)
  const beside = await t.send('solo in centro', t.lia)
  expect(t.waiting()).toEqual([t.lia, t.lia])
  const first = await t.turn(t.lia, 'Trovati tre alberghi')
  expect(first.shown).toContain('tre alberghi')
  expect(first.shown).not.toContain('solo in centro')
  // the delivery reaches the coordinator even while the other answer is still to come
  expect(t.waiting()).toContain(t.ada)
  const second = await t.turn(t.lia, 'Va bene, solo in centro')
  expect(second.shown).toContain('solo in centro')
  expect(second.shown).not.toContain('cerca tre alberghi')
  expect(teams.groupMessages(t.id).at(-1)).toMatchObject({ root_id: beside, direct: t.lia })
})

it('what the user says to who leads stays between them; a bot that left or is not of the team is refused', async () => {
  const t = team()
  await t.send('ciao', t.ada)
  expect(teams.groupMessages(t.id)[0]!.direct).toBe(t.ada)
  expect((await t.turn(t.ada)).shown).toContain('writing to you alone')
  await t.send('@tutti buongiorno')
  expect((await t.turn(t.ada)).shown).not.toContain('ciao')
  await expect(t.send('ciao', team().lia)).rejects.toThrow()
  setAgentArchived(t.marco, Date.now())
  await expect(t.send('ciao', t.marco)).rejects.toThrow()
})

it('another member cannot quote it', async () => {
  const t = team()
  const said = await t.send('il budget vero è 900', t.lia)
  expect(teams.publicGroupMessage(t.id, said)).toBeNull()
  expect(teams.publicGroupMessage(t.id, said, t.marco)).toBeNull()
  expect(teams.publicGroupMessage(t.id, said, t.lia)?.id).toBe(said)
})

it('an office copy keeps it between the user and that bot, and leaves it out without that bot', async () => {
  const { teamChatOf, chatLines, checkedChat, restoreTeamChat } = await import('../../main/templates/copy-chats')
  const t = team(), back = team()
  await t.send('buongiorno a tutti')
  await t.send('il budget vero è 900', t.lia)
  await t.turn(t.lia, 'Lo tengo per me')
  const names = new Map([['k1', 'Ada'], ['k2', 'Lia'], ['k3', 'Marco']])
  const said = checkedChat(chatLines(teamChatOf(t.id, new Map([[t.ada, 'k1'], [t.lia, 'k2'], [t.marco, 'k3']]))))
  restoreTeamChat(back.id, said, new Map([['k1', back.ada], ['k2', back.lia], ['k3', back.marco]]), names)
  const rows = teams.groupMessages(back.id)
  expect(rows.map((m) => [m.text, m.direct])).toEqual([
    ['buongiorno a tutti', null], ['il budget vero è 900', back.lia], ['Lo tengo per me', back.lia]
  ])
  expect(teams.publicGroupMessage(back.id, rows[1]!.id, back.marco)).toBeNull()
  // the words of a file are history, never something just asked
  await back.send('e adesso?', back.lia)
  const { shown } = await back.turn(back.lia)
  expect(shown).toContain('e adesso?')
  expect(shown).not.toContain('900')
  expect(teamChatOf(t.id, new Map([[t.ada, 'k1'], [t.marco, 'k3']])).map((s) => s.text)).toEqual(['buongiorno a tutti'])
  const other = team()
  restoreTeamChat(other.id, said, new Map([['k1', other.ada]]), names)
  expect(teams.groupMessages(other.id).map((m) => m.text)).toEqual(['buongiorno a tutti'])
})

it('stop drops what the bot had not started in this team and nothing else', async () => {
  const t = team()
  interrupted.length = 0
  await t.send('@Lia cerca tre alberghi')
  await t.send('solo in centro', t.lia)
  const other = teams.createGroup('Altro', '', t.lia, [], t.lia)
  await api['groups:send-user']!([other.id, 'ciao'])
  await api['groups:stop-member']!([t.id, t.lia])
  expect(t.waiting()).toEqual([t.ada])
  expect(interrupted).toEqual([])
  expect(listJobs(db()).filter((j) => j.payload.groupId === other.id && j.status === 'queued')).toHaveLength(1)
  await t.send('@Lia solo il meteo')
  const { shown } = await t.turn(t.lia)
  expect(shown).toContain('solo il meteo')
  expect(shown).not.toContain('alberghi')
})

it('stop interrupts the bot only while it is working for this team', async () => {
  const t = team()
  interrupted.length = 0
  await t.send('cerca un treno', t.lia)
  db().prepare("UPDATE group_turns SET started_at=1 WHERE group_id=? AND member_id=?").run(t.id, t.lia)
  db().prepare("UPDATE jobs SET status='leased' WHERE agent_id=?").run(t.lia)
  const other = teams.createGroup('Altro', '', t.lia, [], t.lia)
  await api['groups:stop-member']!([other.id, t.lia])
  expect(interrupted).toEqual([])
  await api['groups:stop-member']!([t.id, t.lia])
  expect(interrupted).toEqual([t.lia])
})

it('a colleague named in a private answer is not called and does not see it', async () => {
  const t = team()
  const root = await t.send('quanto prende Marco?', t.lia)
  await t.turn(t.lia, 'Il budget di @Marco è 900')
  expect(t.waiting()).toEqual([])
  expect(teams.groupMessages(t.id).at(-1)).toMatchObject({ root_id: root, direct: t.lia })
})

it('what was said about a private file stays private in an office copy', async () => {
  const { teamChatOf } = await import('../../main/templates/copy-chats')
  const t = team()
  const root = await t.send('@Ada leggi il contratto')
  db().prepare("INSERT INTO private_posts(root,group_id,recipient,name,files,status) VALUES(?,?,?,'Ada','[]','done')").run(root, t.id, t.ada)
  teams.addGroupMessage({ groupId: t.id, authorKind: 'agent', authorId: t.ada, authorName: 'Ada', text: 'Vale 900 euro', depth: 1, rootId: root })
  expect(teamChatOf(t.id, new Map([[t.ada, 'k1'], [t.lia, 'k2']])).map((s) => s.to)).toEqual(['k1', 'k1'])
  expect(teamChatOf(t.id, new Map([[t.lia, 'k2']]))).toEqual([])
})
