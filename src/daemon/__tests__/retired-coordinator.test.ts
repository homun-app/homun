// A team must never stay in the hands of a bot that was archived or deleted, and a turn that was
// waiting for that bot must not keep the team busy for ever.
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../test-tmp'

vi.mock('../../main/agent/loop', () => ({ interrupt: () => undefined }))

const { setDataDir, db, createAgent, setAgentArchived, saveProviders, updateAgent, deleteAgent } = await import('../../main/store/db')
const teams = await import('../../main/store/groups')
const { missionCommand, teamMissions } = await import('../../main/store/missions')
const { listJobs } = await import('../../main/store/jobs')
const { coordinatorNowText } = await import('../../main/agent/group-turns')
const { buildApiMethods } = await import('../api')
const { runGroupTurnJob } = await import('../group-runner')
import type { JobWorker } from '../worker'

const api = buildApiMethods(() => undefined, { poke: () => undefined } as unknown as JobWorker)
const call = async (name: string, ...args: unknown[]): Promise<unknown> => api[name]!(args)
const dir = mkdtempSync(join(TEST_TMP_BASE, 'retired-coordinator-'))
beforeAll(() => { setDataDir(dir); db() })
afterAll(() => { db().close(); rmSync(dir, { recursive: true, force: true }) })

function team(size: number) {
  const bots = Array.from({ length: size }, (_, i) => createAgent(`Bot${i}`, '').id)
  const { id } = teams.createGroup('Studio', '', bots[0]!, bots.slice(1), bots[0]!)
  // who joined first takes over: the same instant would leave it to chance
  bots.forEach((bot, i) => db().prepare('UPDATE group_members SET joined_at=? WHERE group_id=? AND agent_id=?').run(i, id, bot))
  const ask = (text = 'hello') => {
    const message = teams.addGroupMessage({ groupId: id, authorKind: 'user', authorId: null, authorName: 'user', text, depth: 0 })
    return { message, to: teams.scheduleTurnsForMessage(message, () => undefined).jobs.map((j) => j.agentId) }
  }
  return {
    id, bots, ask,
    lead: () => teams.getGroup(id)!.coordinator_id,
    lines: () => teams.groupMessages(id).filter((m) => m.author_kind === 'system').map((m) => m.text),
    jobs: () => listJobs(db()).filter((j) => j.payload.groupId === id && ['queued', 'leased'].includes(j.status)),
    turns: () => db().prepare('SELECT member_id AS bot, outcome FROM group_turns WHERE group_id=? ORDER BY rowid').all(id).map((r) => ({ ...r })),
    /** The bot answered: its turn is over and its words are in the team. */
    answered(bot: string, root: number) {
      teams.addGroupMessage({ groupId: id, rootId: root, authorKind: 'agent', authorId: bot, authorName: bot, text: 'done', depth: 1 })
      db().prepare("UPDATE group_turns SET outcome='SENT', started_at=1, ended_at=2 WHERE group_id=? AND member_id=? AND outcome IS NULL").run(id, bot)
      db().prepare("UPDATE jobs SET status='done' WHERE agent_id=? AND kind='group-turn'").run(bot)
    }
  }
}

it.each(['agents:archive', 'agents:delete'])('%s: another bot leads, the team reads it, and the one that left stays a member', async (method) => {
  const t = team(7)
  await call(method, t.bots[0])
  expect(t.lead()).toBe(t.bots[1])
  expect(t.lines()).toEqual([coordinatorNowText('Bot1')])
  expect(teams.isGroupMember(t.id, t.bots[0]!)).toBe(true)
  // a team this big answers only through who leads it
  expect(t.ask().to).toEqual([t.bots[1]])
  await call(method === 'agents:archive' ? 'agents:unarchive' : 'agents:restore', t.bots[0])
  expect(t.lead()).toBe(t.bots[1])
  expect(t.lines()).toHaveLength(1)
})

it('changes nothing when a member that does not lead is archived', async () => {
  const t = team(3)
  await call('agents:archive', t.bots[2])
  expect(t.lead()).toBe(t.bots[0])
  expect(t.lines()).toEqual([])
})

it('leaves everything as it is when nobody else can lead, until somebody comes back', async () => {
  const t = team(2)
  await call('agents:archive', t.bots[1])
  await call('agents:archive', t.bots[0])
  expect(t.lead()).toBe(t.bots[0])
  expect(t.lines()).toEqual([])
  await call('agents:unarchive', t.bots[1])
  expect(t.lead()).toBe(t.bots[1])
  expect(t.lines()).toEqual([coordinatorNowText('Bot1')])
})

it('finds somebody to lead when an archived team comes back without its coordinator', async () => {
  const t = team(2)
  await call('groups:archive', t.id)
  await call('agents:archive', t.bots[0])
  await call('groups:unarchive', t.id)
  expect(t.lead()).toBe(t.bots[1])
  expect(t.lines()).toEqual([coordinatorNowText('Bot1')])
})

