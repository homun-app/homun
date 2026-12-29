import { useLingui } from '@lingui/react/macro'
import { formatDate, formatTime } from './i18n'

/** «adesso», the time today, «ieri», then the day. */
export function useWhen(): (at: number) => string {
  const { t } = useLingui()
  return (at) => {
    const day = (n: number): string => new Date(n).toDateString()
    const now = Date.now()
    if (now - at < 60_000) return t`adesso`
    if (day(at) === day(now)) return formatTime(at)
    return day(at) === day(now - 86_400_000) ? t`ieri` : formatDate(at, { day: 'numeric', month: 'short' })
  }
}

export const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)
