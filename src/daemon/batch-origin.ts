import type { SubagentRow } from '../main/store/subagents'

type OriginRow = Pick<SubagentRow, 'parent_entry_id' | 'automatic' | 'untrusted' | 'parent_task_id'>

export function batchOrigin(rows: readonly OriginRow[]): number | undefined {
  const id = rows[0]?.parent_entry_id
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) return undefined
  return rows.every(r => r.parent_entry_id === id && r.automatic === 0 && r.untrusted === 0 && r.parent_task_id === null) ? id : undefined
}
