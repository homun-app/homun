import { expect, it } from 'vitest'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'
import { readBootLanguage } from '../boot-language'
import { resolveUiLanguage } from '../../../shared/ui-language'

it('reads only committed language across daemon startup, writes and restart without migrating', () => {
  const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-boot-lang-'))
  try {
    expect(readBootLanguage(dir)).toBe('system')
    expect(readdirSync(dir)).toEqual([])
    const writer = new DatabaseSync(join(dir, 'sandbot.db'))
    try {
      expect(readBootLanguage(dir)).toBeNull()
      writer.exec('PRAGMA journal_mode=WAL; CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT)')
      expect(readBootLanguage(dir)).toBe('system')
      const save = writer.prepare("INSERT OR REPLACE INTO settings VALUES ('ui.language', ?)")
      for (const bad of ['{', '"de"', 'null']) {
        save.run(bad)
        expect(readBootLanguage(dir)).toBeNull()
      }
      save.run('"it"')
      writer.exec('BEGIN IMMEDIATE')
      save.run('"en"')
      expect(resolveUiLanguage(readBootLanguage(dir), ['en-US'])).toBe('it')
      writer.exec('COMMIT')
      expect(resolveUiLanguage(readBootLanguage(dir), ['it-IT'])).toBe('en')
    } finally {
      writer.close()
    }
    expect(readBootLanguage(dir)).toBe('en')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
