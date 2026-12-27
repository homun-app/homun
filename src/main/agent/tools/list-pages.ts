// Where a long connector result can be cut without splitting an entry, and how
// many entries are still missing. Pages are slices of the original text: read
// in order they give it back exactly.

export const PAGE_CHARS = 8000
/** Closing brackets left after the last entry: never worth a page of their own. */
const TAIL_CHARS = 200
const NAMED_LISTS = 4
/** The text comes from outside: deeper nesting than this is cut as plain text, so the scan stays linear. */
const MAX_DEPTH = 64
/** A list name comes from the text too, and its end is the part that tells lists apart. */
const NAME_CHARS = 80

interface List {
  name: string
  unit: 'Entries' | 'Lines'
  /** Offset right after each entry, in order. */
  ends: number[]
}

export interface ListLayout {
  lists: List[]
  /** Every place between two entries, in order. */
  cuts: number[]
}

interface Frame {
  open: string
  start: number
  key: string
  ends: number[]
  /** Lists found inside, used only when this one is not a list itself. */
  inner: List[]
}

/** A list worth following: most of its text is in entries that fit one page. */
function isList(start: number, ends: number[]): boolean {
  if (ends.length < 2) return false
  let fits = 0
  let from = start
  for (const end of ends) {
    if (end - from <= PAGE_CHARS) fits += end - from
    from = end
  }
  return fits * 2 >= from - start
}

/** The lists in one JSON value, or in several one after the other. Null when the text is not that. */
function jsonLists(text: string): List[] | null {
  const root: Frame = { open: '', start: 0, key: '', ends: [], inner: [] }
  const stack = [root]
  let lastString = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    const top = stack.at(-1)!
    if (c === '"') {
      if (top === root) return null
      const from = i + 1
      for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === '\\') i++
      if (i >= text.length) return null
      if (top.open === '{') lastString = text.slice(from, Math.min(i, from + 60))
    } else if (c === '[' || c === '{') {
      if (stack.length > MAX_DEPTH) return null
      const key = top.open === '{' ? lastString : top.open === '[' ? String(top.ends.length + 1) : ''
      stack.push({ open: c, start: i + 1, key, ends: [], inner: [] })
    } else if (c === ']' || c === '}') {
      if (top.open !== (c === ']' ? '[' : '{')) return null
      const parent = stack.at(-2)!
      if (c === ']') {
        if (text.slice(top.ends.at(-1) ?? top.start, i).trim()) top.ends.push(i)
        if (isList(top.start, top.ends)) {
          top.inner = [{ name: stack.map(f => f.key).filter(Boolean).join('.').slice(-NAME_CHARS), unit: 'Entries', ends: top.ends }]
        }
      }
      for (const list of top.inner) parent.inner.push(list)
      stack.pop()
      if (parent === root) root.ends.push(i + 1)
    } else if (c === ',' && top.open === '[') {
      top.ends.push(i + 1)
    } else if (top === root && !/\s/.test(c)) return null
  }
  if (stack.length !== 1 || !root.ends.length) return null
  return isList(0, root.ends) ? [{ name: '', unit: 'Entries', ends: root.ends }] : root.inner
}

function lines(text: string): List[] {
  const ends: number[] = []
  for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) ends.push(at + 1)
  if (ends.length && ends.at(-1)! < text.length) ends.push(text.length)
  return ends.length > 1 ? [{ name: '', unit: 'Lines', ends }] : []
}

export function listLayout(text: string): ListLayout {
  const lists = jsonLists(text) ?? lines(text)
  return { lists, cuts: lists.flatMap(l => l.ends).sort((a, b) => a - b) }
}

/** How many offsets are at or before `at`. */
function upTo(offsets: number[], at: number): number {
  let low = 0
  let high = offsets.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (offsets[mid]! <= at) low = mid + 1
    else high = mid
  }
  return low
}

/** The end of the page that starts at `start`: between two entries whenever one fits. */
export function pageEnd(text: string, layout: ListLayout, start: number, limit: number): number {
  if (text.length - start <= limit) return text.length
  const n = upTo(layout.cuts, start + limit)
  const cut = layout.cuts[n - 1] ?? 0
  const next = layout.cuts[n]
  if (cut > start) {
    if (next === undefined && text.length - cut <= TAIL_CHARS) return text.length
    // A short page is right before an entry that fits the next one, not before
    // a long text that has to be split anyway.
    if ((next !== undefined && next - cut <= PAGE_CHARS) || cut - start >= limit / 2) return cut
  }
  const end = start + limit
  // Never split a surrogate pair at the boundary.
  return /[\uD800-\uDBFF]/.test(text[end - 1]!) ? end - 1 : end
}

/** Which entries this page holds and how many are missing. Empty for a text without entries. */
export function pageNote(text: string, layout: ListLayout, start: number, end: number): string {
  const notes: string[] = []
  let missing = false
  for (const { name, unit, ends } of layout.lists) {
    const before = upTo(ends, start)
    const read = upTo(ends, end)
    const left = ends.length - read
    if (left) missing = true
    // Lists whole on this page, or already read, need no count.
    if (!left && (!before || before === read)) continue
    const where = name ? ` in ${JSON.stringify(name)}` : ''
    notes.push((read > before ? `${unit} ${before + 1}-${read} of ${ends.length}${where}` : `${unit}${where}: none of ${ends.length} on this page`) +
      (left ? `, ${left} still missing.` : ', none missing.'))
  }
  if (!notes.length) return ''
  if (notes.length > NAMED_LISTS) notes.splice(NAMED_LISTS, Infinity, `${notes.length - NAMED_LISTS} more lists are incomplete.`)
  if (end < text.length && layout.cuts[upTo(layout.cuts, end) - 1] !== end) notes.push('The last one is cut and continues on the next page.')
  if (missing) notes.push('Do not present this as the whole list.')
  return `[${notes.join(' ')}]\n`
}