it('lets an archived team choose when it comes back, even after a restart', async () => {
  const t = team(2)
  await call('groups:archive', t.id)
  await call('agents:archive', t.bots[0])
  teams.migrateGroupCoordinators()
  expect(t.lead()).toBe(t.bots[0])
  await call('groups:unarchive', t.id)
  expect(t.lines()).toEqual([coordinatorNowText('Bot1')])
})

it('never picks a member that is gone from the profile, or a helper', async () => {
  const t = team(3)
  const helper = createAgent('Helper', '').id
  db().prepare('UPDATE agents SET parent_id=? WHERE id=?').run(t.bots[1]!, helper)
  for (const [i, id] of ['agent_lost', helper].entries()) db().prepare('INSERT INTO group_members(group_id, agent_id, joined_at) VALUES(?,?,?)').run(t.id, id, i - 5)
  await call('agents:archive', t.bots[0])
  expect(t.lead()).toBe(t.bots[1])
})

it('refuses to hand the team back to an archived bot', async () => {
  const t = team(2)
  await call('agents:archive', t.bots[0])
  await expect(call('groups:update', t.id, { coordinatorId: t.bots[0] })).rejects.toThrow()
  // nothing is written, not even who leaves
  await expect(call('groups:update', t.id, { removeMemberIds: [t.bots[1]], coordinatorId: t.bots[0] })).rejects.toThrow()
  expect(teams.isGroupMember(t.id, t.bots[1]!)).toBe(true)
  expect(t.lead()).toBe(t.bots[1])
})

it('repairs at startup only the teams left in the hands of a retired bot, once', () => {
  const healthy = team(3)
  const second = teams.createGroup('Second', '', healthy.bots[0]!, healthy.bots.slice(1), healthy.bots[2]!)
  const broken = team(3)
  const alone = team(1)
  setAgentArchived(broken.bots[0]!, 1)
  setAgentArchived(alone.bots[0]!, 1)
  const before = teams.listGroups()
  const messages = () => db().prepare('SELECT count(*) AS n FROM group_messages').get()!.n
  const count = messages()
  teams.migrateGroupCoordinators()
  const after = teams.listGroups()
  expect(after).toEqual(before.map((g) => (g.id === broken.id ? { ...g, coordinator_id: broken.bots[1] } : g)))
  expect(after.find((g) => g.id === second.id)!.coordinator_id).toBe(healthy.bots[2])
  teams.migrateGroupCoordinators()
  expect(teams.listGroups()).toEqual(after)
  expect(messages()).toBe(count)
})

it('gives the lead to a bot that joins a team left with a retired one', async () => {
  const t = team(1)
  const fresh = createAgent('Fresh', '').id
  await call('agents:archive', t.bots[0])
  await call('groups:update', t.id, { addMemberIds: [fresh] })
  expect(t.lead()).toBe(fresh)
  expect(t.lines()).toEqual([coordinatorNowText('Fresh')])
})

it('frees at startup the turns whose job is gone, and only those', () => {
  const t = team(2)
  t.ask('@tutti hello')
  db().prepare('DELETE FROM jobs WHERE agent_id=?').run(t.bots[1]!)
  // stopped while it was answering, or before it began
  db().prepare('UPDATE group_turns SET started_at=1 WHERE member_id=?').run(t.bots[1]!)
  teams.migrateGroupCoordinators()
  expect(t.turns().map((r) => r.outcome)).toEqual([null, 'CANCELLED'])
  expect(t.ask('@tutti hello').to).toEqual([t.bots[1]])
})

it.each(['archive', 'startup'])('shows as cancelled the long jobs of who led, and keeps a report already delivered (%s)', async (how) => {
  const t = team(2)
  const start = () => missionCommand(t.id, { action: 'start', objective: 'Brief', criteria: ['Check'] })
  const running = start()
  const delivered = start()
  const state = (root: number) => teamMissions(t.id).get(root)!.state
  teams.addGroupMessage({ groupId: t.id, rootId: delivered, authorKind: 'agent', authorId: t.bots[0]!, authorName: 'Bot0', text: 'The report', summary: true, depth: 1 })
  const asked = teams.addGroupMessage({ groupId: t.id, rootId: running, authorKind: 'agent', authorId: t.bots[0]!, authorName: 'Bot0', text: '@Bot1 look', depth: 1 })
  expect(teams.scheduleTurnsForMessage(asked, () => undefined).jobs).toHaveLength(1)
  expect(state(running)).toBe('working')
  if (how === 'archive') await call('agents:archive', t.bots[0])
  else {
    setAgentArchived(t.bots[0]!, 1)
    db().prepare('DELETE FROM jobs WHERE agent_id=?').run(t.bots[0]!)
    teams.migrateGroupCoordinators()
  }
  expect(state(running)).toBe('cancelled')
  expect(state(delivered)).toBe('review')
  expect(t.jobs()).toEqual([])
  expect(t.turns().find((r) => r.bot === t.bots[1])).toEqual({ bot: t.bots[1], outcome: 'CANCELLED' })
})

