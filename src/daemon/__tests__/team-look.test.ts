// The icon and color of a team: what is saved, what an existing profile finds,
// and what happens to a name this version does not know. Real store and RPC.
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { TEST_TMP_BASE } from '../../test-tmp'

vi.mock('../../main/agent/loop', () => ({ interrupt: () => undefined }))
const { setDataDir, dataDir, db, createAgent, setSetting } = await import('../../main/store/db')
const groups = await import('../../main/store/groups')
const { buildApiMethods } = await import('../api')
const { TEAM_COLORS, TEAM_ICONS } = await import('../../shared/team-look')
import type { GroupInfo } from '../../shared/types'
import type { JobWorker } from '../worker'

const api = buildApiMethods(() => undefined, { poke: () => undefined } as unknown as JobWorker) as Record<string, (p: unknown[]) => unknown>
const update = async (id: number, patch: unknown) => await api['groups:update']!([id, patch]) as GroupInfo
const saved = (id: number) => ({ ...db().prepare('SELECT icon, color FROM groups WHERE id=?').get(id) as object })
let dir: string

beforeAll(() => {
  dir = mkdtempSync(join(TEST_TMP_BASE, 'team-look-'))
  setDataDir(dir)
  dataDir()
  // A profile from before: the team is there, the two columns are not.
  const old = new DatabaseSync(join(dir, 'sandbot.db'))
  old.exec(`CREATE TABLE groups (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT DEFAULT '',
    created_by TEXT NOT NULL, coordinator_id TEXT, created_at INTEGER NOT NULL, autonomy TEXT DEFAULT 'box', archived_at INTEGER, deleted_at INTEGER);
    INSERT INTO groups(name, description, created_by, created_at, autonomy) VALUES('Acquisti', 'Compra bene', 'user', 5, 'ask')`)
  old.close()
  db()
  setSetting('ui.activeLanguage', 'it')
  groups.addGroupMember(1, createAgent('Ugo', '').id)
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

it('keeps the teams of an existing profile, with nothing chosen', () => {
  expect(groups.getGroup(1)).toMatchObject({ name: 'Acquisti', description: 'Compra bene', created_at: 5, autonomy: 'ask', icon: null, color: null })
})

it('saves a choice, leaves it alone in every other change, and goes back when asked', async () => {
  const bot = createAgent('Lea', ''), team = groups.createGroup('Fiera', '', 'user', [bot.id], bot.id)
  expect(await update(team.id, { icon: 'flag' })).toMatchObject({ icon: 'flag', color: null })
  expect(await update(team.id, { color: 'blue' })).toMatchObject({ icon: 'flag', color: 'blue' })
  expect(await update(team.id, { name: 'Fiera 2026', autonomy: 'ask' })).toMatchObject({ name: 'Fiera 2026', icon: 'flag', color: 'blue' })
  expect((await api['groups:list']!([]) as GroupInfo[]).find((g) => g.id === team.id)).toMatchObject({ icon: 'flag', color: 'blue' })
  expect(await update(team.id, { icon: null, color: null })).toMatchObject({ name: 'Fiera 2026', icon: null, color: null })
})

it('refuses a name that is not in the list before changing anything', async () => {
  for (const patch of [{ icon: 'skull' }, { color: 'green' }, { icon: 'flag', color: 3 }]) {
    await expect(update(1, { name: 'Altro', ...patch })).rejects.toThrow('icona o colore della squadra non validi')
  }
  expect(groups.getGroup(1)).toMatchObject({ name: 'Acquisti', icon: null, color: null })
})

it('shows a look from a later Homun as nothing chosen, without erasing it', async () => {
  db().prepare("UPDATE groups SET icon='rocket', color='gold' WHERE id=1").run()
  expect(await update(1, { description: 'Compra meglio' })).toMatchObject({ description: 'Compra meglio', icon: null, color: null })
  expect(saved(1)).toEqual({ icon: 'rocket', color: 'gold' })
})

it('offers the icons of the approved picker, all of them drawable, and no green', () => {
  expect([new Set(TEAM_ICONS).size, new Set(TEAM_COLORS).size]).toEqual([48, 8])
  expect(TEAM_ICONS.filter((i) => !existsSync(join('node_modules/lucide-react/dist/esm/icons', i + '.mjs')))).toEqual([])
  expect(TEAM_COLORS).not.toContain('green')
})
