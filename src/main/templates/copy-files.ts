// The files on the bots' computer, out to a copy and back. On the way in they wait in the data
// folder until that computer is on, and then land in one move: never over a file already there.
import { createHash, randomUUID } from 'node:crypto'
import { constants, existsSync } from 'node:fs'
import { chmod, copyFile, lstat, mkdir, open, readFile, readdir, realpath, rename, rm, rmdir, stat, statfs } from 'node:fs/promises'
import { dirname, join, sep } from 'node:path'
import { dataDir, getAgent, getSetting, setSetting } from '../store/db'
import { COPY_FILES_DIR, COPY_INTO_BOX_MAX_BYTES, boxRoot, runDockerArgv, runDockerRaw, sandboxMode, takeOutOfBox } from '../sandbox'
import { boxRuntime } from '../sandbox/box-runtime'
import { requireBoxEngine } from '../sandbox/engine'
import { BOX_CONTAINER, BOX_MOUNT } from '../sandbox/docker-argv'
import { SECRET_TEXT } from '../../shared/portable-role'
import { serial } from './personal'
import { noteExternalFiles } from '../agent/external-files'
import { tarEnd, tarEntries, tarFile } from './tar'

/** `of`: the key of the assistant, or 'shared' for the common folder. */
export type CopiedFile = { of: string; path: string; file: string; sha256: string; bytes: number; run?: true }

export const SHARED = 'shared'
const FILES_MAX = 50_000
const SLICE = 32 * 1024 * 1024
// Tools rebuild these, and hidden files are where programs keep their sign-ins.
const REBUILT = new Set(['node_modules', '__pycache__'])
const KEY_NAME = /\.(?:pem|p12|pfx|jks|keystore|kdbx|ppk)$|^id_(?:rsa|dsa|ecdsa|ed25519)|^(?:credentials|secrets?|passwords?|cookies|tokens?)\.(?:json|txt|ya?ml|csv|ini|toml|db|sqlite)$/i

// Stricter than what an opening refuses, so that copies already made still open.
const MORE_KEYS = /-----BEGIN PGP PRIVATE KEY BLOCK-----|\b(?:AKIA|ASIA)[0-9A-Z]{16}\b|(?:passw(?:or)?d|pwd|api[_-]?key|access[_-]?key|token|secret)["']?\s*[:=]\s*["']?[^\s"']/i
export const looksSecret = (text: string): boolean => SECRET_TEXT.test(text) || MORE_KEYS.test(text)

/** A path below the folder it belongs to, with nothing hidden, nothing above and nothing a disk refuses. PURE. */
export function plainPath(path: unknown): path is string {
  if (typeof path !== 'string' || path.length > 1000) return false
  const parts = path.split('/')
  return parts.length <= 40 && parts.every(p => p !== '' && !p.startsWith('.') && !REBUILT.has(p) && Buffer.byteLength(p) <= 255 && !/[\\\p{Cc}]/u.test(p))
}

async function fingerprint(path: string): Promise<{ sha256: string; bytes: number; secret: boolean }> {
  const hash = createHash('sha256')
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  let bytes = 0, secret = false, tail = ''
  try { for await (const part of file.createReadStream({ autoClose: false })) { 
    hash.update(part as Buffer); bytes += (part as Buffer).length
    // A key may sit across two reads: each one is looked at with the end of the one before.
    const seen = tail + (part as Buffer).toString('latin1')
    secret ||= looksSecret(seen)
    tail = seen.slice(-512)
  } }
  finally { await file.close() }
  return { sha256: hash.digest('hex'), bytes, secret }
}

// ---- out ----

type Found = { root: string; path: string; run: boolean; size: number; write(to: string): Promise<void> }

