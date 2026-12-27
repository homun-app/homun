// A crash of a pre-registry Homun leaves -wal/-shm files next to the cells,
// and the engine with a preflight refuses such an archive. These tests use
// plain SQLite cells and a real SIGKILL, never the native module.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync, writeSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'
import { setDiskSpaceProbeForTests } from '../../sandbox/disk-space'
import { backupStatus } from '../backup-status'
import { settleStoppedArchive } from '../archive-settle'

vi.mock('../../store/jobs', () => ({ enqueueJob: vi.fn() }))

const ROOT = mkdtempSync(join(TEST_TMP_BASE, 'homun-settle-'))
afterAll(() => rmSync(ROOT, { recursive: true, force: true }))
const NOW = new Date('2026-12-25T10:00:00Z')
const BACKUP = 'memory-backup-schema24-2026-12-25'

/** Two checkpointed notes, then `late` separate commits that live only in the WAL. */
function crashedCell(dir: string, name: string, late = 3): string {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${name}.sqlite`)
  const r = spawnSync(process.execPath, ['--no-warnings', '-e',
    `const { DatabaseSync } = require('node:sqlite'); const d = new DatabaseSync(process.argv[1]);
     d.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT); INSERT INTO meta VALUES('schema_version','24'); CREATE TABLE ops(seq INTEGER PRIMARY KEY, body TEXT); INSERT INTO ops(body) VALUES('one'),('two'); PRAGMA wal_checkpoint(TRUNCATE)");
     for (let i = 0; i < ${late}; i++) d.prepare('INSERT INTO ops(body) VALUES(?)').run('late ' + i + 'x'.repeat(3000));
     process.kill(process.pid, 'SIGKILL')`, file], { encoding: 'utf8' })
  expect(r.signal).toBe('SIGKILL')
  expect(statSync(`${file}-wal`).size).toBeGreaterThan(0)
  return file
}
function cleanCell(dir: string, name: string): string {
  const file = crashedCell(dir, name)
  const d = new DatabaseSync(file); d.exec('PRAGMA wal_checkpoint(TRUNCATE)'); d.close()
  rmSync(`${file}-wal`, { force: true }); rmSync(`${file}-shm`, { force: true })
  return file
}
const sha = (f: string): string => createHash('sha256').update(readFileSync(f)).digest('hex')
const inventory = (dir: string): string[] => (readdirSync(dir, { recursive: true }) as string[]).sort()
  .map((n) => (statSync(join(dir, n)).isFile() ? `${n} ${sha(join(dir, n))}` : `${n}/`))
const bodies = (file: string): number => {
  const d = new DatabaseSync(file, { readOnly: true })
  try { return Number((d.prepare('SELECT count(*) n FROM ops').get() as { n: number }).n) } finally { d.close() }
}
const run = (dataDir: string) => settleStoppedArchive({ dataDir, engineSchema: 24, now: NOW })

let n = 0
let dir = ''
let cells = ''
beforeEach(() => { dir = join(ROOT, `p${++n}`); cells = join(dir, 'memory', 'cells') })
afterEach(() => { setDiskSpaceProbeForTests(null); vi.unstubAllEnvs(); vi.resetModules() })

describe('settling a stopped pre-registry archive', () => {
  it('merges the pending writes of every interrupted cell and keeps the original byte for byte', async () => {
    const a = crashedCell(cells, 'utente'); const b = crashedCell(cells, 'bot-agent_1', 7)
    const before = inventory(join(dir, 'memory'))
    expect(await run(dir)).toEqual({ kind: 'done', dir: join(dir, BACKUP), cells: 2 })
    expect(readdirSync(cells).sort()).toEqual(['bot-agent_1.sqlite', 'utente.sqlite'])
    expect([bodies(a), bodies(b)]).toEqual([5, 9])
    expect(inventory(join(dir, BACKUP))).toEqual(before)
    expect(backupStatus(dir)).toEqual([{ date: '2026-12-25', schema: 24, state: 'unknown' }])
    expect(readdirSync(dir).sort()).toEqual(['memory', BACKUP])
  })

  it('merges a WAL whose index is missing', async () => {
    const a = crashedCell(cells, 'utente'); rmSync(`${a}-shm`)
    expect((await run(dir)).kind).toBe('done')
    expect(bodies(a)).toBe(5)
  })

  it('leaves a cell without pending files untouched', async () => {
    const clean = cleanCell(cells, 'fermo'); crashedCell(cells, 'utente')
    const before = [sha(clean), statSync(clean).mtimeMs]
    expect(await run(dir)).toMatchObject({ kind: 'done', cells: 1 })
    expect([sha(clean), statSync(clean).mtimeMs]).toEqual(before)
  })

  it('does nothing when there is nothing pending', async () => {
    cleanCell(cells, 'utente'); const before = inventory(dir)
    expect(await run(dir)).toEqual({ kind: 'none' })
    expect(inventory(dir)).toEqual(before)
    expect(await run(join(ROOT, 'missing'))).toEqual({ kind: 'none' })
  })

  it.each(['grants.db', 'grants.db-journal', 'grants.db-wal', 'device.key', 'devices.db', '.migration-pending', 'DO-NOT-RESTORE.txt'])(
    'never touches an archive that has %s', async (name) => {
      crashedCell(cells, 'utente'); writeFileSync(join(dir, 'memory', name), 'x'); const before = inventory(dir)
      expect(await run(dir)).toEqual({ kind: 'none' })
      expect(inventory(dir)).toEqual(before)
    })

  it.each([
    ['an unknown file', () => writeFileSync(join(cells, 'note.txt'), 'x')],
    ['a WAL without its cell', () => writeFileSync(join(cells, 'orfana.sqlite-wal'), 'x')],
    ['a rollback journal', () => writeFileSync(join(cells, 'utente.sqlite-journal'), 'x')],
    ['a linked cell', () => symlinkSync(join(cells, 'utente.sqlite'), join(cells, 'altra.sqlite'))]
  ])('leaves an archive with %s to the engine', async (_name, spoil) => {
    crashedCell(cells, 'utente'); spoil(); const before = inventory(dir)
    expect(await run(dir)).toEqual({ kind: 'none' })
    expect(inventory(dir)).toEqual(before)
  })

  it('never touches a cell newer than the engine', async () => {
    crashedCell(cells, 'utente'); const before = inventory(dir)
    expect(await settleStoppedArchive({ dataDir: dir, engineSchema: 23, now: NOW })).toEqual({ kind: 'none' })
    expect(inventory(dir)).toEqual(before)
  })

  it('after a power cut keeps every note SQLite can still read, and says some are missing', async () => {
    const f = crashedCell(cells, 'utente')
    rmSync(`${f}-shm`)
    // Damage the last frame but one: the writes before it are whole, a later commit cannot be read.
    const size = statSync(`${f}-wal`).size
    flip(`${f}-wal`, size - 4120 - 100)
    const before = inventory(join(dir, 'memory'))
    const r = await run(dir)
    expect(r).toMatchObject({ kind: 'done', cells: 1, incomplete: true })
    expect(bodies(f)).toBeGreaterThanOrEqual(2)
    expect(bodies(f)).toBeLessThan(5)
    expect(inventory(join(dir, BACKUP)), 'the original keeps the unread part').toEqual(before)
  })

  it('refuses a WAL with a damaged header and changes nothing', async () => {
    crashedCell(cells, 'bot-agent_1'); const bad = crashedCell(cells, 'utente')
    rmSync(`${bad}-shm`); flip(`${bad}-wal`, 17); const before = inventory(dir)
    expect(await run(dir)).toMatchObject({ kind: 'failed' })
    expect(inventory(dir), 'no half work and no backup left behind').toEqual(before)
  })

  it('refuses a damaged cell and changes nothing', async () => {
    const f = crashedCell(cells, 'utente', 1)
    const fd = openSync(f, 'r+'); writeSync(fd, Buffer.alloc(4096, 0x5a), 0, 4096, 4096); closeSync(fd)
    const before = inventory(dir)
    expect(await run(dir)).toMatchObject({ kind: 'failed' })
    expect(inventory(dir)).toEqual(before)
  })

  it('leaves an unreadable cell to the next checks, but settles nothing next to it', async () => {
    mkdirSync(cells, { recursive: true }); writeFileSync(join(cells, 'rotta.sqlite'), 'not a database')
    const alone = inventory(dir)
    expect(await run(dir)).toEqual({ kind: 'none' })
    expect(inventory(dir)).toEqual(alone)
    crashedCell(cells, 'utente')
    const both = inventory(dir)
    expect(await run(dir)).toMatchObject({ kind: 'failed', error: expect.stringContaining('rotta.sqlite') })
    expect(inventory(dir)).toEqual(both)
  })

  it('accepts the torn tail of a write that was never committed', async () => {
    const f = crashedCell(cells, 'utente'); rmSync(`${f}-shm`)
    writeFileSync(`${f}-wal`, readFileSync(`${f}-wal`).subarray(0, -100))
    expect((await run(dir)).kind).toBe('done')
    expect(bodies(f)).toBe(4)
  })

  it.each([
    ['zero bytes', (f: string) => writeFileSync(f, '')],
    ['a header and nothing else', (f: string) => { const d = new DatabaseSync(f); d.exec('PRAGMA journal_mode=WAL'); d.close() }]
  ])('sets aside a cell that was never born (%s) instead of locking the others', async (_name, make) => {
    const good = crashedCell(cells, 'utente'); make(join(cells, 'bot-agent_9.sqlite'))
    expect(await run(dir)).toEqual({ kind: 'done', dir: join(dir, BACKUP), cells: 1 })
    expect(readdirSync(cells)).toEqual(['utente.sqlite'])
    expect(readdirSync(join(dir, BACKUP, 'cells'))).toContain('bot-agent_9.sqlite')
    expect(bodies(good)).toBe(5)
  })

  it('leaves a database it does not know to the engine', async () => {
    crashedCell(cells, 'utente')
    const d = new DatabaseSync(join(cells, 'altro.sqlite')); d.exec('CREATE TABLE t(x)'); d.close()
    const before = inventory(dir)
    expect(await run(dir)).toEqual({ kind: 'none' })
    expect(inventory(dir)).toEqual(before)
  })

  it('removes the file Finder leaves in the folder', async () => {
    cleanCell(cells, 'utente'); writeFileSync(join(cells, '.DS_Store'), 'x')
    expect(await run(dir)).toEqual({ kind: 'none' })
    expect(readdirSync(cells)).toEqual(['utente.sqlite'])
  })

  it('stops without enough space and says how much is missing', async () => {
    crashedCell(cells, 'utente'); const before = inventory(dir)
    setDiskSpaceProbeForTests(() => 1000)
    const r = await run(dir)
    expect(r).toMatchObject({ kind: 'no-space', freeBytes: 1000 })
    if (r.kind === 'no-space') expect(r.missingBytes).toBe(r.neededBytes - 1000)
    expect(inventory(dir)).toEqual(before)
  })

  it('stops while another process still uses a cell', async () => {
    const f = crashedCell(cells, 'utente')
    const other = new DatabaseSync(f); other.exec('BEGIN; SELECT * FROM ops')
    other.prepare('SELECT count(*) FROM ops').get()
    try { expect(await run(dir)).toMatchObject({ kind: 'failed' }) } finally { other.close() }
    expect(bodies(f)).toBe(5)
  })

  it('resumes after an interruption: drops half copies, reuses a good backup, keeps the first one', async () => {
    const a = crashedCell(cells, 'utente'); const b = crashedCell(cells, 'bot-agent_1')
    cpSync(join(dir, 'memory'), join(dir, BACKUP), { recursive: true })
    mkdirSync(join(dir, '.memory-settle-in-progress-1')); writeFileSync(join(dir, '.memory-settle-in-progress-1', 'half'), 'x')
    expect(await run(dir)).toEqual({ kind: 'done', dir: join(dir, BACKUP), cells: 2 })
    expect(readdirSync(dir).sort()).toEqual(['memory', BACKUP])
    // One cell was already merged when the power went away.
    const first = inventory(join(dir, BACKUP))
    cpSync(join(dir, BACKUP, 'cells'), cells, { recursive: true })
    const d = new DatabaseSync(a); d.exec('PRAGMA wal_checkpoint(TRUNCATE)'); d.close()
    expect(await run(dir)).toEqual({ kind: 'done', dir: join(dir, `${BACKUP}-2`), cells: 1 })
    expect(inventory(join(dir, BACKUP))).toEqual(first)
    expect([bodies(a), bodies(b)]).toEqual([5, 5])
  })
})

function flip(file: string, at: number): void {
  const b = readFileSync(file); b[at] ^= 0xff; writeFileSync(file, b)
}

/** A binding with the archive rule of the real preflight: only .sqlite files in cells/. */
async function engineWith(preflight: boolean) {
  const mod = join(ROOT, `mod${n}`); mkdirSync(mod, { recursive: true })
  writeFileSync(join(mod, 'package.json'), JSON.stringify({ type: 'commonjs' }))
  writeFileSync(join(mod, 'index.js'), `const fs=require('node:fs'),p=require('node:path')
    module.exports={version:()=>'test',buildInfo:()=>({schema:24}),
    ${preflight ? `preflight:async({root})=>{if(fs.existsSync(p.join(root,'cells'))&&fs.readdirSync(p.join(root,'cells')).some(f=>!f.endsWith('.sqlite')))throw Object.assign(new Error('blocked'),{code:'ARCHIVE_BLOCKED'});return{code:'READY'}},` : ''}
    Engine:{open:async()=>({reader(){},grants:{list(){},of(){}},modelStatus:async()=>({present:false}),close:async()=>{}})}}`)
  vi.resetModules(); vi.stubEnv('SANDBOT_ENGRAMMA_DIR', mod)
  return import('../engine')
}

describe('opening the engine on an interrupted archive', () => {
  it('opens, and reports where the original is', async () => {
    const f = crashedCell(cells, 'utente')
    const e = await engineWith(true)
    const st = await e.openMemoryEngine({ dataDir: dir, now: NOW })
    expect(st).toMatchObject({ available: true, settled: { dir: join(dir, BACKUP), cells: 1 } })
    await e.closeMemoryEngine()
    expect(bodies(f)).toBe(5)
  })

  it('logs where the original is even when the engine then does not open', async () => {
    crashedCell(cells, 'utente'); const e = await engineWith(true)
    const mod = (await e.engrammaModule())!
    Object.assign(mod.Engine, { open: async () => { throw new Error('no') } })
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      expect((await e.openMemoryEngine({ dataDir: dir, now: NOW })).available).toBe(false)
      expect(log.mock.calls.flat().join()).toContain(join(dir, BACKUP))
    } finally { log.mockRestore() }
  })

  it('stays closed with the space reason when the disk is full', async () => {
    crashedCell(cells, 'utente'); const e = await engineWith(true)
    const disk = await import('../../sandbox/disk-space'); disk.setDiskSpaceProbeForTests(() => 1000)
    const st = await e.openMemoryEngine({ dataDir: dir, now: NOW })
    disk.setDiskSpaceProbeForTests(null)
    expect(st).toMatchObject({ available: false, reason: 'space' })
    expect(st.neededBytes).toBeGreaterThan(0)
  })

  it('stays closed when the archive is damaged, with the original in place', async () => {
    const f = crashedCell(cells, 'utente'); rmSync(`${f}-shm`); flip(`${f}-wal`, 17); const before = inventory(dir)
    const e = await engineWith(true)
    expect(await e.openMemoryEngine({ dataDir: dir, now: NOW })).toMatchObject({ available: false, reason: 'open' })
    expect(inventory(dir)).toEqual(before)
  })

  it('does not settle for an engine that recovers the cells itself', async () => {
    crashedCell(cells, 'utente'); const e = await engineWith(false)
    writeFileSync(join(dir, 'memory-engine-version'), 'test\n')
    expect((await e.openMemoryEngine({ dataDir: dir, now: NOW })).settled).toBeUndefined()
    await e.closeMemoryEngine()
    expect(existsSync(join(dir, BACKUP))).toBe(false)
  })
})
