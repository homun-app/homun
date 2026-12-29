// The days of a week side by side, each with what starts in it. It only draws: who uses it says which days and what.
import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { Text } from './text'

/** `tight`: with more than five days the columns are narrower, and the words keep the room. */
export function WeekBoard({ children, testId }: { children: ReactNode; testId?: string }): ReactNode {
  return <div className="flex divide-x divide-border overflow-x-auto rounded-field border border-border" data-testid={testId}>{children}</div>
}

export function WeekDay({ name, label, today, tight, children }: { name: string; label: string; today?: boolean; tight?: boolean; children: ReactNode }): ReactNode {
  return (
    <section aria-label={label} className={cn('flex min-h-48 min-w-22 flex-1 flex-col gap-nav-inset py-nav-inset', tight ? 'px-1' : 'px-nav-inset')}>
      <Text size="small" tone={today ? 'normal' : 'muted'} weight={today ? 'medium' : undefined} className={cn(tight && 'px-2')}>{name}</Text>
      {children}
    </section>
  )
}

export function WeekStart({ when, hint, tight, onClick, children }: { when: string; hint: string; tight?: boolean; onClick(): void; children: ReactNode }): ReactNode {
  return (
    <button type="button" title={hint} onClick={onClick}
      className={cn('cursor-pointer rounded-badge bg-(--bubble-user) py-label-gap text-left text-caption outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring', tight ? 'px-2' : 'px-nav-inset')}>
      <span className="block text-muted-foreground">{when}</span>
      <span className="block wrap-anywhere">{children}</span>
    </button>
  )
}
