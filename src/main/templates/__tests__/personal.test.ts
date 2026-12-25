import { afterAll, beforeAll, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'
import { checkedPersonal, importPersonal } from '../personal'
import { db, getAgent, getSetting, listAgents, listRoutines, setDataDir } from '../../store/db'
import { botCellByUser, closeMemoryEngine, openMemoryEngine } from '../../memory/engine'
import { memoryList } from '../../memory/memory-rpc'
const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-personal-'))
beforeAll(async () => {
  setDataDir(dir)
  expect((await openMemoryEngine({ dataDir: dir })).available).toBe(true)
})
afterAll(async () => { await closeMemoryEngine(); rmSync(dir, { recursive: true, force: true }) })
const file = { format: 'homun-personal', version: 1, name: 'Lea', instructions: 'Controlla.',
  routines: ['A', 'B'].map(title => ({ title, schedule: '0 9 * * 1', prompt: 'Riepiloga.' })),
  notes: ['Progetto Orchidea', 'Preferisco tabelle'] }
const raw = JSON.stringify(file)

async function reopen() {
  await closeMemoryEngine()
  db().close()
  db().open()
  expect((await openMemoryEngine({ dataDir: dir })).available).toBe(true)
}

it('rejects invalid schedules before staging and discards private memory on a failed commit', async () => {
  expect(() => checkedPersonal(raw.replace('0 9', '99 9'))).toThrow()
  db().exec("CREATE TRIGGER fail_personal BEFORE INSERT ON routines BEGIN SELECT RAISE(ABORT, 'fixture'); END")
  try { await expect(importPersonal(raw)).rejects.toThrow() }
  finally { db().exec('DROP TRIGGER fail_personal') }
  expect(listAgents()).toEqual([])
  expect(db().prepare('SELECT * FROM personal_import_pending').all()).toEqual([])
})

it('recovers interrupted staging and creates once with private log notes and paused routines', async () => {
  db().exec('CREATE TABLE IF NOT EXISTS personal_import_pending (id TEXT PRIMARY KEY)')
  const orphan = 'agent_' + 'a'.repeat(32)
  db().prepare('INSERT INTO personal_import_pending VALUES (?)').run(orphan)
  await (await botCellByUser(orphan)).put({ body: 'old', source: 'homun:user', confidence: 'stated', tags: ['log'] })
  await reopen()
  const [a, b] = await Promise.all([importPersonal(raw), importPersonal(raw)])
  expect(a.status).toBe('created')
  expect(b).toEqual({ id: a.id, status: 'existing' })
  await reopen()
  expect(await importPersonal(raw)).toEqual({ id: a.id, status: 'existing' })
  expect((await memoryList(orphan)).notes).toEqual([])
  expect(listAgents()).toHaveLength(1)
  expect(getAgent(a.id)).toMatchObject({ importedRole: true, model: null, providerId: null })
  expect(getSetting('approvals.bot.' + a.id, '')).toBe('ask')
  expect(listRoutines(a.id).map(r => r.enabled)).toEqual([0, 0])
  expect(db().prepare('SELECT * FROM jobs').all()).toEqual([])
  expect((await memoryList(a.id, { owner: 'user' })).notes).toEqual([])
  expect((await memoryList(a.id, { owner: 'bot', tier: 'log' })).notes.map(n => n.body).sort()).toEqual([...file.notes].sort())
})

it.each([
  "INSERT ON settings WHEN NEW.key LIKE 'approvals.bot.%'",
  'UPDATE OF role_key ON agents',
  "INSERT ON routines WHEN NEW.title = 'B'",
  'INSERT ON personal_import_pending',
  'DELETE ON personal_import_pending'
])('rejects incomplete copies when SQLite ignores %s', async operation => {
  const prior = listAgents()
  const routines = listRoutines()
  const unique = JSON.stringify({ ...file, instructions: 'Another role ' + operation, notes: [] })
  db().exec(`CREATE TEMP TRIGGER ignore_copy BEFORE ${operation} BEGIN SELECT RAISE(IGNORE); END`)
  try {
    await expect(importPersonal(operation.includes('personal_import_pending') ? JSON.stringify({ ...file, instructions: 'New notes ' + operation }) : unique)).rejects.toThrow()
  } finally {
    db().exec('DROP TRIGGER ignore_copy')
  }
  expect(listAgents()).toEqual(prior)
  expect(listRoutines()).toEqual(routines)
})
