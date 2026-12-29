import { useLingui } from '@lingui/react/macro'
import { describeTrigger } from '../../../shared/cron-human'
import type { RoutineInfo } from '../../../shared/types'
import { formatDate, formatTime } from './i18n'
import { capital } from './use-when'

/** What the pages say of a routine: when it starts, when it is next, and what went wrong with its checks. */
export function useRoutineWords(): {
  every(r: RoutineInfo): string
  next(r: RoutineInfo, bot: string): string | null
  /** only the day of the next time, for a row that has already said the hour */
  nextDay(at: number): string
  trouble(r: RoutineInfo): string | null
} {
  const { t, i18n } = useLingui()
  return {
    every: (r) => capital(describeTrigger(r.trigger ?? null, r.schedule, i18n.locale === 'en' ? 'en' : 'it')),
    next: (r, bot) => {
      if (!r.enabled) return r.paused_for_away ? t`Quando torni` : t`In pausa`
      if (r.waitingForBot) return t`Quando ${bot} finisce`
      if (!r.next_run) return r.trigger ? t`Quando succede` : null
      const day = new Date(r.next_run).toDateString(), time = formatTime(r.next_run)
      if (day === new Date().toDateString()) return t`Oggi alle ${time}`
      if (day === new Date(Date.now() + 86_400_000).toDateString()) return t`Domani alle ${time}`
      return t`${formatDate(r.next_run, { weekday: 'long', day: 'numeric', month: 'long' })} alle ${time}`
    },
    nextDay: (at) => {
      const day = new Date(at).toDateString()
      if (day === new Date().toDateString()) return t`oggi`
      if (day === new Date(Date.now() + 86_400_000).toDateString()) return t`domani`
      const date = formatDate(at, { day: 'numeric', month: 'long' })
      return t`il ${date}`
    },
    trouble: (r) => {
      if (r.priceIssues) return t`Ultima lettura con dati mancanti, discordanti o oltre il limite. Verifica il listino.`
      if (!r.pollFailures) return null
      return r.trigger?.type === 'folder_watch' ? t`Controllo non riuscito. Verifica la cartella e i permessi del bot.`
        : r.pollFailures >= 5 ? t`5 chiamate fallite. Controlla il connettore prima di riattivare la routine.` : t`L’ultimo controllo non è riuscito.`
    }
  }
}
