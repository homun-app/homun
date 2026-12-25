import { lstatSync } from 'node:fs'
import { lstat, opendir } from 'node:fs/promises'
import { extname, isAbsolute, join } from 'node:path'
import { folderBoundary } from '../main/agent/folder-boundary'
import { boundaryContext } from '../main/agent/linked-folders'
import type { FolderWatchTrigger } from '../shared/types'

const MAX_FILES = 1000
const MAX_ENTRIES = 10_000
const MAX_DEPTH = 16
const MAX_PATH_BYTES = 1024
const PRIVATE_NAME = /(?:^|[-_.])(?:credentials?|secrets?|passwords?|tokens?|id_rsa|id_ed25519|id_ecdsa|id_dsa|private[-_]?key|api[-_]?key)(?:$|[-_.])|\.(?:env|pem|key|p12|pfx|jks|kdbx|keystore)$/i

export function watchableFile(path: string): boolean {
  try { checkRelative(path) } catch { return false }
  return path.split('/').every(part => !!part.trim() && !part.startsWith('.') && !PRIVATE_NAME.test(part))
}

function checkRelative(path: string): void {
  const parts = path.split('/')
  if (parts.length > MAX_DEPTH || Buffer.byteLength(path) > MAX_PATH_BYTES ||
      parts.some(part => !part || part === '.' || part === '..' || /[\\:\x00-\x1f\x7f]/.test(part))) {
    throw new Error('Invalid or excessively deep folder watch path')
  }
}

// The grant is checked by the caller. A path that now resolves elsewhere
// must never carry the old grant to its replacement.
export function folderIdentity(root: string): string {
  const ctx = boundaryContext()
  const boundary = folderBoundary(root, ctx)
  if (!isAbsolute(root) || !boundary.ok || boundary.path !== root || ctx.realpath(root) !== root) {
    throw new Error('Folder watch root is no longer available')
  }
  const stat = lstatSync(root, { bigint: true })
  if (!stat.isDirectory()) throw new Error('Expected a folder watch directory')
  return `${stat.dev}:${stat.ino}`
}

export async function folderSnapshot(t: FolderWatchTrigger, signal: AbortSignal): Promise<{
  identity: string
  files: Array<[string, string]>
}> {
  signal.throwIfAborted()
  const { root, file, extension } = t
  if (file !== undefined && extension !== undefined) throw new Error('Conflicting folder watch filters')
  if (file !== undefined) checkRelative(file)
  if (extension !== undefined && !/^[A-Za-z0-9]{1,16}$/.test(extension)) {
    throw new Error('Invalid folder watch extension')
  }

  const identity = folderIdentity(root)
  const ctx = boundaryContext()
  const selected = file?.split('/')
  const entries: Array<[string, string]> = []
  let visited = 0

  function permitted(path: string): boolean {
    const boundary = folderBoundary(path, ctx)
    if (!boundary.ok) return false
    if (boundary.path !== path || ctx.realpath(path) !== path) throw new Error('Folder watch path changed')
    return true
  }

  async function visit(parent: string, name: string, depth: number): Promise<void> {
    signal.throwIfAborted()
    if (++visited > MAX_ENTRIES) throw new Error('Folder watch entry limit exceeded')
    if (name.startsWith('.') || PRIVATE_NAME.test(name)) return
    const relative = parent ? parent + '/' + name : name
    checkRelative(relative)
    const path = join(root, relative)
    let stat
    try {
      stat = await lstat(path, { bigint: true })
    } catch (error) {
      // Only a named target may be absent. An incomplete directory scan
      // must not look like a batch of deleted files.
      if (selected && (error as NodeJS.ErrnoException).code === 'ENOENT') return
      throw error
    }
    signal.throwIfAborted()
    if (stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile()) || !permitted(path)) return
    if (stat.isDirectory()) {
      if (!selected || depth + 1 < selected.length) await walk(relative, depth + 1)
      return
    }
    if (stat.nlink !== 1n || (selected && depth + 1 !== selected.length)) return
    if (extension !== undefined && extname(name).slice(1).toLowerCase() !== extension.toLowerCase()) return
    if (entries.length >= MAX_FILES) throw new Error('Folder watch file limit exceeded')
    entries.push([relative, `${stat.size}:${stat.mtimeNs}`])
  }

  async function walk(relative: string, depth: number): Promise<void> {
    signal.throwIfAborted()
    const path = join(root, relative)
    if (!permitted(path)) throw new Error('Folder watch directory changed')
    const before = await lstat(path, { bigint: true })
    signal.throwIfAborted()
    if (!before.isDirectory()) throw new Error('Folder watch directory changed')
    if (selected) {
      await visit(relative, selected[depth]!, depth)
    } else {
      const dir = await opendir(path)
      for await (const entry of dir) {
        await visit(relative, entry.name, depth)
      }
    }
    signal.throwIfAborted()
    const after = await lstat(path, { bigint: true })
    if (!permitted(path) || !after.isDirectory() || before.dev !== after.dev || before.ino !== after.ino ||
        (!selected && before.mtimeNs !== after.mtimeNs)) {
      throw new Error('Folder watch directory changed during scan')
    }
  }

  await walk('', 0)
  signal.throwIfAborted()
  if (folderIdentity(root) !== identity) throw new Error('Folder watch root changed during scan')
  entries.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
  return { identity, files: entries }
}
