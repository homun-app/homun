import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import { mkdtempSync, mkdirSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../test-tmp'
import { createAgent, createRoutine, db, getRoutine, getSetting, setDataDir, updateRoutine } from '../../main/store/db'
import { addAgentFolder, removeAgentFolder } from '../../main/store/agent-folders'
import { claimDueJobs } from '../../main/store/jobs'
import { bindFolderWatch, tickFolderWatches } from '../folder-watch'
import { folderSnapshot } from '../folder-snapshot'
import { makeJobRunner } from '../run-job'
import { routinesMethods } from '../api/routines'
import type { FolderWatchTrigger } from '../../shared/types'

const tmp = realpathSync(mkdtempSync(join(TEST_TMP_BASE, 'folder-watch-')))
setDataDir(join(tmp, 'data'))
const store = db()
const deps = { db: store, emit: vi.fn() }
const agent = createAgent('Buyer').id
const step = 300_000
let root: string
let t: FolderWatchTrigger
let id: number
let now: number
const tick = () => tickFolderWatches(deps, now += step)
const jobs = () => store.prepare("SELECT payload_json FROM jobs WHERE kind='routine-run'").all()
const save = (name: string, text = 'PRIVATE') => writeFileSync(join(root, name), text)
beforeEach(() => {
  store.exec('DELETE FROM jobs; DELETE FROM routines')
  root = mkdtempSync(join(tmp, 'reports-'))
  const grant = addAgentFolder(agent, root)
  t = bindFolderWatch(agent, { type: 'folder_watch', root, addedAt: grant.added_at, intervalMin: 5, extension: 'csv' })
  const routine = createRoutine(agent, 'Reports', 'List changes', '', { trigger: t })
  id = routine.id
  now = routine.created_at
})
afterAll(() => { store.close(); rmSync(tmp, { recursive: true, force: true }) })

it('primes quietly, batches only matching relative paths, survives a reopen without replay', async () => {
  mkdirSync(join(root, 'archive'))
  save('one.csv')
  save('old.csv')
  await tick()
  expect(jobs()).toHaveLength(0)
  save('one.csv', 'PRIVATE version 2')
  save('archive/TWO.CSV')
  save('ignored.pdf')
  save('.hidden.csv')
  save('passwords.csv')
  symlinkSync(join(root, 'one.csv'), join(root, 'alias.csv'))
  rmSync(join(root, 'old.csv'))
  await Promise.all([tick(), tickFolderWatches(deps, now)])
  expect(jobs()).toHaveLength(1)
  const json = String(jobs()[0].payload_json)
  expect(json).not.toContain(root)
  expect(json).not.toMatch(/PRIVATE|ignored|hidden|passwords|alias/)
  expect(JSON.parse(json).event.data).toEqual({ counts: { added: 1, removed: 1, modified: 1 }, files: [
    { path: 'archive/TWO.CSV', change: 'added' }, { path: 'one.csv', change: 'modified' }, { path: 'old.csv', change: 'removed' }
  ] })
  store.close()
  store.open()
  await tick()
  expect(jobs()).toHaveLength(1)
  const run = vi.fn(async () => {})
  await makeJobRunner(store, run)(claimDueJobs(store, now, 60000)[0], deps.emit)
  expect(run).toHaveBeenCalledWith(agent, expect.stringContaining('<evento>'), expect.anything(), undefined,
    expect.objectContaining({ externalEvent: true, source: 'routine' }))
})

it('preserves a full reference across a failed read and an interval edit, then pauses after five failures', async () => {
  await tick()
  save('new.csv')
  const fail = async () => { throw Error('partial read') }
  await tickFolderWatches(deps, now += step, fail)
  expect(jobs()).toHaveLength(0)
  updateRoutine(id, { trigger: { ...t, intervalMin: 6 } })
  now += 60_000
  await tick()
  expect(jobs()).toHaveLength(1)
  for (let i = 0; i < 5; i++) await tickFolderWatches(deps, now += 2 * step, fail)
  expect(getRoutine(id)?.enabled).toBe(0)
  expect(jobs()).toHaveLength(1)
})

it('does not deliver stale work after revocation and re-linking', async () => {
  await tick()
  save('new.csv')
  await tick()
  const [job] = claimDueJobs(store, now, 60000)
  removeAgentFolder(agent, root)
  expect(getRoutine(id)).toMatchObject({ enabled: 0, paused_for_away: 0 })
  addAgentFolder(agent, root, 'read', t.addedAt + 1)
  expect(() => bindFolderWatch(agent, t, true)).toThrow()
  const { updateStateTool } = await import('../../main/agent/tools/state')
  const result = await updateStateTool(agent, 'update_state', { target: 'routine', action: 'resume', id }, {})
  expect(result.meta).toMatchObject({ denied: true })
  expect(getRoutine(id)?.enabled).toBe(0)
  updateRoutine(id, { enabled: 1 })
  const run = vi.fn(async () => {})
  await makeJobRunner(store, run)(job, deps.emit)
  expect(run).not.toHaveBeenCalled()
})

it('discards an in-flight read even after pause and resume', async () => {
  await tick()
  save('new.csv')
  await tickFolderWatches(deps, now += step, async (trigger, signal) => {
    const next = await folderSnapshot(trigger, signal)
    updateRoutine(id, { enabled: 0 })
    updateRoutine(id, { enabled: 1 })
    return next
  })
  await tick()
  expect(jobs()).toHaveLength(0)
})

it('rolls back both reference and enqueue when persistence fails', async () => {
  await tick()
  save('new.csv')
  store.exec("CREATE TRIGGER reject_watch BEFORE UPDATE ON settings WHEN NEW.key LIKE 'trigger.folder.%' BEGIN SELECT RAISE(IGNORE); END")
  try {
    await expect(tick()).rejects.toThrow()
    expect(jobs()).toHaveLength(0)
  } finally { store.exec('DROP TRIGGER reject_watch') }
  await tick()
  expect(jobs()).toHaveLength(1)
})

it('requires the same grant and root on edits and dispatch, including replacement at the same path', async () => {
  const api = routinesMethods({} as never)
  expect(() => bindFolderWatch('other', t)).toThrow()
  for (const file of ['../foo', '/etc', '.env', 'a/passwords.csv', 'a/'.repeat(20) + 'b']) {
    expect(() => bindFolderWatch(agent, { ...t, extension: undefined, file })).toThrow()
  }
  await tick()
  renameSync(root, root + '-old')
  mkdirSync(root)
  await expect(api['routines:update-trigger']([id, { trigger: { ...t, identity: undefined } }])).rejects.toThrow()
  await tick()
  expect(getRoutine(id)?.enabled).toBe(0)
  expect(() => api['routines:update']([id, { enabled: 1 }])).toThrow()
  expect(jobs()).toHaveLength(0)
})

it('watches one file, including its creation and removal, without scanning siblings', async () => {
  updateRoutine(id, { trigger: { ...t, extension: undefined, file: 'only.csv' } })
  await tick()
  save('other.csv')
  await tick()
  expect(jobs()).toHaveLength(0)
  save('only.csv')
  await tick()
  rmSync(join(root, 'only.csv'))
  await tick()
  expect(jobs()).toHaveLength(2)
  expect(getSetting('trigger.folder.' + id, null)).toMatchObject({ files: [] })
})
