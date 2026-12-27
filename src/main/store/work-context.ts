import { AsyncLocalStorage } from 'node:async_hooks'
import type { DatabaseSync } from 'node:sqlite'
import { teamWork } from '../../shared/work-cost'

// Every piece of queued work has one key, shared by the turns it causes in
// other bots. Model usage carries it, so a cost never depends on time windows.
const scope = new AsyncLocalStorage<string>()
export const currentWork = (): string | undefined => scope.getStore()
export const inWork = <T>(key: string, run: () => T): T => scope.run(key, run)

interface QueuedJob { id: number; agent_id: string; kind: string; payload: Record<string, unknown> }

const linkedEntry = (payload: Record<string, unknown>): number | undefined => {
  const extra = (payload.extraMeta ?? {}) as Record<string, unknown>
  // A resumed or retried turn, the answer to a card, a correction and the
  // wake-up after helpers all go on with the work of the entry they refer to.
  return [payload.entryId, payload.respondedTo, extra.retryOf, extra.resumeOf, extra.revisionOf, extra.parentEntryId]
    .find((id): id is number => typeof id === 'number')
}

export function workOf(db: DatabaseSync, job: QueuedJob): string {
  if (typeof job.payload.workKey === 'string') return job.payload.workKey
  const entry = linkedEntry(job.payload)
  let known: unknown
  if (entry !== undefined) {
    // Accounting must never hold up the job itself: an unreadable entry starts a new count.
    try {
      known = db.prepare("SELECT json_extract(meta,'$.workKey') AS work FROM entries WHERE id=? AND agent_id=?").get(entry, job.agent_id)?.work
    } catch { /* counted on its own */ }
  }
  return typeof known === 'string' ? known : `${job.id}:${job.agent_id}`
}

/** All the turns caused by one team message are one work, whoever takes them. */
export function teamWorkOf(db: DatabaseSync, payload: Record<string, unknown>): string | undefined {
  const group = payload.groupId
  if (typeof group !== 'number') return undefined
  const root = payload.rootId ?? payload.attachmentRoot ??
    db.prepare('SELECT COALESCE(root_id, id) AS root FROM group_messages WHERE id=? AND group_id=?')
      .get(Number(payload.sourceMessageId ?? 0), group)?.root
  return typeof root === 'number' ? teamWork(group, root) : undefined
}
