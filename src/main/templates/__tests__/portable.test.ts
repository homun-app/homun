import { afterAll, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'
import { checkedRole, importRole } from '../portable'
import { db, deleteAgent, getAgent, getSetting, instructionHistory, listAgents, listRoutines, setAgentDeleted, setDataDir, setSetting, updateAgent } from '../../store/db'
import { roleRoutine } from '../../../shared/portable-role'

const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-roles-'))
setDataDir(dir)
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const role = { format: 'homun-role', version: 1, name: 'Lea', instructions: 'Controlla i preventivi.',
  routine: { title: 'Preventivi', schedule: '0 9 * * 1', prompt: 'Elenca le offerte.' } }
const raw = JSON.stringify(role)

it('rejects unsupported version, hidden settings, common secrets, ambiguous text and invalid schedules', () => {
  for (const patch of [{ version: 2 }, { memory: [] }, { name: 'A\u202eB' }, { instructions: 'api_key = synthetic' },
    { instructions: 'Bearer synthetictest' }, { routine: { ...role.routine, enabled: true } },
    { routine: { ...role.routine, schedule: '99 7 * * *' } }]) {
    expect(() => checkedRole(JSON.stringify({ ...role, ...patch }))).toThrow()
  }
  expect(listAgents()).toEqual([])
})

it('refuses private bot data before writing anything through the shareable role importer', () => {
  for (const extra of [
    { messages: ['Private draft'] }, { memories: [{ body: 'Private note' }] },
    { files: ['quote.txt'] }, { grants: ['folder'] }, { connections: ['mail'] },
    { routines: [role.routine] }, { routine: { ...role.routine, grants: ['desktop'] } }
  ]) {
    expect(() => importRole(JSON.stringify({ ...role, ...extra }))).toThrow()
  }
  expect(listAgents()).toEqual([])
  for (const table of ['jobs', 'routines']) {
    expect(db().prepare(`SELECT * FROM ${table}`).all()).toEqual([])
  }
  expect(db().prepare("SELECT * FROM settings WHERE key LIKE 'approvals.bot.%'").all()).toEqual([])
})

it('rolls back the bot, consent setting and import key if the last insert fails', () => {
  db().exec("CREATE TRIGGER fail_role BEFORE INSERT ON routines BEGIN SELECT RAISE(ABORT, 'fixture'); END")
  try { expect(() => importRole(raw)).toThrow('fixture') }
  finally { db().exec('DROP TRIGGER fail_role') }
  expect(listAgents()).toEqual([])
  expect(db().prepare("SELECT * FROM settings WHERE key LIKE 'approvals.bot.%'").all()).toEqual([])
})

it('creates once even for simultaneous requests, without jobs, permissions or source history', async () => {
  setSetting('approvals.mode', 'auto')
  const [a, b] = await Promise.all([raw, JSON.stringify(role, null, 2)].map(async s => importRole(s)))
  expect(a.status).toBe('created')
  expect(b).toEqual({ id: a.id, status: 'existing' })
  expect(getAgent(a.id)).toMatchObject({ importedRole: true, model: null, providerId: null })
  expect(instructionHistory(a.id)).toEqual([])
  expect(getSetting('approvals.bot.' + a.id, '')).toBe('ask')
  expect(db().prepare('SELECT * FROM jobs').all()).toEqual([])
  const rows = listRoutines(a.id)
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ ...role.routine, enabled: 0, provenance: 'template', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })
  expect(roleRoutine(rows[0])).toEqual(role.routine)
  const trigger = { type: 'schedule', kind: 'every', every: 'week', mode: 'at', weekday: 1, at: '09:00' } as const
  expect(roleRoutine({ ...rows[0], trigger })).toEqual(role.routine)
  for (const extra of [{ secondCron: '0 8 * * *' }, { mode: 'around' as const }, { recoverWhenBusy: true }, { recoverWhenBusy: false }]) {
    expect(roleRoutine({ ...rows[0], trigger: { ...trigger, ...extra } })).toBeNull()
  }
  updateAgent(a.id, { description: 'Custom' })
  expect(importRole(raw)).toEqual(b)
  expect(getAgent(a.id)?.description).toBe('Custom')
  setAgentDeleted(a.id, Date.now())
  expect(importRole(raw).status).toBe('removed')
  deleteAgent(a.id)
  expect(importRole(raw).status).toBe('created')
  expect(listAgents()).toHaveLength(1)
})
