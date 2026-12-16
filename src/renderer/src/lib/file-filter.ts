/** Filter for a file list. Every non-empty field narrows the result (AND). */
export type FileFilter = {
  /** Substring of the name: trimmed, case- and accent-insensitive. Empty matches all. */
  query: string
  /** `me` keeps only the user's files, `bots` only the others. */
  author: 'all' | 'me' | 'bots'
  /** Final extension without the dot, e.g. `pdf`. Empty matches all. */
  extension: string
  /** Local calendar window resolved against `now`. */
  date: 'all' | 'today' | 'yesterday' | 'week' | 'month'
}

export type FileEntry = { name: string; mine: boolean; createdAt: number }

/** Lowercase without diacritics: `Caffè` → `caffe`. */
const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/**
 * `[from, to)` in ms of the local calendar window of `now`.
 * Bounds come from calendar fields, never from 24h arithmetic, so the
 * 23h and 25h days of DST changes stay exact.
 */
function dateRange(date: FileFilter['date'], now: number): [number, number] {
  const d = new Date(now)
  // Local midnight, `days` away from the day of `now` (negative offsets roll over month and year ends).
  const day = (days: number): number => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime()
  // Local midnight of the first day of the month, `months` away.
  const month = (months: number): number => new Date(d.getFullYear(), d.getMonth() + months, 1).getTime()
  switch (date) {
    case 'today':
      return [day(0), day(1)]
    case 'yesterday':
      return [day(-1), day(0)]
    case 'week': {
      const monday = -((d.getDay() + 6) % 7) // days back to Monday (getDay: 0 = Sunday)
      return [day(monday), day(monday + 7)]
    }
    case 'month':
      return [month(0), month(1)]
    default:
      return [-Infinity, Infinity]
  }
}

export function matchesFile(file: FileEntry, filter: FileFilter, now: number): boolean {
  if (filter.author === 'me' && !file.mine) return false
  if (filter.author === 'bots' && file.mine) return false

  const name = fold(file.name)
  const query = fold(filter.query.trim())
  if (query && !name.includes(query)) return false

  // A leading dot is tolerated (`.pdf`); a name without a dot has no extension.
  const dot = name.lastIndexOf('.')
  const extension = fold(filter.extension.trim()).replace(/^\./, '')
  if (extension && (dot < 0 || name.slice(dot + 1) !== extension)) return false

  if (filter.date !== 'all') {
    const [from, to] = dateRange(filter.date, now)
    if (file.createdAt < from || file.createdAt >= to) return false
  }
  return true
}
