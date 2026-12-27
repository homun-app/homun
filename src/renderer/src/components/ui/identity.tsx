// Identity: who a page is about, at its top (the page of a bot and of a team in Settings): the mark,
// the name, one sentence and the button that changes its look.
import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { Text } from './text'

export function Identity({ mark, name, detail, action, compact }: {
  mark: ReactNode
  name: ReactNode
  detail?: ReactNode
  action?: ReactNode
  /** a smaller mark (a team): lighter name, smaller sentence */
  compact?: boolean
}): ReactNode {
  return (
    <div className={cn('flex flex-wrap items-center', compact ? 'gap-btn-inset' : 'gap-card-inset')}>
      {mark}
      <div className="min-w-0 flex-1">
        <Text size="title" weight={compact ? 'medium' : 'semibold'} shrink={false} className="wrap-break-word">{name}</Text>
        {detail && <p className={cn('text-muted-foreground', compact ? 'text-small' : 'text-chat')}>{detail}</p>}
      </div>
      {action}
    </div>
  )
}
