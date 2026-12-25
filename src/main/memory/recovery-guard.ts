import { lstatSync } from 'node:fs'
import { join } from 'node:path'

export const BACKUP_WARNING = 'DO-NOT-RESTORE.txt'
export const BACKUP_MESSAGE = 'Offline copy. Permissions may have changed. Keep the current memory folder and sandbot.db. See docs/MEMORIA.md.\n'

// Inspect the entry itself. A broken link or unreadable directory must not
// silently turn an offline copy into a live permissions registry.
export function assertLiveProfile(dataDir: string): void {
  if (lstatSync(join(dataDir, 'memory', BACKUP_WARNING), { throwIfNoEntry: false })) {
    throw Error('Offline memory backup detected (DO-NOT-RESTORE.txt). Keep Homun closed and restore the current profile. See docs/MEMORIA.md.')
  }
}
