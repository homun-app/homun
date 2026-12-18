import { afterEach, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'

vi.mock('../../store/jobs', () => ({ enqueueJob: vi.fn() }))
vi.mock('../cell-backup', () => ({
  backupCellsBeforeMigration: vi.fn(async () => ({ kind: 'none' })),
  CELLS_DIR: 'cells', readCellSchema: vi.fn()
}))

function inventory(root: string) {
  return readdirSync(root, { recursive: true }).map(String).sort().map(name => {
    const path = join(root, name)
    return [name, statSync(path).isDirectory() ? 'dir' : createHash('sha256').update(readFileSync(path)).digest('hex')]
  })
}
let dir: string
afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
  vi.resetModules()
  if (dir) rmSync(dir, { recursive: true, force: true })
})

it.each(['v1', 'unknown', 'io', 'ready', 'legacy', 'changed', 'incomplete'])('registry contract %s', async mode => {
  dir = mkdtempSync(join(TEST_TMP_BASE, 'homun-guard-'))
  const root = join(dir, 'memory')
  mkdirSync(join(root, 'cells'), { recursive: true })
  // Opaque markers only. The fake binding supplies the state, not a SQLite parser.
  writeFileSync(join(root, 'grants.db'), mode)
  writeFileSync(join(root, 'cells', 'test.sqlite'), 'schema-24 sentinel')
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ type: 'commonjs' }))
  writeFileSync(join(dir, 'index.js'), 'module.exports = {Engine:{open(){}},version:()=>"test",buildInfo:()=>({schema:24})}')
  vi.stubEnv('SANDBOT_ENGRAMMA_DIR', dir)
  const { openMemoryEngine, engrammaModule, memoryEngine } = await import('../engine')
  const { backupCellsBeforeMigration } = await import('../cell-backup')
  const mod = (await engrammaModule())!
  const inspect = vi.fn(async () => {
    if (mode === 'io') throw new Error('IO')
    return { code: mode === 'v1' ? 'MIGRATION_REQUIRED' : mode === 'unknown' ? 'UNKNOWN' : 'READY' }
  })
  if (mode !== 'legacy') Object.assign(mod, { preflight: inspect })
  const open = vi.fn(async () => {
    if (mode === 'changed') throw Object.assign(new Error('changed'), { code: 'MIGRATION_REQUIRED' })
    return { ...(mode === 'ready' ? { reader: vi.fn(), grants: { list: vi.fn(), of: vi.fn() } } : {}), close: vi.fn(), modelStatus: async () => ({ present: false }) }
  })
  Object.assign(mod.Engine, { open })
  const before = inventory(dir)
  const result = await openMemoryEngine({ dataDir: dir, embedder: 'none' })
  expect(inventory(dir)).toEqual(before)
  const proceed = ['ready', 'legacy', 'changed', 'incomplete'].includes(mode)
  expect(backupCellsBeforeMigration).toHaveBeenCalledTimes(proceed ? 1 : 0)
  expect(open).toHaveBeenCalledTimes(proceed ? 1 : 0)
  if (mode !== 'legacy') expect(inspect).toHaveBeenCalledWith({ root })
  if (mode === 'legacy' || mode === 'ready') expect(result.available).toBe(true)
  else {
    const reason = mode === 'changed' || mode === 'v1' ? 'migration-required' : 'open'
    expect(result).toMatchObject({ available: false, reason })
    await expect(memoryEngine()).rejects.toMatchObject({ reason })
    if (reason === 'migration-required') expect(result.error).toContain('offline')
  }
})
