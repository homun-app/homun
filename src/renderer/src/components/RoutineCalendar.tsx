import { useLingui } from '@lingui/react/macro'
import type { RoutineInfo } from '../../../shared/types'
import { formatDate, formatTime } from '../lib/i18n'
import { agenda, dayStart, isCheck } from '../lib/routine-agenda'
import { WeekBoard, WeekDay, WeekStart } from './ui/week-board'

/** Seven days, each with what starts in it. Saturday and Sunday appear only when they have something. */
export function RoutineCalendar({ rows, now, week, onOpen }: { rows: RoutineInfo[]; now: number; week: number; onOpen(id: number): void }) {
  const { t } = useLingui()
  const days = Array.from({ length: 7 }, (_, i) => dayStart(now, week * 7 + i)).map((day) => {
    const starts = new Map<number, { routine: RoutineInfo; at: number; times: number; more: boolean }>()
    for (const { routine, at, more } of agenda(rows, now, day)) {
      if (at === null) continue
      const known = starts.get(routine.id)
      starts.set(routine.id, { routine, at: known?.at ?? at, times: (known?.times ?? 0) + 1, more: !!more || !!known?.more })
    }
    return { day, starts: [...starts.values()] }
  }).filter(({ day, starts }) => starts.length > 0 || ![0, 6].includes(new Date(day).getDay()))
  // with the weekend in view the columns are narrower: the words keep the room
  const tight = days.length > 5
  return (
    <WeekBoard testId="routine-week">
      {days.map(({ day, starts }) => (
        <WeekDay key={day} label={formatDate(day, { dateStyle: 'full' })} name={formatDate(day, { weekday: 'short', day: 'numeric' })} today={day === dayStart(now, 0)} tight={tight}>
          {starts.map(({ routine: r, at, times, more }) => (
            <WeekStart key={r.id} tight={tight} hint={t`Apri ${r.title} nell’elenco`} onClick={() => onOpen(r.id)}
              when={formatTime(at, { hour: 'numeric', minute: '2-digit' }) + (more ? t` e più volte` : times > 1 ? t` e altre ${times - 1}` : isCheck(r) ? t`, controllo` : '')}>
              {r.title}
            </WeekStart>
          ))}
        </WeekDay>
      ))}
    </WeekBoard>
  )
}
