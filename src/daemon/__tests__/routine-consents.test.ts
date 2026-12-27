// The single list of the routines that use a chat consent given before the two
// were separate: read from what really ran, answered once, nothing stops before.
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../test-tmp'

const store = await import('../../main/store/db')
const { answerRoutineConsents, routineConsents } = await import('../routine-consents')

const TMP = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-routine-consents-'))
beforeAll(() => { store.setDataDir(TMP) })
afterAll(() => rmSync(TMP, { recursive: true, force: true }))
beforeEach(() => { for (const table of ['grants', 'routines', 'entries']) store.db().exec(`DELETE FROM ${table}`) })

const old = (target: string, agentId: string | null): number => {
  store.addGrant('comando_mac', target, undefined, undefined, agentId)
  return store.listGrants().find(g => g.target === target && g.agentId === agentId)!.id
}
const run = (agentId: string, opening: Record<string, unknown>, ...commands: string[]): void => {
  store.appendEntry({ agentId, kind: 'message', role: 'user', content: 'go', meta: opening })
  for (const command of commands) {
    store.appendEntry({ agentId, kind: 'tool-call', role: 'assistant', content: 'comando_mac', meta: { id: command, name: 'comando_mac', arguments: JSON.stringify({ command }) } })
  }
}
const routineOf = (agentId: string, title: string) => store.createRoutine(agentId, title, 'do it', '0 9 * * *')

it('names the routines that used each consent, and only those that still exist', async () => {
  const bot = store.createAgent('Ada', '').id
  const status = old('git status', bot)
  const list = old('ls', null)
  routineOf(bot, 'Morning')
  routineOf(bot, 'Evening')
  run(bot, { initiator: 'ROUTINE', routineTitle: 'Morning' }, 'git status && ls ~/Projects')
  run(bot, { initiator: 'ROUTINE', routineTitle: 'Deleted one' }, 'ls')
  run(bot, {}, 'git status')
  expect(await routineConsents()).toEqual([
    { id: status, target: 'git status', agentId: bot, routines: [{ agentId: bot, title: 'Morning' }] },
    { id: list, target: 'ls', agentId: null, routines: [{ agentId: bot, title: 'Morning' }] }
  ])
})

it('one answer settles the consents shown, and leaves alone one that was not', async () => {
  const bot = store.createAgent('Ada', '').id
  routineOf(bot, 'Morning')
  const [keep, stop, unseen] = [old('ls', bot), old('cat', bot), old('grep', bot)]
  answerRoutineConsents([keep, stop], [keep, unseen])
  const now = new Map(store.listGrants().map(g => [g.id, g.routines]))
  expect([now.get(keep), now.get(stop), now.get(unseen)]).toEqual([1, 0, null])
  expect((await routineConsents()).map(c => c.id)).toEqual([unseen])
  answerRoutineConsents([keep], [])
  expect(store.listGrants().find(g => g.id === keep)!.routines).toBe(1)
})