async function* onThisMac(root: string, roots: string[]): AsyncGenerator<Found> {
  async function* walk(top: string, below: string): AsyncGenerator<Found> {
    const inside = await readdir(join(root, top, below), { withFileTypes: true }).catch((e: NodeJS.ErrnoException) => {
      if (!['ENOENT', 'EACCES', 'EPERM'].includes(e.code ?? '')) throw e
      return null
    })
    // Infinity: too large for the copy, so the folder ends in the list of what stayed out.
    if (!inside) { yield { root: top, path: below, run: false, size: Infinity, write: async () => undefined }; return }
    for (const e of inside.sort((a, b) => a.name < b.name ? -1 : 1)) {
      if (e.name.startsWith('.') || REBUILT.has(e.name)) continue
      const path = below ? `${below}/${e.name}` : e.name
      if (e.isSymbolicLink()) yield { root: top, path, run: false, size: Infinity, write: async () => undefined }
      else if (e.isDirectory()) yield* walk(top, path)
      else if (e.isFile()) {
        const from = join(root, top, path), s = await lstat(from).catch(() => null)
        yield { root: top, path, run: !!s && (s.mode & 0o100) !== 0, size: s?.size ?? Infinity, write: to => copyFile(from, to, constants.COPYFILE_EXCL) }
      }
    }
  }
  for (const top of roots) if (await lstat(join(root, top)).then(s => s.isDirectory(), () => false)) yield* walk(top, '')
}

// Constant scripts: names enter as arguments, never as text of the shell.
const PACK = `cd ${BOX_MOUNT} || exit 3
out=$1; limit=$2; shift 2
rm -f workspace/.homun-copy-*.tar
for d do shift; [ -d "$d" ] && [ ! -L "$d" ] && set -- "$@" "$d"; done
[ $# -gt 0 ] || { tar --format=gnu -cf "$out" -T /dev/null; exit; }
find "$@" \\( -name '.*' -o -name node_modules -o -name __pycache__ \\) -prune -o \\( -type l -o -type d ! -readable -o -type f \\( -size +"$limit"c -o ! -readable \\) \\) -printf '%p\\n'
find "$@" \\( -name '.*' -o -name node_modules -o -name __pycache__ \\) -prune -o -type f ! -size +"$limit"c -print0 |
  LC_ALL=C tar --format=gnu --quoting-style=literal --ignore-failed-read --hard-dereference --no-recursion --null -T - -cf "$out"
s=$?; [ $s -le 1 ]`
const LAND = `mkdir -p "$1" && tar --no-same-owner -xf - -C "$1"`
// A link in place of the folder, or of the one that holds it, would lead the files somewhere else.
const FREE = `[ ! -L "\${1%/*}" ] || exit 3
if [ -L "$1" ] || { [ -e "$1" ] && [ ! -d "$1" ]; }; then echo 1; exit; fi
mkdir -p "$1" && find "$1" -mindepth 1 -maxdepth 1 ! -name '.*' -print -quit | wc -l`
// One name at a time. A name taken in the meantime keeps its place, and ours goes in a folder beside it.
const SETTLE = `[ -d "$1" ] || exit 0
[ ! -L "$2" ] && [ ! -L "\${2%/*}" ] || exit 4
for f in "$1"/*; do
  [ -e "$f" ] || continue
  b=\${f##*/}; to=$2; n=1
  while [ -L "$to" ] || [ -e "$to/$b" ] || [ -L "$to/$b" ]; do to="$2/$3"; [ $n -eq 1 ] || to="$to $n"; n=$((n+1)); done
  mkdir -p "$to" && mv "$f" "$to/$b" || exit 3
done
rmdir "$1"`
/** What tar says of a file that changed under it: the copy would hold zeros, or nothing, in its place. */
const NOT_WHOLE = /^(?:\S*\/)?tar: (.+?): (?:Warning: )?(?:File shrank by|File removed before|Cannot (?:open|stat|read)|Read error)/
const script = (text: string, ...args: string[]) => ['exec', '-i', '-w', BOX_MOUNT, BOX_CONTAINER, 'sh', '-c', text, 'sh', ...args]

