export type RestoreIssue = null | 'restore' | 'refresh' | 'unknown'

// Always read after the request. The write may have succeeded despite a lost reply.
export async function restoreSnapshot<T>(
  restore: () => Promise<unknown>,
  read: () => Promise<T[]>,
  active: (row: T) => boolean
): Promise<{ rows: T[] | null; issue: RestoreIssue }> {
  let restored = true
  try {
    await restore()
  } catch {
    restored = false
  }
  try {
    const rows = await read()
    return { rows, issue: rows.some(active) ? null : 'restore' }
  } catch {
    return { rows: null, issue: restored ? 'refresh' : 'unknown' }
  }
}
