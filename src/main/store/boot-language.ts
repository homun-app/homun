import { statSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { isUiLanguageSetting, type UiLanguageSetting } from '../../shared/ui-language'

// Read the committed preference, including the WAL, without opening the
// migrating store. Only a genuinely new profile implies the system default.
// If the snapshot is unavailable, defer to the normal bounded daemon read.
export function readBootLanguage(dir: string): UiLanguageSetting | null {
  const file = join(dir, 'sandbot.db')
  try {
    if (!statSync(file, { throwIfNoEntry: false })) return 'system'
    const reader = new DatabaseSync(file, { readOnly: true })
    try {
      const row = reader.prepare("SELECT value FROM settings WHERE key = 'ui.language'").get()
      if (!row) return 'system'
      const value: unknown = JSON.parse(String(row.value))
      return isUiLanguageSetting(value) ? value : null
    } finally {
      reader.close()
    }
  } catch {
    return null
  }
}