/** The files of the shared computer. Null when that computer cannot be read now. */
async function inTheBox(roots: string[], tmp: string, tooBig: (path: string) => void): Promise<AsyncGenerator<Found> | null> {
  // Never build or download a computer only to look inside it.
  if (!['running', 'stopped'].includes(boxRuntime().state)) return null
  const inside = `${BOX_MOUNT}/workspace/.homun-copy-${randomUUID()}.tar`
  const broken = new Set<string>()
  try {
    const packed = await runDockerArgv(script(PACK, inside, String(COPY_INTO_BOX_MAX_BYTES), ...roots), { timeoutMs: 15 * 60_000, wholeStdout: 64_000_000 })
    if (packed.exitCode !== 0) return null
    await takeOutOfBox(inside, tmp, 15 * 60_000)
    for (const line of packed.stderr.split('\n')) { const path = NOT_WHOLE.exec(line)?.[1]; if (path) broken.add(path) }
    new Set([...packed.stdout.split('\n').filter(Boolean), ...broken]).forEach(tooBig)
  } catch { return null }
  finally { await runDockerRaw(script('rm -f "$1"', inside), { timeoutMs: 30_000 }).catch(() => undefined) }
  return (async function* () {
    const file = await open(tmp, constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      for await (const e of tarEntries(file)) {
        const top = roots.find(r => e.path.startsWith(r + '/'))
        if (top && !broken.has(e.path)) yield { root: top, path: e.path.slice(top.length + 1), run: e.run, size: e.size, write: async to => {
          const target = await open(to, 'wx', 0o600)
          try { await e.read(async part => { await target.writeFile(part) }) } finally { await target.close() }
        } }
      }
    } finally { await file.close() }
  })()
}

/**
 * Copies the files of these bots and of the common folder under `folder`, and lists them.
 * `names`: the readable folder of each owner. `null` when the bots' computer cannot be read now.
 */
