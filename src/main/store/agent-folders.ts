// fase cartelle-mac (CM1): le CARTELLE COLLEGATE al bot — la tabella
// agent_folders (migrazione ADDITIVA: CREATE TABLE IF NOT EXISTS nel solito
// punto di open(), db.ts). Una cartella può essere collegata a più bot; per
// ogni coppia (bot, cartella) un permesso: 'read' (predefinito) o 'write'.
// Il percorso è quello REALE e canonico che restituisce folderBoundary: qui
// non si valida nulla (lo fa agent/linked-folders.ts, col confine e i rifiuti
// in parole), si leggono e scrivono righe.
import { deliveryTransaction } from './delivery'
import { db, updateRoutine } from './db'
import type { AgentFolderMode } from '../../shared/types'

export const AGENT_FOLDERS_DDL = `
    CREATE TABLE IF NOT EXISTS agent_folders (
      agent_id TEXT NOT NULL,
      path TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'read',
      added_at INTEGER NOT NULL,
      PRIMARY KEY (agent_id, path)
    );
    CREATE INDEX IF NOT EXISTS idx_agent_folders_agent ON agent_folders(agent_id);
`

export interface AgentFolderRow {
  agent_id: string
  path: string
  mode: AgentFolderMode
  added_at: number
}

export const isAgentFolderMode = (v: unknown): v is AgentFolderMode => v === 'read' || v === 'write'

/** Le cartelle di un bot, nell'ordine in cui le ha collegate. */
export function listAgentFolders(agentId: string): AgentFolderRow[] {
  return db().prepare('SELECT agent_id, path, mode, added_at FROM agent_folders WHERE agent_id = ? ORDER BY added_at, path').all(agentId) as unknown as AgentFolderRow[]
}

/**
 * La riga di una cartella del bot, cercata SENZA distinguere le maiuscole
 * (APFS): l'interfaccia passa indietro il percorso com'è, e un percorso scritto
 * con altre maiuscole è la stessa cartella.
 */
export function findAgentFolder(agentId: string, path: string): AgentFolderRow | null {
  const needle = path.toLowerCase()
  return listAgentFolders(agentId).find((r) => r.path.toLowerCase() === needle) ?? null
}

export class FolderChangeError extends Error {}

// In-flight work lives only in this daemon. Re-linking a folder must not
// resurrect results that were pending when the original link was removed.
const revisions = new Map<string, number>()
const active = new Map<string, AbortController>()

export function folderSignal(agentId: string): AbortSignal {
  let controller = active.get(agentId)
  if (!controller) {
    controller = new AbortController()
    active.set(agentId, controller)
  }
  return controller.signal
}

export function folderRevision(agentId: string): number {
  return revisions.get(agentId) ?? 0
}

function invalidate(agentId: string): void {
  revisions.set(agentId, folderRevision(agentId) + 1)
  const controller = active.get(agentId)
  active.delete(agentId)
  controller?.abort()
}


// Check the persisted state before committing, including changes made by triggers.
function changeFolder<T>(write: () => T): T {
  const store = db()
  return store.isTransaction ? write() : deliveryTransaction(store, write)
}

function confirmed(agentId: string, path: string, mode: AgentFolderMode, changes: number | bigint): AgentFolderRow {
  const stored = findAgentFolder(agentId, path)
  if (Number(changes) !== 1 || stored?.path !== path || stored.mode !== mode) throw new FolderChangeError()
  return stored
}

/** Linking twice preserves the original permission. */
export function addAgentFolder(agentId: string, path: string, mode: AgentFolderMode = 'read', now: number = Date.now()): AgentFolderRow {
  return changeFolder(() => {
    const existing = findAgentFolder(agentId, path)
    if (existing) return existing
    const result = db().prepare('INSERT INTO agent_folders (agent_id, path, mode, added_at) VALUES (?, ?, ?, ?)').run(agentId, path, mode, now)
    return confirmed(agentId, path, mode, result.changes)
  })
}

export function removeAgentFolder(agentId: string, path: string): boolean {
  return changeFolder(() => {
    const row = findAgentFolder(agentId, path)
    if (!row) return false
    const result = db().prepare('DELETE FROM agent_folders WHERE agent_id = ? AND path = ?').run(agentId, row.path)
    if (Number(result.changes) !== 1 || findAgentFolder(agentId, row.path)) throw new FolderChangeError()
    const watching = db().prepare(`SELECT id FROM routines WHERE agent_id=? AND json_valid(trigger_json)
      AND json_extract(trigger_json, '$.type')='folder_watch'
      AND json_extract(trigger_json, '$.root')=?`).all(agentId, row.path)
    for (const watch of watching) {
      updateRoutine(Number(watch.id), { enabled: 0, paused_for_away: 0 })
      if (db().prepare('SELECT 1 FROM routines WHERE id=? AND (enabled OR paused_for_away)').get(watch.id)) {
        throw new FolderChangeError()
      }
    }
    invalidate(agentId)
    return true
  })
}

export function setAgentFolderMode(agentId: string, path: string, mode: AgentFolderMode): AgentFolderRow | null {
  return changeFolder(() => {
    const row = findAgentFolder(agentId, path)
    if (!row) return null
    const result = db().prepare('UPDATE agent_folders SET mode = ? WHERE agent_id = ? AND path = ?').run(mode, agentId, row.path)
    const saved = confirmed(agentId, row.path, mode, result.changes)
    if (row.mode === 'write' && mode === 'read') invalidate(agentId)
    return saved
  })
}

/** Il bot eliminato per sempre porta via le sue cartelle (deleteAgent di db.ts). */
export function clearAgentFolders(agentId: string): void {
  invalidate(agentId)
  db().prepare('DELETE FROM agent_folders WHERE agent_id = ?').run(agentId)
}
