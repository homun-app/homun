import { describe, expect, it } from 'vitest'
import { matchesFile, type FileFilter } from '../file-filter'

const filter = (patch: Partial<FileFilter> = {}): FileFilter => ({
  query: '',
  author: 'all',
  extension: '',
  date: 'all',
  ...patch,
})
const file = (name: string, mine = true, createdAt = 0) => ({ name, mine, createdAt })
/** Local wall-clock instant, so the suite does not depend on the machine time zone. */
const at = (y: number, mo: number, d: number, h = 0, mi = 0, s = 0, ms = 0): number =>
  new Date(y, mo, d, h, mi, s, ms).getTime()
/** Last millisecond of a local calendar day. */
const endOfDay = (y: number, mo: number, d: number): number => at(y, mo, d + 1) - 1

describe('matchesFile', () => {
  it('matches everything with the empty filter', () => {
    const f = filter()
    expect(matchesFile(file('Relazione finale.PDF', false, -1), f, 0)).toBe(true)
    expect(matchesFile(file('README', true, 1e15), f, 0)).toBe(true)
  })

  it('matches the query as a trimmed, case- and accent-insensitive substring of the name', () => {
    const caffe = filter({ query: '  Caffè  ' })
    expect(matchesFile(file('Caffè del lunedì.pdf'), caffe, 0)).toBe(true)
    expect(matchesFile(file('MENU CAFFE.pdf'), caffe, 0)).toBe(true)
    expect(matchesFile(file('caffèlatte.txt'), caffe, 0)).toBe(true)
    expect(matchesFile(file('Caffè.pdf'), filter({ query: 'perché' }), 0)).toBe(false)
    expect(matchesFile(file('Perché è così.pdf'), filter({ query: 'perche' }), 0)).toBe(true)
    expect(matchesFile(file('Perche e cosi.pdf'), filter({ query: 'È COSÌ' }), 0)).toBe(true)
    expect(matchesFile(file('anything'), filter({ query: '   ' }), 0)).toBe(true)
  })

  it('matches the final extension exactly, without the dot, case-insensitive', () => {
    const pdf = filter({ extension: 'PDF' })
    expect(matchesFile(file('a.pdf'), pdf, 0)).toBe(true)
    expect(matchesFile(file('A.PDF'), pdf, 0)).toBe(true)
    expect(matchesFile(file('a.pdfx'), pdf, 0)).toBe(false)
    expect(matchesFile(file('a.pdf.zip'), pdf, 0)).toBe(false)
    expect(matchesFile(file('pdf'), pdf, 0)).toBe(false)
    expect(matchesFile(file('a.pdf.zip'), filter({ extension: 'zip' }), 0)).toBe(true)
    expect(matchesFile(file('a.pdf'), filter({ extension: '.pdf' }), 0)).toBe(true)
    expect(matchesFile(file('README'), filter(), 0)).toBe(true)
  })

  it('filters by author', () => {
    const now = 0
    expect(matchesFile(file('a', true), filter({ author: 'me' }), now)).toBe(true)
    expect(matchesFile(file('a', false), filter({ author: 'me' }), now)).toBe(false)
    expect(matchesFile(file('a', false), filter({ author: 'bots' }), now)).toBe(true)
    expect(matchesFile(file('a', true), filter({ author: 'bots' }), now)).toBe(false)
    expect(matchesFile(file('a', true), filter(), now)).toBe(true)
    expect(matchesFile(file('a', false), filter(), now)).toBe(true)
  })

  describe('date', () => {
    const inDate = (date: FileFilter['date'], createdAt: number, now: number): boolean =>
      matchesFile(file('a', true, createdAt), filter({ date }), now)

    // Fri 1 Jan 2027 at noon; its week runs Mon 28 Dec 2026 – Sun 3 Jan 2027.
    const newYear = at(2027, 0, 1, 12)
    const boundaries: [FileFilter['date'], number, boolean][] = [
      ['today', at(2027, 0, 1), true],
      ['today', endOfDay(2027, 0, 1), true],
      ['today', endOfDay(2026, 11, 31), false],
      ['today', at(2027, 0, 2), false],
      ['yesterday', at(2026, 11, 31), true],
      ['yesterday', endOfDay(2026, 11, 31), true],
      ['yesterday', endOfDay(2026, 11, 30), false],
      ['yesterday', at(2027, 0, 1), false],
      ['week', at(2026, 11, 28), true],
      ['week', endOfDay(2027, 0, 3), true],
      ['week', endOfDay(2026, 11, 27), false],
      ['week', at(2027, 0, 4), false],
      ['month', at(2027, 0, 1), true],
      ['month', endOfDay(2027, 0, 31), true],
      ['month', endOfDay(2026, 11, 31), false],
      ['month', at(2027, 1, 1), false],
      ['all', at(1999, 0, 1), true],
      ['all', at(2099, 11, 31), true],
    ]

    it.each(boundaries)('%s @ %s → %s', (date, createdAt, expected) => {
      expect(inDate(date, createdAt, newYear)).toBe(expected)
    })

    it('runs the week Monday through Sunday, on a Sunday as on a Monday', () => {
      const sunday = at(2027, 0, 3, 23, 59)
      expect(inDate('week', at(2026, 11, 28), sunday)).toBe(true)
      expect(inDate('week', at(2027, 0, 4), sunday)).toBe(false)
      const monday = at(2026, 11, 28)
      expect(inDate('week', at(2026, 11, 28), monday)).toBe(true)
      expect(inDate('week', endOfDay(2026, 11, 27), monday)).toBe(false)
    })

    it('follows the real length of the month', () => {
      expect(inDate('month', endOfDay(2024, 1, 29), at(2024, 1, 15))).toBe(true) // leap year
      expect(inDate('month', at(2024, 2, 1), at(2024, 1, 15))).toBe(false)
      expect(inDate('month', at(2026, 1, 29), at(2026, 1, 15))).toBe(false) // 29 Feb 2026 is 1 Mar
      expect(inDate('month', endOfDay(2026, 11, 31), at(2026, 11, 15))).toBe(true)
      expect(inDate('month', at(2027, 0, 1), at(2026, 11, 15))).toBe(false)
    })

    it('keeps calendar days exact on DST transition days (23h or 25h)', () => {
      // Sun 29 Mar 2026 is 23h long in Europe (02:00 → 03:00).
      const dstNoon = at(2026, 2, 29, 12)
      expect(inDate('today', at(2026, 2, 29, 23, 30), dstNoon)).toBe(true)
      expect(inDate('today', at(2026, 2, 30, 0, 30), dstNoon)).toBe(false)
      const afterDst = at(2026, 2, 30, 0, 30)
      expect(inDate('yesterday', at(2026, 2, 29, 23, 30), afterDst)).toBe(true)
      expect(inDate('yesterday', at(2026, 2, 28, 23, 30), afterDst)).toBe(false)
    })
  })

  it('ANDs every set filter', () => {
    const now = at(2026, 11, 16, 12) // Wed 16 Dec 2026, week Mon 14 – Sun 20
    const f = filter({ query: ' È così ', author: 'me', extension: '.PDF', date: 'week' })
    expect(matchesFile(file('Perché è così.PDF', true, at(2026, 11, 16)), f, now)).toBe(true)
    // each one alone fails it
    expect(matchesFile(file('Perché è così.pdf', true, endOfDay(2026, 11, 13)), f, now)).toBe(false) // Sunday before the week
    expect(matchesFile(file('Perché è così.pdf', false, at(2026, 11, 16)), f, now)).toBe(false) // not mine
    expect(matchesFile(file('Perché è così.pdfx', true, at(2026, 11, 16)), f, now)).toBe(false) // extension
    expect(matchesFile(file('Perché no.PDF', true, at(2026, 11, 16)), f, now)).toBe(false) // query
  })
})
