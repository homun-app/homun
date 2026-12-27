// Consents for Mac commands given in chat before routines had their own.
// They keep working in routines until the person answers one list, so no
// routine stops before they have seen which ones would.
import { analyzeCommand } from '../main/agent/shell-ast'
import { commandKey } from '../main/agent/permission-rules'
import { db, getEntries, listGrants, type Grant } from '../main/store/db'
import type { RoutineConsent } from '../shared/types'

const waiting = (): Grant[] => listGrants().filter(g => g.tool === 'comando_mac' && g.routines == null)

/** The keys of the Mac commands each routine of this bot has run, by title. */
async function commandsByRoutine(agentId: string): Promise<Map<string, Set<string>>> {
  const used = new Map<string, Set<string>>()
  let title: string | null = null
  for (const entry of getEntries(agentId)) {
    if (entry.role === 'user') {
      title = entry.meta?.initiator === 'ROUTINE' && typeof entry.meta.routineTitle === 'string' ? entry.meta.routineTitle : null
    } else if (title && entry.kind === 'tool-call' && entry.meta?.name === 'comando_mac') {
      let command = ''
      try { command = String((JSON.parse(String(entry.meta.arguments)) as { command?: unknown }).command ?? '') } catch { continue }
      const keys = used.get(title) ?? new Set<string>()
      for (const c of (await analyzeCommand(command)).commands) keys.add(commandKey(c))
      used.set(title, keys)
    }
  }
  return used
}

export async function routineConsents(): Promise<RoutineConsent[]> {
  const grants = waiting()
  if (!grants.length) return []
  const rows = db().prepare('SELECT agent_id AS agentId, title FROM routines ORDER BY id').all() as Array<{ agentId: string; title: string }>
  const used = new Map<string, Map<string, Set<string>>>()
  for (const { agentId } of rows) if (!used.has(agentId)) used.set(agentId, await commandsByRoutine(agentId))
  return grants.map(g => ({
    id: g.id, target: g.target, agentId: g.agentId ?? null,
    routines: rows.filter(r => (g.agentId == null || g.agentId === r.agentId) && used.get(r.agentId)?.get(r.title)?.has(g.target))
  }))
}

/** Only the consents that were on screen are settled. One already answered never changes here. */
export function answerRoutineConsents(shown: readonly number[], keep: readonly number[]): void {
  const settle = db().prepare("UPDATE grants SET routines = ? WHERE id = ? AND tool = 'comando_mac' AND routines IS NULL")
  db().exec('SAVEPOINT routine_consents')
  try {
    for (const id of shown) settle.run(keep.includes(id) ? 1 : 0, id)
    db().exec('RELEASE routine_consents')
  } catch (error) {
    db().exec('ROLLBACK TO routine_consents; RELEASE routine_consents')
    throw error
  }
}

/** Changes one consent from the settings page. */
export function setRoutineConsent(id: number, on: boolean): boolean {
  return db().prepare("UPDATE grants SET routines = ? WHERE id = ? AND tool = 'comando_mac'").run(on ? 1 : 0, id).changes === 1
}
