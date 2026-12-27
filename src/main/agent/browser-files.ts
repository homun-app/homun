// What a site hands to the browser: reading the engine's report of a download, and a name that is safe to keep.
export interface BrowserDownload {
  name: string
  path?: string
  done: boolean
}

const BEGAN = '- Downloading file '
const FINISHED = '- Downloaded file '
const TO_QUOTE = ' to "'

// Page text can fake headings; the server's own Events follow the last Page heading.
function eventLines(result: string): string[] {
  const lines = result.split('\n').map((line) => line.replace(/\r$/, ''))
  const page = lines.lastIndexOf('### Page')
  const start = lines.indexOf('### Events', page + 1)
  if (start < 0) return []
  const after = lines.slice(start + 1)
  const end = after.findIndex((line) => line.startsWith('### '))
  return end < 0 ? after : after.slice(0, end)
}

export function downloadsIn(result: string): BrowserDownload[] {
  const out: BrowserDownload[] = []
  const waiting = new Map<string, number[]>()
  for (const line of eventLines(result)) {
    if (line.startsWith(BEGAN)) {
      const name = line.slice(BEGAN.length).trimEnd().replace(/ \.\.\.$/, '')
      const queue = waiting.get(name) ?? []
      queue.push(out.length)
      waiting.set(name, queue)
      out.push({ name, done: false })
    } else if (line.startsWith(FINISHED)) {
      const rest = line.slice(FINISHED.length)
      const to = rest.lastIndexOf(TO_QUOTE)
      if (to < 0) continue
      // The name may itself contain ` to "`, so only the last one opens the path.
      const name = rest.slice(0, to)
      const path = rest.slice(to + TO_QUOTE.length, rest.lastIndexOf('"'))
      const index = waiting.get(name)?.shift()
      out[index ?? out.length] = { name, path, done: true }
    }
  }
  return out
}

const SHELL_CHARS = /[\/\\$`;|&<>"'*?:#!]/g
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Zs}]/gu
const MAX_CHARS = 80
const MAX_BYTES = 200
const MAX_EXT = 12

function utf8Size(cp: string): number {
  const c = cp.codePointAt(0) ?? 0
  return c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.')
  if (dot < 1 || name.length - dot > MAX_EXT || !/^[\p{L}\p{N}]+$/u.test(name.slice(dot + 1))) return ''
  return name.slice(dot)
}

// Walks code points so the cut can never split a surrogate pair.
function fitStem(stem: string, ext: string): string {
  let units = ext.length
  let bytes = 0
  const kept: string[] = []
  for (const cp of ext) bytes += utf8Size(cp)
  for (const cp of stem) {
    const size = utf8Size(cp)
    if (units + cp.length > MAX_CHARS || bytes + size > MAX_BYTES) break
    kept.push(cp)
    units += cp.length
    bytes += size
  }
  return kept.join('')
}

export function safeFileName(name: string): string {
  let cleaned = name
    .normalize('NFC')
    .replace(SHELL_CHARS, '_')
    .replace(INVISIBLE, ' ')
    .replace(/ {2,}/g, ' ')
    .replace(/^[ .]+|[ .]+$/g, '')
  if (cleaned.startsWith('-')) cleaned = '_' + cleaned
  const ext = extensionOf(cleaned)
  const stem = fitStem(cleaned.slice(0, cleaned.length - ext.length), ext).replace(/[ .]+$/, '')
  return (stem || 'download') + ext
}

const RUNNABLE = new Set(
  'app apk bat bin cmd com command cpl deb dmg exe hta iso jar js jse lnk mjs msi msix pkg pl ps1 py rb reg rpm run scpt scr sh vbs vbe wsf zsh'.split(' ')
)

export function isRunnable(name: string): boolean {
  const trimmed = name.replace(/[.\s]+$/, '')
  const dot = trimmed.lastIndexOf('.')
  return dot >= 0 && RUNNABLE.has(trimmed.slice(dot + 1).toLowerCase())
}
