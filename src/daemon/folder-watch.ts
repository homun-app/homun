import { findAgentFolder, folderSignal } from '../main/store/agent-folders'
import { appendEntry, claimRoutinePoll, getRoutine, getSetting, listRoutines, savePollState, updateRoutine } from '../main/store/db'
import { deliveryTransaction } from '../main/store/delivery'
import { formatUi, ui, uiError, uiLanguage } from '../main/ui-language'
import { UI } from '../shared/ui-messages'
import type { FolderWatchTrigger } from '../shared/types'
import { triggerEventTitle, triggerShapeErrors } from '../shared/triggers'
import { folderIdentity, folderSnapshot, watchableFile } from './folder-snapshot'
import { nextPollAt } from './triggers'
import { enqueueRoutineRun, type PollDeps } from './scheduler'

export function bindFolderWatch(agentId: string, t: FolderWatchTrigger, resume = false): FolderWatchTrigger {
  if (triggerShapeErrors(t).length || (t.file && !watchableFile(t.file))) throw uiError(UI.rpcTriggerInvalidObject)
  const grant = findAgentFolder(agentId, t.root)
  if (!grant || grant.path !== t.root || grant.added_at !== t.addedAt) throw uiError(UI.triggerFolderMissing)
  let identity: string
  try { identity = folderIdentity(t.root) } catch { throw uiError(UI.triggerFolderMissing) }
  if (resume && identity !== t.identity) throw uiError(UI.triggerFolderMissing)
  return {
    type: 'folder_watch', root: grant.path, addedAt: grant.added_at, identity, intervalMin: t.intervalMin,
    ...(t.file ? { file: t.file } : {}), ...(t.extension ? { extension: t.extension } : {})
  }
}

export function currentFolderWatch(agent: string, id: number, t: FolderWatchTrigger, revision: unknown): boolean {
  if (getSetting('trigger.revision.' + id, 0) !== revision) return false
  try { bindFolderWatch(agent, t, true); return true } catch { return false }
}

type Snapshot = Awaited<ReturnType<typeof folderSnapshot>>
function changes(previous: Snapshot, next: Snapshot) {
  const prior = new Map(previous.files)
  const counts = { added: 0, modified: 0, removed: 0 }
  const files: Array<{ path: string; change: keyof typeof counts }> = []
  const include = (path: string, change: keyof typeof counts) => {
    counts[change]++
    if (files.length < 20) files.push({ path, change })
  }
  for (const [path, signature] of next.files) {
    if (!prior.has(path)) include(path, 'added')
    else if (prior.get(path) !== signature) include(path, 'modified')
    prior.delete(path)
  }
  for (const path of prior.keys()) include(path, 'removed')
  while (JSON.stringify({ counts, files }, null, 2).length > 4000) files.pop()
  return { counts, files }
}

export async function tickFolderWatches(deps: Pick<PollDeps, 'db' | 'emit'>, now: number, scan = folderSnapshot): Promise<void> {
  for (const candidate of listRoutines()) {
    if (!candidate.enabled || candidate.trigger?.type !== 'folder_watch') continue
    const r = getRoutine(candidate.id)
    if (!r?.enabled || r.trigger?.type !== 'folder_watch') continue
    const t = r.trigger
    if (nextPollAt(r.last_poll ?? null, r.created_at, t.intervalMin) > now ||
        !claimRoutinePoll(r.id, r.last_poll ?? null, now)) continue
    const revision = getSetting('trigger.revision.' + r.id, 0)
    const key = 'trigger.folder.' + r.id
    const signal = folderSignal(r.agent_id)
    const current = () => {
      const row = getRoutine(r.id)
      return row?.enabled && row.last_poll === now && JSON.stringify(row.trigger) === JSON.stringify(t) &&
        getSetting('trigger.revision.' + r.id, 0) === revision ? row : null
    }
    let next: Snapshot
    try {
      bindFolderWatch(r.agent_id, t, true)
      next = await scan(t, signal)
      if (signal.aborted || !current()) continue
      bindFolderWatch(r.agent_id, t, true)
      if (t.identity !== next.identity) throw new Error('Watch root changed')
    } catch {
      if (signal.aborted || !current()) continue
      const notice = deliveryTransaction(deps.db, () => {
        const failKey = 'trigger.fail.' + r.id
        const n = getSetting<number>(failKey, 0) + 1
        savePollState(failKey, n)
        // Keep the last complete snapshot until the next successful check.
        if (n < 5 && currentFolderWatch(r.agent_id, r.id, t, revision)) return
        updateRoutine(r.id, { enabled: 0, paused_for_away: 0 })
        const message = ui(UI.triggerFolderPaused, { title: r.title })
        return appendEntry({ agentId: r.agent_id, kind: 'notice', role: 'system',
          content: formatUi(message, uiLanguage()), meta: { ui: message } })
      })
      if (notice) deps.emit({ type: 'entries', agentId: r.agent_id, entries: [notice] })
      continue
    }
    deliveryTransaction(deps.db, () => {
      const row = current()
      if (!row || signal.aborted) return
      const previous = getSetting<Snapshot | null>(key, null)
      if (previous?.identity === next.identity) {
        const data = changes(previous, next)
        if (data.files.length && !enqueueRoutineRun(deps.db, row, now, {
          source: 'folder_watch', kind: 'filesChanged', title: triggerEventTitle('filesChanged'), data, at: now
        })) throw new Error('Folder event could not be queued')
        if (!data.files.length) {
          if (getSetting('trigger.fail.' + r.id, 0)) savePollState('trigger.fail.' + r.id, 0)
          return
        }
      }
      savePollState('trigger.fail.' + r.id, 0)
      savePollState(key, next)
    })
  }
}