it('ends the waiting turn of an archived bot: the team closes its work, and the bot works again once back', async () => {
  const t = team(3)
  const { message } = t.ask('@tutti hello')
  t.answered(t.bots[0]!, message.id)
  t.answered(t.bots[1]!, message.id)
  await call('agents:archive', t.bots[2])
  expect(t.turns().find((r) => r.bot === t.bots[2])!.outcome).toBe('CANCELLED')
  expect(t.jobs().map((j) => ({ bot: j.agent_id, closing: j.payload.closing, root: j.payload.rootId })))
    .toEqual([{ bot: t.bots[0], closing: true, root: message.id }])
  await call('agents:unarchive', t.bots[2])
  expect(t.ask('@tutti hello').to).toContain(t.bots[2])
})

it('closes the work when the bot it waits for is deleted for good by the one that created it', async () => {
  const t = team(3)
  db().prepare('UPDATE agents SET created_by=? WHERE id=?').run(t.bots[0]!, t.bots[2]!)
  const { message } = t.ask('@tutti hello')
  t.answered(t.bots[0]!, message.id)
  t.answered(t.bots[1]!, message.id)
  const { deleteAgentTool } = await import('../../main/agent/tools/agents')
  expect((await deleteAgentTool(t.bots[0]!, 'delete_agent', { agentId: t.bots[2] }, {})).output).toContain('deleted')
  expect(t.turns().find((r) => r.bot === t.bots[2])!.outcome).toBe('CANCELLED')
  expect(t.jobs().map((j) => ({ bot: j.agent_id, closing: j.payload.closing }))).toEqual([{ bot: t.bots[0], closing: true }])
})

it.each(['archived', 'deleted'])('closes the work when the last bot is %s while it is answering', async (how) => {
  const t = team(3)
  const { message } = t.ask('@tutti hello')
  t.answered(t.bots[0]!, message.id)
  t.answered(t.bots[1]!, message.id)
  const job = t.jobs()[0]!
  saveProviders([{ id: 'offline', name: 'Offline', kind: 'openai', baseUrl: 'http://127.0.0.1:9', apiKey: '', enabled: true }])
  updateAgent(t.bots[2]!, { providerId: 'offline', model: 'none' })
  await expect(runGroupTurnJob(db(), {
    now: Date.now, interrupt: () => undefined, armTimeout: () => () => undefined,
    runTurn: async () => { if (how === 'archived') await call('agents:archive', t.bots[2]); else deleteAgent(t.bots[2]!); throw new Error('no longer its job') }
  }, job, () => undefined)).rejects.toThrow('no longer its job')
  expect(t.turns().find((r) => r.bot === t.bots[2])!.outcome).toBe('CANCELLED')
  expect(t.jobs().map((j) => ({ bot: j.agent_id, closing: j.payload.closing }))).toEqual([{ bot: t.bots[0], closing: true }])
})

it('lets the new coordinator close the work the old one was about to close', async () => {
  const t = team(3)
  const { message } = t.ask('@tutti hello')
  t.answered(t.bots[1]!, message.id)
  t.answered(t.bots[2]!, message.id)
  await call('agents:archive', t.bots[0])
  expect(t.jobs().map((j) => ({ bot: j.agent_id, closing: j.payload.closing }))).toEqual([{ bot: t.bots[1], closing: true }])
})

it('does not close twice a work the old coordinator had already summed up', async () => {
  const t = team(3)
  const { message } = t.ask('@tutti hello')
  t.answered(t.bots[1]!, message.id)
  t.answered(t.bots[2]!, message.id)
  teams.addGroupMessage({ groupId: t.id, rootId: message.id, authorKind: 'agent', authorId: t.bots[0]!, authorName: 'Bot0', text: 'Summary', summary: true, depth: 1 })
  await call('agents:archive', t.bots[0])
  expect(t.jobs()).toEqual([])
})

it('wakes every member of a team archived with turns waiting, once it is back', async () => {
  const t = team(3)
  t.ask('@tutti hello')
  await call('groups:archive', t.id)
  expect(t.jobs()).toEqual([])
  await call('groups:unarchive', t.id)
  expect(t.ask('@tutti hello').to.sort()).toEqual([...t.bots].sort())
})

it.each(['agents:archive', 'agents:delete'])('%s: a question nobody had started goes to who leads now', async (method) => {
  const t = team(3)
  // the question joins a turn already waiting for the words of another member
  const first = teams.postGroupMessage({ groupId: t.id, authorKind: 'agent', authorId: t.bots[2]!, authorName: 'Bot2', text: 'done', depth: 1 })
  const { message } = t.ask()
  expect(t.jobs().map((j) => j.payload.sourceMessageId)).toEqual([first.id])
  await call(method, t.bots[0])
  expect(t.jobs().map((j) => [j.agent_id, j.payload.sourceMessageId])).toEqual([[t.bots[1], message.id]])
})

it('a turn cut off by a restart does not keep the team busy once its bot is archived', async () => {
  const t = team(3)
  t.ask()
  db().prepare('UPDATE group_turns SET started_at=1 WHERE group_id=?').run(t.id)
  await call('agents:archive', t.bots[0])
  expect(t.turns().find((x) => x.bot === t.bots[0])!.outcome).toBe('CANCELLED')
})
