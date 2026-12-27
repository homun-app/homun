// Files between a site and the computer of the bot. The browser keeps what it
// downloads in its private space, where the bot cannot reach: the daemon moves
// each finished file to the bot's Downloads. The other way round, a file the
// person agreed to send is handed over as it was when they were asked.
import { randomUUID } from 'node:crypto'
import { posix } from 'node:path'
import { runDockerArgv, runDockerRaw, boxOwnerOf } from '../sandbox'
import { requireBoxEngine } from '../sandbox/engine'
import { BOX_CONTAINER, boxHomePath, browserStateDir } from '../sandbox/docker-argv'
import { noteExternalFiles } from './external-files'
import { isRunnable, safeFileName, type BrowserDownload } from './browser-files'
import { readBoxFile, resolveBoxPath, WHOLE_FILE_B64 } from './computer-files'

/** The engine keeps at most 50 MB of downloads, and a file crosses in memory. */
export const BROWSER_FILE_MAX_BYTES = 25 * 1024 * 1024

export type Taken = { ok: true; name: string; path: string; size: number } | { ok: false; name: string; error: string }

const run = async (argv: string[], input?: string, wholeStdout?: number) => {
  const r = await runDockerArgv(argv, { timeoutMs: 60_000, ...(wholeStdout ? { wholeStdout } : {}), ...(input === undefined ? {} : { input }) })
  return { ...r, ok: r.exitCode === 0 && !r.trimmed }
}

const numbered = (name: string, n: number): string => {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`
}

async function take(owner: string, file: BrowserDownload): Promise<Taken> {
  const name = safeFileName(file.name)
  const engine = requireBoxEngine().argv
  const state = browserStateDir(owner)
  const from = posix.resolve(state, file.path ?? '')
  // The path comes from the engine's text: only its own folder of downloads counts.
  if (!/^output(?:-[\w-]+)?\/./.test(posix.relative(state, from))) return { ok: false, name, error: 'its place is not the download folder' }
  const discard = () => run(engine.browserRmFile(BOX_CONTAINER, from))
  if (isRunnable(name) || isRunnable(file.name)) {
    await discard()
    return { ok: false, name, error: 'programs are not kept' }
  }
  const stat = await run(engine.browserStatSize(BOX_CONTAINER, from))
  const size = stat.ok && /^\d+$/.test(stat.stdout.trim()) ? Number(stat.stdout.trim()) : null
  if (size === null) return { ok: false, name, error: 'the file is no longer there' }
  if (size > BROWSER_FILE_MAX_BYTES) {
    await discard()
    return { ok: false, name, error: `too large (${size} bytes, limit ${BROWSER_FILE_MAX_BYTES})` }
  }
  const read = await run(engine.browserReadB64(BOX_CONTAINER, from), undefined, WHOLE_FILE_B64)
  if (!read.ok || Buffer.from(read.stdout, 'base64').length !== size) return { ok: false, name, error: 'it could not be read whole' }
  for (let n = 1; n <= 200; n++) {
    const path = `${boxHomePath(owner)}/Downloads/${n === 1 ? name : numbered(name, n)}`
    // 0 is there, 1 is not: anything else says nothing about the place.
    const there = (await run(engine.testPath(BOX_CONTAINER, '-e', path))).exitCode
    if (there === 0) continue
    if (there !== 1) break
    // Known as external before it is there: a stop in between must not leave it unmarked.
    noteExternalFiles([posix.basename(path)])
    const wrote = await run(engine.browserWriteB64(BOX_CONTAINER, path), read.stdout)
    // Taken a moment ago by somebody else: the next number
    if (!wrote.ok && (await run(engine.testPath(BOX_CONTAINER, '-e', path))).exitCode === 0) continue
    if (!wrote.ok) break
    await discard()
    return { ok: true, name: posix.basename(path), path, size }
  }
  return { ok: false, name, error: 'it could not be saved in Downloads' }
}

// One at a time for each computer: two files with the same name never meet on the same place.
const line = new Map<string, Promise<unknown>>()
export function takeDownload(owner: string, file: BrowserDownload): Promise<Taken> {
  const job = (line.get(owner) ?? Promise.resolve()).then(() => take(owner, file))
    .catch((): Taken => ({ ok: false, name: safeFileName(file.name), error: 'it could not be moved' }))
  line.set(owner, job)
  return job
}

/** A file as it was when the person was asked: these bytes are what leaves, whatever happens to the original. */
export interface Outgoing { name: string; path: string; size: number; bytes: Buffer; /** The control and its destination as the person saw them. */ mark?: string }

export async function prepareUpload(agentId: string, path: unknown): Promise<{ ok: true; file: Outgoing } | { ok: false; error: string }> {
  const place = await resolveBoxPath(agentId, path)
  if (!place.ok) return { ok: false, error: place.error.replace(/show_images paths/g, 'the path').replace(/can be shown/g, 'can be sent') }
  const bytes = await readBoxFile(place.rel, BROWSER_FILE_MAX_BYTES)
  if (bytes === 'too-large') return { ok: false, error: `File too large to send to a site (limit ${BROWSER_FILE_MAX_BYTES} bytes).` }
  if (!bytes) return { ok: false, error: `File not found in the computer: "${String(path).slice(0, 200)}".` }
  if (!bytes.length) return { ok: false, error: 'The file is empty: nothing to send.' }
  // The name of what was read: a name with a space at the end is another file.
  return { ok: true, file: { name: posix.basename(place.rel), path: String(path).trim(), size: bytes.length, bytes } }
}

const uploadsDir = (agentId: string): string => `${browserStateDir(boxOwnerOf(agentId))}/uploads-${agentId}`

/**
 * Hands the file to the browser. It stays there until the browser closes: a
 * page may read a chosen file only when its form is sent.
 */
export async function stageUpload(agentId: string, file: Outgoing): Promise<string> {
  const path = `${uploadsDir(agentId)}/${randomUUID()}/${file.name}`
  const put = await run(requireBoxEngine().argv.browserPutB64(BOX_CONTAINER, path), file.bytes.toString('base64'))
  if (!put.ok) throw new Error('the file could not be handed to the browser')
  return path
}

/** Never starts the computer just to clean it. */
export async function clearUploads(agentId: string): Promise<void> {
  await runDockerRaw(requireBoxEngine().argv.browserRmDir(BOX_CONTAINER, uploadsDir(agentId)), { timeoutMs: 15_000 }).catch(() => undefined)
}
