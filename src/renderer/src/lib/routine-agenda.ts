import type { RoutineInfo } from '../../../shared/types'
// Pure time calculations used by the scheduler. No timer, store or RPC.
import { nextScheduleRun } from '../../../daemon/triggers'

export interface Occurrence { routine: RoutineInfo; at: number | null; more?: boolean }

export function dayStart(now: number, offset = 0): number {
  const d = new Date(now)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset).getTime()
}

export function isCheck(r: RoutineInfo): boolean {
  return r.trigger?.type === 'folder_watch' || r.trigger?.type === 'connector_poll'
}

export function agenda(visible: RoutineInfo[], now: number, day: number | null): Occurrence[] {
  const out: Occurrence[] = []
  const end = day === null ? 0 : dayStart(day, 1)
  for (const routine of visible) {
    const next = routine.enabled && !routine.paused_for_away ? routine.next_run ?? null : null
    if (day === null) {
      out.push({ routine, at: next })
      continue
    }
    if (next === null || next >= end) continue
    // A check can produce zero or many events. Only its next known time is reliable.
    if (isCheck(routine)) {
      if (next >= day) out.push({ routine, at: next })
      continue
    }
    if (routine.trigger && routine.trigger.type !== 'schedule') continue
    const start = Math.max(day, now)
    let at = next >= start ? next : nextScheduleRun(routine, start - 1)
    // Keep dense schedules bounded, especially six-field cron expressions.
    // Keep an entire day of hourly and half-hourly slots visible.
    let limit = 48
    for (let count = 0; at !== null && at >= start && at < end; count++) {
      const row: Occurrence = { routine, at }
      out.push(row)
      const following = nextScheduleRun(routine, at)
      if (following === null || following <= at || following >= end) break
      if (count === 0 && following - at < 15 * 60_000) limit = 12
      if (count + 1 === limit) { row.more = true; break }
      at = following
    }
  }
  return out.sort((a, b) => Number(!a.routine.enabled) - Number(!b.routine.enabled)
    || (a.at ?? Infinity) - (b.at ?? Infinity)
    || a.routine.title.localeCompare(b.routine.title) || a.routine.id - b.routine.id)
}
