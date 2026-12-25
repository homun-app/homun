import { createHash } from 'node:crypto'
import {
  closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readSync, readdirSync,
  realpathSync, rmdirSync, unlinkSync, writeFileSync, type Stats
} from 'node:fs'
import { isAbsolute, join, parse, sep } from 'node:path'
import { isValidSkillName, parseSkillMd, SKILL_MD_MAX } from '../../shared/skill-md'
import type { SkillTransferPreview } from '../../shared/types'
import { SKILL_MAX_FILES, SKILL_MAX_FILE_BYTES, SKILL_MAX_TOTAL_BYTES } from './skills'

type Mode = 'copy' | 'link' | 'export'
const maxDepth = 16
const sensitive = /(?:^|[-_.])(?:credentials?|secrets?|passwords?|tokens?|id_rsa|id_ed25519|id_ecdsa|id_dsa|private[-_]?key|api[-_]?key)(?:$|[-_.])|\.(?:env|pem|key|p12|pfx|jks|kdbx|keystore)$/i

function checkPart(part: string, skillFolder = false): void {
  if (!part || part.startsWith('.') || /[\x00-\x1f\x7f\\/:*?"<>|]|[ .]$/.test(part) || (!skillFolder && sensitive.test(part))) {
    throw new Error('Unsupported or private skill file name')
  }
}

// Check each component before descending. Allow only the standard macOS
// aliases at the filesystem root, never links inside the skill or library.
function directory(path: string, create = false): void {
  if (!isAbsolute(path)) throw new Error('Expected an absolute skill path')
  const root = parse(path).root
  const parts = path.slice(root.length).split(sep).filter(Boolean)
  if (parts.some(p => p === '.' || p === '..')) throw new Error('Invalid skill path')
  let current = root
  for (const part of parts) {
    current = join(current, part)
    let stat = lstatSync(current, { throwIfNoEntry: false })
    if (!stat && create) {
      mkdirSync(current, { mode: 0o700 })
      stat = lstatSync(current)
    }
    if (stat?.isDirectory()) continue
    if (process.platform === 'darwin' && ['/var', '/tmp', '/etc'].includes(current) &&
        realpathSync(current) === '/private' + current) continue
    throw new Error('Missing or linked skill directory')
  }
}

function sameFile(a: Stats, b: Stats): boolean {
  return a.dev === b.dev && a.ino === b.ino
}

function readText(path: string, before: Stats, limit: number): string {
  if (!before.isFile() || before.nlink !== 1 || before.size > limit) throw new Error('Unsupported skill file or size')
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || !sameFile(before, stat) || stat.size !== before.size) throw new Error('Skill file changed')
    const bytes = Buffer.alloc(stat.size + 1)
    let count = 0
    while (count < bytes.length) {
      const n = readSync(fd, bytes, count, bytes.length - count, null)
      if (!n) break
      count += n
    }
    if (count !== stat.size) throw new Error('Skill file changed')
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, count))
    if (/[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(text)) throw new Error('Expected a UTF-8 text file')
    return text
  } finally {
    closeSync(fd)
  }
}

export function previewSkillTransfer(name: string, source: string, destination: string, mode: Mode): SkillTransferPreview {
  if (!isValidSkillName(name) || !isAbsolute(destination) || !['copy', 'link', 'export'].includes(mode)) {
    throw new Error('Invalid skill transfer')
  }
  checkPart(parse(destination).base, true)
  directory(source)
  const files: SkillTransferPreview['files'] = []
  let count = 0
  let total = 0
  let directories = 0
  function walk(dir: string, parts: string[]): void {
    if (parts.length > maxDepth || ++directories > SKILL_MAX_FILES * maxDepth + 1) throw new Error('Too many skill directories')
    const seen = new Set<string>()
    for (const part of readdirSync(dir).sort()) {
      const path = join(dir, part)
      const stat = lstatSync(path)
      if (!parts.length && part === '.versions' && stat.isDirectory()) continue
      if (part === '.DS_Store' && stat.isFile()) continue
      checkPart(part)
      const key = part.normalize('NFC').toLowerCase()
      if (seen.has(key)) throw new Error('Ambiguous skill file names')
      seen.add(key)
      const next = [...parts, part]
      if (stat.isDirectory()) {
        walk(path, next)
        continue
      }
      const relative = next.join('/')
      const main = relative === 'SKILL.md'
      if (!main && (++count > SKILL_MAX_FILES || (total += stat.size) > SKILL_MAX_TOTAL_BYTES)) {
        throw new Error('Skill support files exceed the transfer limits')
      }
      // SKILL.md has a character limit; support files have byte limits.
      const text = readText(path, stat, main ? SKILL_MD_MAX * 4 + 3 : SKILL_MAX_FILE_BYTES)
      files.push({ path: relative, text })
    }
  }
  walk(source, [])
  const parsed = parseSkillMd(files.find(f => f.path === 'SKILL.md')?.text ?? '')
  if (!parsed.ok || parsed.skill.name !== name) throw new Error('Missing or invalid SKILL.md, or the skill name differs')
  const digest = createHash('sha256').update(JSON.stringify([mode, name, source, destination, files])).digest('hex')
  return { name, source, destination, files, digest }
}

// Called with a fresh, server-side preview after matching the confirmed digest.
// Reserve the destination exclusively and roll back only our own new entries.
export function writeSkillTransfer(preview: SkillTransferPreview): void {
  const { destination, files } = preview
  const { dir, base } = parse(destination)
  if (!isAbsolute(destination)) throw new Error('Expected an absolute skill destination')
  checkPart(base, true)
  directory(dir, true)
  const created = new Map<string, Stats>()
  function verifyParent(path: string): void {
    const stat = created.get(path)
    if (!stat?.isDirectory() || !sameFile(stat, lstatSync(path))) throw new Error('Skill destination changed')
  }
  function makeDirectory(path: string): void {
    mkdirSync(path, { mode: 0o700 })
    created.set(path, lstatSync(path))
  }
  try {
    makeDirectory(destination)
    for (const { path, text } of files) {
      const parts = path.split('/')
      if (parts.length > maxDepth + 1) throw new Error('Skill path too deep')
      for (const part of parts) checkPart(part)
      let parent = destination
      verifyParent(parent)
      for (const part of parts.slice(0, -1)) {
        parent = join(parent, part)
        if (!created.has(parent)) makeDirectory(parent)
        verifyParent(parent)
      }
      const target = join(destination, ...parts)
      const fd = openSync(target, 'wx', 0o600)
      try {
        created.set(target, fstatSync(fd))
        writeFileSync(fd, text, 'utf8')
      } finally {
        closeSync(fd)
      }
    }
  } catch (error) {
    for (const [path, stat] of [...created].reverse()) {
      try {
        if (!sameFile(stat, lstatSync(path))) continue
        if (stat.isDirectory()) rmdirSync(path)
        else unlinkSync(path)
      } catch { /* Leave unrelated or replaced entries alone. */ }
    }
    throw error
  }
}
