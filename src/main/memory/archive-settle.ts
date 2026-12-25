// Settle a stopped archive before an engine with a preflight looks at it.
//
// Homun up to 0.3.1003-beta.2 opens a cell only when it is needed. After a
// crash the notes written last stay in that cell's -wal file, and a bot that
// is never used again keeps it for good. The older engines read it. The
// engine with a permissions registry refuses the whole archive instead, so
// one forgotten bot would lock the memory of every bot.
//
// The order matters:
//   1. copy memory/ to a hidden folder and compare every file
//   2. rehearse on a second copy: SQLite merges the WAL, then integrity check
//   3. give the first copy its name. It is the untouched original and stays
//   4. let SQLite merge the live cells and compare them with the rehearsal
// memory/ is never moved or replaced. SQLite's own checkpoint survives a
// crash at any point, while swapping folders could leave no memory at all.
//
// A crash while a cell is being created leaves a database with no tables. It
// holds nothing, but the engine would refuse the archive for it too: it is
// taken out of memory/ and stays in the copy.
//
// Archives with any trace of a permissions registry are left to the engine.
import { closeSync, copyFileSync, cpSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readSync, renameSync, rmSync, statSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { freeDiskBytesOf } from '../sandbox/disk-space'
import { backupDirName, backupsOf, CELLS_DIR, dayOf, dirBytes, enoughSpaceForBackup, filesUnder, readCellSchema, sameFile } from './cell-backup'
import { BACKUP_WARNING } from './recovery-guard'

const PARTIAL_PREFIX = '.memory-settle-in-progress-'

export type SettleOutcome =
  /** nothing pending, or an archive only the engine may judge */
  | { kind: 'none' }
  /** `incomplete`: part of the pending writes was unreadable. The backup still has it. */
  | { kind: 'done'; dir: string; cells: number; incomplete?: true }
  | { kind: 'no-space'; neededBytes: number; missingBytes: number; freeBytes: number | null }
  | { kind: 'failed'; error: string }

const sidecars = (file: string): string[] => [`${file}-wal`, `${file}-shm`]

/** The cells with pending files, or null when the archive is not a plain set of cells without a registry. */
function pendingCells(memoryDir: string): { all: string[]; pending: string[] } | null {
  const cells = join(memoryDir, CELLS_DIR)
  if (!lstatSync(cells, { throwIfNoEntry: false })?.isDirectory()) return null
  if (readdirSync(memoryDir).some((n) => /^(grants\.db|devices\.db|device\.key|\.migration-pending)/i.test(n) || n === BACKUP_WARNING)) return null
  // Finder leaves this in any folder someone looks at. The engine would refuse the archive for it.
  rmSync(join(cells, '.DS_Store'), { force: true })
  const entries = readdirSync(cells, { withFileTypes: true })
  const names = new Set(entries.map((d) => d.name))
  const expected = (d: (typeof entries)[number]): boolean => {
    const cell = /^(.+\.sqlite)(?:-wal|-shm)?$/.exec(d.name)?.[1]
    return d.isFile() && cell !== undefined && names.has(cell)
  }
  if (!entries.every(expected)) return null
  const all = [...names].filter((n) => n.endsWith('.sqlite')).sort().map((n) => join(cells, n))
  return { all, pending: all.filter((f) => sidecars(f).some((s) => names.has(basename(s)))) }
}

/** The two running sums SQLite keeps over the WAL header (https://sqlite.org/fileformat2.html#checksum_algorithm). */
function headerIsValid(h: Buffer): boolean {
  const magic = h.readUInt32BE(0)
  if (magic !== 0x377f0682 && magic !== 0x377f0683) return false
  let a = 0
  let b = 0
  for (let i = 0; i < 24; i += 8) {
    const word = (at: number): number => (magic & 1 ? h.readUInt32BE(at) : h.readUInt32LE(at))
    a = (a + word(i) + b) >>> 0
    b = (b + word(i + 4) + a) >>> 0
  }
  return a === h.readUInt32BE(24) && b === h.readUInt32BE(28)
}

/**
 * SQLite stops reading a WAL at the first frame that does not add up. The
 * engine writes with synchronous=NORMAL, so a power cut can leave later
 * commits behind such a frame. What comes before is consistent and nothing
 * can read the rest: keep it, but say so instead of dropping it in silence.
 * `used` is how many frames SQLite read. A broken header hides the whole WAL,
 * which no interruption explains: that is damage, and nothing is changed.
 */
function losesCommits(wal: string, used: number): boolean {
  if (!existsSync(wal) || statSync(wal).size <= 32) return false
  const fd = openSync(wal, 'r')
  try {
    const header = Buffer.alloc(32)
    readSync(fd, header, 0, 32, 0)
    if (!headerIsValid(header)) throw new Error('the pending writes are damaged')
    const size = header.readUInt32BE(8) + 24
    const frames = Math.floor((statSync(wal).size - 32) / size)
    const frame = Buffer.alloc(24)
    for (let i = used; i < frames; i++) {
      readSync(fd, frame, 0, 24, 32 + i * size)
      if (frame.readUInt32BE(4) !== 0 && frame.subarray(8, 16).equals(header.subarray(16, 24))) return true
    }
    return false
  } finally {
    closeSync(fd)
  }
}

/** Let SQLite merge the WAL into the cell. Returns how many frames it read. */
function merge(file: string, check: boolean): number {
  const db = new DatabaseSync(file)
  let used: number
  try {
    // On a Mac a plain fsync does not empty the cache of the drive, and the WAL is deleted right after
    db.exec('PRAGMA fullfsync=1; PRAGMA checkpoint_fullfsync=1')
    const r = db.prepare('PRAGMA wal_checkpoint(PASSIVE)').get() as { busy: number; log: number; checkpointed: number }
    if (r.busy !== 0 || r.log < 0 || r.log !== r.checkpointed) throw new Error('the pending writes could not be merged')
    used = r.log
    if (check) {
      const rows = db.prepare('PRAGMA integrity_check').all() as { integrity_check: string }[]
      if (rows.length !== 1 || rows[0].integrity_check !== 'ok') throw new Error('the integrity check did not pass')
    }
  } finally {
    db.close()
  }
  // SQLite removes both files when the last connection closes: if they are still there, someone else has the cell open
  if (sidecars(file).some((f) => existsSync(f))) throw new Error('the cell is still in use')
  return used
}

/** No tables, and nothing committed in the WAL that could not be read. */
function neverBorn(file: string): boolean {
  const db = new DatabaseSync(file)
  try {
    if ((db.prepare('SELECT count(*) AS n FROM sqlite_master').get() as { n: number }).n !== 0) return false
  } finally {
    db.close()
  }
  return true
}

function flush(path: string): void {
  const fd = openSync(path, 'r')
  try { fsyncSync(fd) } finally { closeSync(fd) }
}

async function sameTree(a: string, b: string): Promise<boolean> {
  const files = filesUnder(a)
  if (JSON.stringify(files) !== JSON.stringify(filesUnder(b))) return false
  for (const f of files) if (!(await sameFile(join(a, f), join(b, f)))) return false
  return true
}

/** With every engine closed. Never throws: anything but `none` and `done` means do not open. */
export async function settleStoppedArchive(opts: { dataDir: string; engineSchema: number | null; now?: Date }): Promise<SettleOutcome> {
  const { dataDir, engineSchema } = opts
  const memoryDir = join(dataDir, 'memory')
  const partial = join(dataDir, `${PARTIAL_PREFIX}${process.pid}`)
  let current = ''
  let incomplete = false
  try {
    if (!existsSync(memoryDir)) return { kind: 'none' }
    for (const name of readdirSync(dataDir)) {
      if (name.startsWith(PARTIAL_PREFIX)) rmSync(join(dataDir, name), { recursive: true, force: true })
    }
    const found = pendingCells(memoryDir)
    if (!found) return { kind: 'none' }
    let schema = 0
    let unreadable: string | null = null
    const unborn: string[] = []
    for (const file of found.all) {
      current = relative(dataDir, file)
      const read = readCellSchema(file)
      if (!read.ok) unreadable ??= `${current}: ${read.error}`
      else if (read.schema === null) unborn.push(file)
      else if (engineSchema !== null && read.schema > engineSchema) return { kind: 'none' }
      else schema = Math.max(schema, read.schema)
    }
    current = ''
    const pending = found.pending.filter((f) => !unborn.includes(f))
    // an unreadable cell with nothing pending is for the checks that follow, which refuse it and say why
    if (!pending.length && !unborn.length) return { kind: 'none' }
    if (unreadable) throw new Error(unreadable)
    const freeBytes = freeDiskBytesOf(dataDir)
    const space = enoughSpaceForBackup(freeBytes, dirBytes(memoryDir))
    if (!space.ok) return { kind: 'no-space', neededBytes: space.neededBytes, missingBytes: space.missingBytes, freeBytes }

    const original = join(partial, 'original')
    const rehearsal = join(partial, 'rehearsal')
    mkdirSync(rehearsal, { recursive: true, mode: 0o700 })
    cpSync(memoryDir, original, { recursive: true })
    if (!(await sameTree(memoryDir, original))) throw new Error('the copy is not the same as the memory folder')
    for (const file of [...unborn, ...pending]) {
      current = relative(dataDir, file)
      const saved = join(original, CELLS_DIR, basename(file))
      const trial = join(rehearsal, basename(file))
      copyFileSync(saved, trial)
      // without the index: SQLite rebuilds it and checks every frame again
      if (existsSync(`${saved}-wal`)) copyFileSync(`${saved}-wal`, `${trial}-wal`)
      if (unborn.includes(file)) {
        if (!neverBorn(trial) || losesCommits(`${saved}-wal`, 0)) return { kind: 'none' }
        continue
      }
      if (losesCommits(`${saved}-wal`, merge(trial, true))) incomplete = true
    }
    current = ''

    let dir: string | null = null
    for (const old of backupsOf(dataDir, schema)) if (!dir && (await sameTree(original, old))) dir = old
    if (!dir) {
      dir = join(dataDir, backupDirName(schema, dayOf(opts.now ?? new Date()), (n) => existsSync(join(dataDir, n))))
      renameSync(original, dir)
    }
    // also for a copy found there: whoever made it may have been interrupted
    for (const f of [...filesUnder(dir), CELLS_DIR, '.', '..']) flush(join(dir, f))

    // the cell itself last: until it is gone the next start sees it again
    for (const file of unborn) for (const f of [...sidecars(file), file]) rmSync(f, { force: true })
    for (const file of pending) {
      current = relative(dataDir, file)
      merge(file, false)
      if (!(await sameFile(file, join(rehearsal, basename(file))))) throw new Error('the merged cell differs from the rehearsal')
    }
    return { kind: 'done', dir, cells: pending.length, ...(incomplete ? { incomplete } : {}) }
  } catch (e) {
    return { kind: 'failed', error: `${current ? `${current}: ` : ''}${e instanceof Error ? e.message : String(e)}` }
  } finally {
    rmSync(partial, { recursive: true, force: true })
  }
}

/** The daemon log line: where the original is and how many cells, never contents. */
export function settleLogLine(info: { dir: string; cells: number; incomplete?: true }): string {
  return `[sandbotd] memory: merged the writes an interruption left pending in ${info.cells} cells, original kept in ${info.dir}${info.incomplete ? ' — WARNING: some of them were unreadable and remain only in the original' : ''}`
}
