// A saved document is read back from the library before the assistant may call
// it done. The model says which parts were asked for and where each one is;
// this code only looks for them in the saved text. It never guesses from free
// text what the person wanted.
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { libraryItemDir } from '../store/library'
import { readDocument, type DocumentWriteResult } from './library'

export interface DocumentPart {
  /** what the person asked for, in a few words */
  asked: string
  /** the heading of the part, or a few exact words of it; absent when it was not done */
  at?: string
}

export interface DocumentCheck {
  /** false when the saved version could not be read back */
  read: boolean
  parts: DocumentPart[]
  missing: DocumentPart[]
}

const MAX_PARTS = 40
const MAX_TEXT = 160
const PARTS_FILE = 'parts.json'

const oneLine = (value: unknown) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT) : ''
const plain = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim()

/** The parts as the model sent them; null when it sent none, so the known ones still hold. */
export function partsOf(raw: unknown): DocumentPart[] | null {
  if (!Array.isArray(raw)) return null
  return raw.slice(0, MAX_PARTS).flatMap(p => {
    const asked = oneLine((p as { asked?: unknown } | null)?.asked)
    const at = oneLine((p as { at?: unknown } | null)?.at)
    return asked ? [{ asked, ...(at ? { at } : {}) }] : []
  })
}

/** The parts that the text does not hold. A heading with nothing under it is not a part. */
export function missingParts(markdown: string, parts: readonly DocumentPart[]): DocumentPart[] {
  const headings: { level: number; title: string; body: boolean }[] = []
  const text: string[] = []
  let fence = ''
  for (const line of markdown.split(/\r?\n/)) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (mark && !fence) fence = mark
    else if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = ''
    const heading = fence || mark ? null : /^ {0,3}(#{1,6})\s+(.+?)(?:\s+#+)?\s*$/.exec(line)
    if (heading) {
      headings.push({ level: heading[1]!.length, title: plain(heading[2]!), body: false })
      continue
    }
    text.push(line)
    if (!line.trim()) continue
    // The line belongs to the last heading and to those that contain it
    let level = 7
    for (let i = headings.length - 1; i >= 0 && level > 1; i--) {
      const h = headings[i]!
      if (h.level < level) { h.body = true; level = h.level }
    }
  }
  const body = plain(text.join('\n'))
  return parts.filter(({ at }) => {
    const wanted = plain((at ?? '').replace(/^\s*#{1,6}\s+/, ''))
    if (!wanted) return true
    const same = headings.filter(h => h.title === wanted)
    return same.length ? !same.some(h => h.body) : !body.includes(wanted)
  })
}

function knownParts(file: string): DocumentPart[] {
  try { return partsOf(JSON.parse(readFileSync(file, 'utf8'))) ?? [] } catch { return [] }
}

/**
 * Reads the saved version back and looks for its parts. They stay beside the
 * document: a later edit that does not mention them cannot make it look complete.
 */
export function checkSavedDocument({ id, version, created }: DocumentWriteResult, raw: unknown): DocumentCheck {
  const file = join(libraryItemDir(id), PARTS_FILE)
  const sent = partsOf(raw) ?? (created ? [] : null)
  const parts = sent ?? knownParts(file)
  if (sent) {
    try {
      if (sent.length) writeFileSync(file, JSON.stringify(sent))
      else rmSync(file, { force: true })
    } catch { /* the document is saved: only the memory of its parts is lost */ }
  }
  const saved = readDocument({ id, version })
  return saved.ok
    ? { read: true, parts, missing: missingParts(saved.value.content, parts) }
    : { read: false, parts, missing: parts }
}

export const DOCUMENT_UNREAD =
  'The saved version could not be read back. Do not say the document is ready: tell the user it could not be checked.'

export const DOCUMENT_UNCHECKED =
  'No parts were given, so nothing was checked: compare it with the request and name in the reply anything it lacks.'

/** What the model reads after a save; `rule` is the usual closing line, right only for a complete document. */
export function documentCheckText(check: DocumentCheck, rule: string): string {
  if (!check.read) return DOCUMENT_UNREAD
  if (!check.parts.length) return `${DOCUMENT_UNCHECKED}\n${rule}`
  if (!check.missing.length) return `Read back from the library: all the ${check.parts.length} parts asked for are there.\n${rule}`
  const list = check.missing.map(p => `- ${p.asked}${p.at ? ` (nothing found at "${p.at}")` : ''}`).join('\n')
  return `Read back from the library: NOT COMPLETE. Missing:\n${list}\nAdd what you can with edit_document, passing all the parts again. The document card shows what is missing: never call the document complete, and name in the reply what you could not do and why.`
}
