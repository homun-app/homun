import { lstatSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { MemoryBackupStatus } from '../../shared/types/memory'
import { BACKUP_WARNING } from './recovery-guard'

// Only inspect directory entries. Do not mount, migrate, or read old notes.
// An old copy without a warning may still carry permissions predating revocation.
function classify(folder: string): MemoryBackupStatus['state'] {
  try {
    if (!lstatSync(folder).isDirectory()) return 'incomplete'
    const cells = join(folder, 'cells')
    if (!lstatSync(cells).isDirectory()) return 'incomplete'
    const files = readdirSync(cells, { withFileTypes: true })
    if (!files.some(f => f.isFile() && f.name.endsWith('.sqlite')) || files.some(f => f.isSymbolicLink())) return 'incomplete'
    const registry = lstatSync(join(folder, 'grants.db'), { throwIfNoEntry: false })
    if (registry) return registry.isFile() && registry.nlink === 1 ? 'registry' : 'incomplete'
    if (lstatSync(join(folder, BACKUP_WARNING), { throwIfNoEntry: false })) return 'incomplete'
    return 'unknown'
  } catch { return 'incomplete' }
}

export function backupStatus(root: string): MemoryBackupStatus[] {
  const found: { name: string; date: string; schema: number }[] = []
  for (const name of readdirSync(root)) {
    const m = /^memory-backup-schema(\d{1,8})-(\d{4}-\d{2}-\d{2})(?:-\d+)?$/.exec(name)
    if (m) found.push({ name, date: m[2], schema: Number(m[1]) })
  }
  return found.sort((a,b) => b.date.localeCompare(a.date) || b.name.localeCompare(a.name, 'en', { numeric: true }))
    .slice(0, 5).map(({ name, date, schema }) => ({ date, schema, state: classify(join(root, name)) }))
}
