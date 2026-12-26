// A routine that keeps failing for a reason only the person can fix is paused
// and says why. A Mac that is offline or a busy provider passes on its own:
// those failures never pause anything.
import type { DatabaseSync } from 'node:sqlite'
import type { Job } from '../main/store/jobs'
import { appendEntry, getRoutine, getSetting, setSetting, updateRoutine } from '../main/store/db'
import { deliveryTransaction } from '../main/store/delivery'
import { routineFailReason } from '../main/store/routine-runs'
import { formatUi, ui, UI, uiLanguage } from '../main/ui-language'
import type { SandbotEvent } from '../shared/types'

/** Occurrences in a row, each already retried by the queue. */
export const ROUTINE_FAILURES_BEFORE_PAUSE = 5

const TRANSIENT = new Set(['rate-limit', 'not-responding', 'cancelled'])

export function pauseFailingRoutine(db: DatabaseSync, job: Job, emit: (e: SandbotEvent) => void, now: number): void {
  const id = job.payload.routineId
  if (job.kind !== 'routine-run' || typeof id !== 'number') return
  const entry = deliveryTransaction(db, () => {
    const routine = getRoutine(id)
    if (!routine?.enabled || routine.agent_id !== job.agent_id) return
    // Failures before the last pause do not count again after a restart by hand
    const key = 'trigger.failedUntil.' + id
    const last = db.prepare(`SELECT status, last_error FROM jobs
      WHERE kind='routine-run' AND status IN ('done','failed') AND id > ? AND agent_id=? AND json_extract(payload_json,'$.routineId')=?
      ORDER BY id DESC LIMIT ?`).all(getSetting<number>(key, 0), job.agent_id, id, ROUTINE_FAILURES_BEFORE_PAUSE)
    if (last.length < ROUTINE_FAILURES_BEFORE_PAUSE) return
    const reasons = last.map(row => row.status === 'failed' ? reasonOf(String(row.last_error ?? '')) : 'cancelled')
    if (reasons.some(reason => TRANSIENT.has(reason))) return
    updateRoutine(id, { enabled: 0 })
    setSetting(key, job.id)
    const text = ui(UI.routinePausedFailing, { title: routine.title, credit: reasons[0] === 'credit' ? 'yes' : 'no' })
    return appendEntry({ agentId: job.agent_id, kind: 'notice', role: 'system', content: formatUi(text, uiLanguage()), meta: { ui: text } })
  })
  if (!entry) return
  emit({ type: 'entries', agentId: job.agent_id, entries: [entry] })
  emit({ type: 'agent-notify', agentId: job.agent_id, kind: 'needs-input', preview: entry.content, at: now })
}

/** The queue keeps either a reason code or the raw text of the error. */
const reasonOf = (error: string): string => TRANSIENT.has(error) ? error : routineFailReason(new Error(error))
