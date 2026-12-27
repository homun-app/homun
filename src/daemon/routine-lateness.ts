// When a scheduled run counts as late, when a missed one is better skipped,
// and how both are told to the model and to the person.
//
// The 15 and 30 minute windows, and the instruction for the model, follow
// Rakazo (packages/adapters/src/routines/routine-lateness.ts and
// runs/assembly/run-routines.ts, Apache 2.0: see THIRD_PARTY_NOTICES.md).
import { nextScheduleRun, routineTimeZone } from './triggers'
import { tzParts } from './tz'
import { formatHHMM } from '../main/agent/current-time'
import type { Routine } from '../main/store/db'

const MINUTE = 60_000
/** From here on, what the instructions say about the time of day may no longer hold. */
export const LATE_RUN_MS = 15 * MINUTE
const NEAR_NEXT_MS = 30 * MINUTE

type Timed = Parameters<typeof nextScheduleRun>[0]

/**
 * New routines recover missed times. The ones created before this rule have
 * no mark and keep the behaviour they had.
 */
export function catchesUp(r: Pick<Routine, 'trigger' | 'catch_up_since'>): boolean {
  return r.catch_up_since != null && (!r.trigger || r.trigger.type === 'schedule')
}

/** Times before this one are not owed: already handled, or the routine was paused or set differently. */
export function owedSince(r: Pick<Routine, 'last_run' | 'created_at' | 'catch_up_since'>): number {
  return Math.max(r.last_run ?? r.created_at, r.catch_up_since ?? 0)
}

/** The most recent scheduled time after `since` and not after `now`. */
export function lastScheduleRun(r: Timed, since: number, now: number): number | null {
  // Look back over growing windows, so a frequent routine never replays a long absence.
  let from = now
  let due: number | null = null
  for (let back = MINUTE; due === null && from > since; back *= 2) {
    from = Math.max(since, now - back)
    const next = nextScheduleRun(r, from)
    if (next !== null && next <= now) due = next
  }
  if (due === null) return null
  const following = nextScheduleRun(r, due)
  if (following === null || following > now) return due
  // Several times in the window: find the instant after which none is left.
  let low = due
  let high = now
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2)
    const next = nextScheduleRun(r, middle)
    if (next !== null && next <= now) low = middle
    else high = middle
  }
  return nextScheduleRun(r, low)
}

/** The next time, when it is so close that a late run would only repeat it. */
export function nextInsteadOfLate(r: Timed, due: number, now: number): number | null {
  if (now - due < LATE_RUN_MS) return null
  const next = nextScheduleRun(r, now)
  return next !== null && next - now <= Math.min(NEAR_NEXT_MS, (next - due) / 2) ? next : null
}

/** «09:00», with the day in front when it is not the day of `now`. */
export function whenLabel(at: number, now: number, timezone: string | undefined, lang: 'it' | 'en'): string {
  const timeZone = routineTimeZone(timezone)
  const time = formatHHMM(at, timeZone)
  const [a, b] = [tzParts(at, timeZone), tzParts(now, timeZone)]
  if (a.year === b.year && a.month === b.month && a.day === b.day) return time
  return new Intl.DateTimeFormat(lang, { timeZone, weekday: 'short', day: 'numeric', month: 'short' }).format(at) + ', ' + time
}

/**
 * Tells the model that the run is late. No calendar date here: the opening is
 * also read for the date the person asked about.
 */
export function lateRunInstruction(due: number, started: number, timezone?: string): string {
  const zone = routineTimeZone(timezone)
  const minutes = Math.floor((started - due) / MINUTE)
  const [days, hours] = [Math.floor(minutes / 1440), Math.floor(minutes / 60) % 24]
  const delay = [days && `${days} d`, hours && `${hours} h`, minutes % 60 && `${minutes % 60} min`].filter(Boolean).join(' ')
  return `[This recurring run started late: due at ${formatHHMM(due, zone)}, started at ${formatHHMM(started, zone)} (${zone}), ${delay} after its time. ` +
    'Adapt anything that depends on the time of day, skip steps that no longer make sense, and say briefly in the report that it is late.]'
}