export async function exportFiles(folder: string, agents: Map<string, string>, names: Map<string, string>, left: (what: string) => void): Promise<CopiedFile[] | null> {
  const owners = new Map<string, string>([...[...agents].map(([id, key]) => [`home/${id}`, key] as const), ['workspace', SHARED] as const])
  const label = (root: string, path: string) => `${names.get(owners.get(root)!)}/${path}`.replace(/\p{Cc}/gu, ' ')
  const tmp = join(folder, '.computer.tar')
  const found = sandboxMode() === 'host' ? onThisMac(boxRoot(), [...owners.keys()]) : await inTheBox([...owners.keys()], tmp, path => {
    const root = [...owners.keys()].find(r => path.startsWith(r + '/'))
    if (root) left(label(root, path.slice(root.length + 1)))
  })
  const files: CopiedFile[] = []
  try {
    if (!found) return null
    for await (const f of found) {
      const skip = !plainPath(f.path) || f.size > COPY_INTO_BOX_MAX_BYTES || KEY_NAME.test(f.path.split('/').at(-1)!) || files.length >= FILES_MAX
      if (skip) { left(label(f.root, f.path)); continue }
      const of = owners.get(f.root)!, file = `${names.get(of)}/${f.path}`, to = join(folder, file)
      try { await mkdir(dirname(to), { recursive: true, mode: 0o700 }); await f.write(to) } catch (e) {
        // A bot may be at work: a file gone or unreadable is left out. A full disk is not.
        if (!['ENOENT', 'EACCES', 'EPERM', 'EEXIST', 'EINVAL', 'EILSEQ', 'ENOTDIR', 'ENAMETOOLONG', 'EISDIR'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e
        left(label(f.root, f.path)); continue
      }
      const { secret, ...kept } = await fingerprint(to)
      if (secret || kept.bytes > COPY_INTO_BOX_MAX_BYTES) {
        await rm(to); left(label(f.root, f.path)); continue
      }
      await chmod(to, f.run ? 0o700 : 0o600).catch(() => undefined)
      files.push({ of, path: f.path, file, ...kept, ...(f.run ? { run: true } : {}) })
    }
  } finally { await rm(tmp, { force: true }) }
  return files
}

// ---- in ----

/** A regular file that really lives in the copy, with the bytes it had when it was made. Written to `to` as it is read. */
export async function verifiedFile(root: string, f: CopiedFile, to?: string): Promise<void> {
  const wanted = join(root, f.file)
  if (!(await realpath(dirname(wanted)) + sep).startsWith(root + sep)) throw Error('Outside the copy')
  const from = await open(wanted, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const s = await from.stat()
    if (!s.isFile() || s.size !== f.bytes) throw Error('Changed file')
    if (to) await mkdir(dirname(to), { recursive: true, mode: 0o700 })
    const out = to ? await open(to, 'wx', f.run ? 0o755 : 0o644) : null
    try {
      const hash = createHash('sha256')
      for await (const part of from.createReadStream({ autoClose: false })) { hash.update(part as Buffer); await out?.writeFile(part as Buffer) }
      if (hash.digest('hex') !== f.sha256) throw Error('Changed file')
    } finally { await out?.close() }
  } finally { await from.close() }
}

/** `into`: where each folder lands, decided once so that a second attempt continues the first. `sent`: already in the box, only to be moved in place. */
type Waiting = { id: string; day: string; into?: Record<string, string>; sent?: string[] }
const WAITING = 'copy.files'
const waitingRoot = () => join(dataDir(), COPY_FILES_DIR)
const waiting = () => getSetting<Waiting[]>(WAITING, [])

/** Files of an opening that never finished: nothing refers to them. */
export async function dropAbandoned(): Promise<void> {
  const known = new Set(waiting().map(w => w.id))
  for (const name of await readdir(waitingRoot()).catch(() => [])) if (!known.has(name)) await rm(join(waitingRoot(), name), { recursive: true, force: true })
}

export async function roomFor(bytes: number): Promise<void> {
  const s = await statfs(dataDir())
  if (s.bavail * s.bsize < bytes * 2 + 256 * 1024 * 1024) throw Error('Not enough space')
}

/** Checks and keeps the files of a copy, ready to land. `commit` belongs in the transaction that creates the bots. */
export async function keepFiles(root: string, files: CopiedFile[], ids: Map<string, string>, day: string) {
  const id = randomUUID(), base = join(waitingRoot(), id)
  const drop = () => rm(base, { recursive: true, force: true })
  try {
    for (const f of files) await verifiedFile(root, f, join(base, f.of === SHARED ? 'workspace' : join('home', ids.get(f.of)!), f.path))
  } catch (e) { await drop(); throw e }
  return { drop, commit: () => { if (files.length) setSetting(WAITING, [...waiting(), { id, day }]) } }
}

async function* staged(dir: string, below = ''): AsyncGenerator<{ path: string; run: boolean; size: number }> {
  for (const e of await readdir(join(dir, below), { withFileTypes: true })) {
    const path = below ? `${below}/${e.name}` : e.name
    if (e.isDirectory()) yield* staged(dir, path)
    else if (e.isFile()) { const s = await stat(join(dir, path)); yield { path, run: (s.mode & 0o100) !== 0, size: s.size } }
  }
}

const inBox = async (text: string, args: string[], input?: Buffer) => runDockerRaw(script(text, ...args), { timeoutMs: 15 * 60_000, ...(input ? { input } : {}) })

async function must(r: ReturnType<typeof inBox>) {
  const done = await r
  if (done.exitCode !== 0) throw Error(done.stderr.slice(0, 200) || 'Files not landed')
  return done
}

const isLink = (path: string) => lstat(path).then(s => s.isSymbolicLink(), () => false)

async function isFree(top: string): Promise<boolean> {
  if (sandboxMode() === 'box') return (await must(inBox(FREE, [`${BOX_MOUNT}/${top}`]))).stdout.trim() === '0'
  const dir = join(boxRoot(), top)
  if (await isLink(dirname(dir))) throw Error('Linked folder')
  if (await lstat(dir).then(s => !s.isDirectory(), () => false)) return false
  return (await readdir(dir).catch(() => [])).every(n => n.startsWith('.'))
}

const change = (id: string, to: (w: Waiting) => Waiting) => setSetting(WAITING, waiting().map(w => w.id === id ? to(w) : w))

async function land(from: string, top: string, id: string): Promise<void> {
  const into = await targetOf(id, top), { day, sent } = waiting().find(w => w.id === id)!
  const aside = `Homun ${day}`
  if (sandboxMode() === 'host') {
    const target = join(boxRoot(), into), taken = (path: string) => lstat(path).then(() => true, () => false)
    if (await isLink(target) || await isLink(dirname(target))) throw Error('Linked folder')
    await mkdir(target, { recursive: true })
    for (const name of await readdir(from)) {
      let to = target
      for (let n = 1; await isLink(to) || await taken(join(to, name)); n++) to = join(target, n > 1 ? `${aside} ${n}` : aside)
      await mkdir(to, { recursive: true })
      await rename(join(from, name), join(to, name))
    }
    return
  }
  const tmp = `${BOX_MOUNT}/workspace/.homun-in-${id}-${top.replace('/', '-')}`, ready = tmp + '-ready'
  if (!sent?.includes(top)) {
    if ((await must(inBox('[ ! -d "$1" ] || echo yes', [ready]))).stdout.trim() !== 'yes') {
      await must(inBox('rm -rf "$1" && mkdir -p "$1"', [tmp]))
      let slice: Buffer[] = [], size = 0
      const send = async () => { if (size) await must(inBox(LAND, [tmp], Buffer.concat([...slice, tarEnd]))); slice = []; size = 0 }
      for await (const f of staged(from)) {
        slice.push(...tarFile(f.path, await readFile(join(from, f.path)), f.run))
        size += f.size + 1024
        if (size >= SLICE) await send()
      }
      await send()
      await must(inBox('mv "$1" "$2"', [tmp, ready]))
    }
    // From here the files are whole in the box: a second attempt only moves what is left.
    change(id, w => ({ ...w, sent: [...w.sent ?? [], top] }))
  }
  await must(inBox(SETTLE, [ready, `${BOX_MOUNT}/${into}`, aside]))
}

async function targetOf(id: string, top: string): Promise<string> {
  const w = waiting().find(x => x.id === id)!
  if (w.into?.[top]) return w.into[top]
  // A folder already in use keeps its files, and those of the copy get one of their own beside them.
  let into = top
  for (let n = 1; !await isFree(into); n++) {
    if (n > 99) throw Error('No free folder')
    into = `${top}/Homun ${w.day}${n > 1 ? ` ${n}` : ''}`
  }
  change(id, x => ({ ...x, into: { ...x.into, [top]: into } }))
  return into
}

async function landAll(): Promise<void> {
  for (const { id } of waiting()) {
    const base = join(waitingRoot(), id)
    const homes = (await readdir(join(base, 'home')).catch(() => [])).map(agent => ({ top: `home/${agent}`, gone: !getAgent(agent) }))
    for (const { top, gone } of [...homes, { top: 'workspace', gone: false }]) {
      const from = join(base, top)
      if (!existsSync(from)) continue
      if (!gone) {
        noteExternalFiles(await readdir(from))
        await land(from, top, id)
      }
      await rm(from, { recursive: true, force: true })
    }
    setSetting(WAITING, waiting().filter(x => x.id !== id))
    await rm(base, { recursive: true, force: true })
  }
  await rmdir(waitingRoot()).catch(() => undefined)
}

let landing: Promise<boolean> | null = null
let retryAt = 0, failures = 0

/** Brings the waiting files to the bots' computer. False when some still wait: the next start of that computer tries again. */
export function landFiles(now = Date.now()): Promise<boolean> {
  if (landing) return landing
  if (!waiting().length) return Promise.resolve(true)
  if (now < retryAt) return Promise.resolve(false)
  landing = landAll().then(() => { failures = 0; return true }, e => {
    retryAt = Date.now() + 60_000 * Math.min(2 ** failures++, 60)
    console.warn(`[copy] files still waiting for the bots' computer: ${e instanceof Error ? e.message : String(e)}`)
    return false
  }).finally(() => { landing = null })
  return landing
}

/** At start: what a stop left behind is finished or thrown away, never while a copy is opening. */
export const resumeFiles = () => serial(dropAbandoned).then(landNow)

/** Right after an opening: at once on this Mac, or if the computer of the bots is already on. */
export async function landNow(): Promise<boolean> {
  retryAt = 0
  return sandboxMode() === 'host' || boxRuntime().state === 'running' ? landFiles() : !waiting().length
}
