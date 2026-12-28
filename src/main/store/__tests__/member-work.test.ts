// The steps of a member beside its team: real actions only, and only the ones done for that team.
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { teamWork } from '../../../shared/work-cost'
import { TEST_TMP_BASE } from '../../../test-tmp'
import * as store from '../db'
import { addGroupMessage, createGroup } from '../groups'
import { claimDueJobs, enqueueJob } from '../jobs'
import { memberWork } from '../member-work'
import { inWork } from '../work-context'

let dir: string
beforeAll(() => { dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-member-work-')); store.setDataDir(dir); store.db() })
afterAll(() => { rmSync(dir, { recursive: true, force: true }) })
beforeEach(() => {
  for (const t of ['entries', 'agents', 'groups', 'group_members', 'group_messages', 'jobs']) store.db().exec(`DELETE FROM ${t}`)
})

const call = (agentId: string, id: string, name: string, input: object): void =>
  void store.appendEntry({ agentId, kind: 'tool-call', role: 'assistant', content: name, meta: { id, name, arguments: JSON.stringify(input) } })
const result = (agentId: string, callId: string, more: object = {}): void =>
  void store.appendEntry({ agentId, kind: 'tool-result', role: 'system', content: 'the answer of the tool', meta: { callId, ...more } })
function team() {
  const lead = store.createAgent('Capo', ''), bot = store.createAgent('Lia', '')
  const group = createGroup('Fiere', '', lead.id, [bot.id], lead.id)
  const ask = (text: string): number => addGroupMessage({ groupId: group.id, authorKind: 'user', authorId: null, authorName: 'user', text }).id
  return { lead: lead.id, bot: bot.id, group: group.id, ask }
}

it('tells the steps of each job in order, what failed and what is going on, without the text of a command', () => {
  const { bot, group, ask } = team()
  const first = ask('Cerca le fiere'), second = ask('Ora i prezzi')
  inWork(teamWork(group, first), () => {
    call(bot, 'a', 'web_fetch', { url: 'https://fiere.example/2027' }); result(bot, 'a')
    call(bot, 'b', 'run-command', { command: 'cat segreto.txt' }); result(bot, 'b', { error: true })
    call(bot, 'c', 'post_to_group', { text: 'Ecco' }); result(bot, 'c')
  })
  enqueueJob(store.db(), { agentId: bot, kind: 'group-turn', payload: { groupId: group, memberId: bot, nonce: 'n', sourceMessageId: second }, runAt: 1, now: 1 })
  claimDueJobs(store.db(), 2, 60_000)
  expect(memberWork(group, bot).at(-1)).toMatchObject({ message: second, running: true, startedAt: null, steps: [] })
  inWork(teamWork(group, second), () => call(bot, 'd', 'read-file', { path: '/workspace/prezzi.csv' }))

  const works = memberWork(group, bot)
  expect(works.map((w) => [w.message, w.running, w.steps.map((s) => [s.tool, s.target, s.doneAt !== null, s.failed])])).toEqual([
    [first, false, [['web_fetch', 'https://fiere.example/2027', true, false], ['run-command', '', true, true]]],
    [second, true, [['read-file', '/workspace/prezzi.csv', false, false]]]
  ])
  expect(works[0]!.endedAt).not.toBeNull()
  expect(works[1]).toMatchObject({ endedAt: null, startedAt: expect.any(Number) })
  expect(JSON.stringify(works)).not.toMatch(/segreto|the answer of the tool/)
})

it('never tells what the bot does in its private chat or in another team, nor anything of who is not a member', () => {
  const { lead, bot, group } = team()
  const other = createGroup('Altra', '', lead, [bot], lead)
  call(bot, 'p', 'web_fetch', { url: 'https://privato.example' })
  inWork(`7:${bot}`, () => call(bot, 'q', 'web_fetch', { url: 'https://privato.example' }))
  inWork(teamWork(other.id, 3), () => call(bot, 'r', 'web_fetch', { url: 'https://altra.example' }))
  enqueueJob(store.db(), { agentId: bot, kind: 'user-message', payload: { text: 'privato' }, runAt: 1, now: 1 })
  claimDueJobs(store.db(), 2, 60_000)
  expect(memberWork(group, bot)).toEqual([])
  expect(memberWork(other.id, bot)).toHaveLength(1)
  const outsider = store.createAgent('Estraneo', '')
  inWork(teamWork(group, 1), () => call(outsider.id, 's', 'web_fetch', { url: 'https://estraneo.example' }))
  expect(memberWork(group, outsider.id)).toEqual([])
})
