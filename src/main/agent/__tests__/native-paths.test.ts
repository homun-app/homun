// The guards that compare paths use the separator of the system they run on.
// Paths are built with node:path, so the same file also runs on Windows.
import { describe, expect, it, vi } from 'vitest'
import { join, resolve } from 'node:path'

vi.mock('../../store/db', () => ({
  getSetting: (_key: string, fallback: unknown) => fallback,
  dataDir: () => resolve('homun-test-home', 'homun-data')
}))

const { macPathAllowed } = await import('../file-exchange')
const { catalogCopyFilter } = await import('../skill-catalog')
const { isAppRecord } = await import('../confined-command')

const home = resolve('homun-test-home')
const dataDir = join(home, 'homun-data')

describe('native path guards', () => {
  it('keeps the app data and the private folders closed to file copies', () => {
    const allowed = (...parts: string[]): boolean => macPathAllowed(join(home, ...parts), { home, dataDir })
    for (const path of [['homun-data'], ['homun-data', 'sandbot.db'], ['HOMUN-DATA', 'data', 'keys.json'],
      ['.ssh', 'id'], ['.aws', 'credentials'], ['.config', 'gcloud', 'token']]) {
      expect(allowed(...path), path.join(' > ')).toBe(false)
    }
    expect(allowed('homun-data-copy', 'a.txt')).toBe(true)
    expect(allowed('Documents', 'a.txt')).toBe(true)
  })

  it('leaves repository metadata, old versions and excluded folders out of a copied skill', () => {
    const src = join(home, 'skill')
    const copied = catalogCopyFilter(src, ['assets/large'])
    for (const path of [['.git'], ['.git', 'config'], ['.versions', '1', 'SKILL.md'], ['assets', 'large', 'a.png']]) {
      expect(copied(join(src, ...path)), path.join(' > ')).toBe(false)
    }
    expect(copied(src)).toBe(true)
    expect(copied(join(src, 'SKILL.md'))).toBe(true)
    expect(copied(join(src, 'assets', 'small', 'a.png'))).toBe(true)
  })

  it('recognises the records the app keeps in the folder of a bot', () => {
    expect(isAppRecord(join(home, '.sandbot', 'jobs.json'), home)).toBe(true)
    expect(isAppRecord(join(home, '.sandbot-notes', 'a.txt'), home)).toBe(false)
  })
})
