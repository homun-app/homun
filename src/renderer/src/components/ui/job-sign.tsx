// How a job stands, as one small sign: each state has a shape of its own, so the colour is never alone.
// Mockups approved on 29 December 2026. The same signs in the columns, in the Library and in the log.
import type { ReactNode } from 'react'
import { useLingui } from '@lingui/react/macro'
import { cn } from '../../lib/utils'

export type JobState = 'waiting' | 'running' | 'done' | 'failed' | 'queued' | 'cancelled' | 'alone' | 'unsure'

const TONE: Record<JobState, string> = {
  waiting: 'text-waiting', unsure: 'text-waiting', running: 'text-primary', failed: 'text-destructive',
  done: 'text-muted-foreground/70', queued: 'text-muted-foreground/70', cancelled: 'text-muted-foreground/70', alone: 'text-muted-foreground/70'
}

const ring = <circle cx="8" cy="8" r="6.25" />
const SHAPE: Record<JobState, ReactNode> = {
  waiting: <>{ring}<path d="M8 4.2a3.8 3.8 0 0 1 0 7.600z" fill="currentColor" stroke="none" /></>,
  running: <><circle cx="8" cy="8" r="6.25" className="stroke-input" /><path d="M8 1.750A6.250 6.250 0 0 1 14.250 8" /></>,
  done: <><circle cx="8" cy="8" r="6.5" fill="currentColor" stroke="none" /><path d="m5.200 8.200 2 2 3.600-4" className="stroke-background" /></>,
  failed: <>{ring}<path d="m6 6 4 4M10 6l-4 4" /></>,
  queued: <circle cx="8" cy="8" r="6.25" strokeDasharray="2.4 2.2" />,
  cancelled: <>{ring}<path d="M5.500 8h5" /></>,
  alone: <>{ring}<path d="M5 8h5.500M8.300 5.800 10.500 8l-2.200 2.200" /></>,
  unsure: <path d="M8 2.300 14.300 13.300H1.700zM8 6.500v3M8 11.400h.01" />
}

/** The sign of a state, 16 by the height of a line. `label` says it to who listens, when the row does not already. */
export function JobSign({ sign, label, className }: { sign: JobState; label?: string; className?: string }): ReactNode {
  const names = useSignNames()
  return (
    <span role="img" aria-label={label ?? names[sign]} title={label ?? names[sign]} data-sign={sign} className={cn('grid h-5 w-4 shrink-0 place-items-center', TONE[sign], className)}>
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={cn('size-4', sign === 'running' && 'job-sign-turn')}>{SHAPE[sign]}</svg>
    </span>
  )
}

export function useSignNames(): Record<JobState, string> {
  const { t } = useLingui()
  return { waiting: t`Aspetta te`, running: t`In corso`, done: t`Finito`, failed: t`Non riuscito`, queued: t`In coda`, cancelled: t`Annullato`, alone: t`Da solo, con un tuo permesso`, unsure: t`Esito da verificare` }
}
