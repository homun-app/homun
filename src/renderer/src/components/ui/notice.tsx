import { isValidElement, type ReactNode } from 'react'
import { Plural } from '@lingui/react/macro'
import { CircleAlert, Info, TriangleAlert } from 'lucide-react'
import { cn } from '../../lib/utils'
import { Icon } from './icon'
import { Text } from './text'

export type NoticeSize = 'small' | 'body'
export type NoticeWeight = 'normal' | 'medium' | 'semibold'

/** Il colore del testo e dell'icona, per tono: il neutral è il grigio delle righe di sistema. */
const TONE = {
  neutral: 'text-muted-foreground',
  warning: 'text-waiting',
  destructive: 'text-destructive'
} as const
const WEIGHT: Record<NoticeWeight, string> = { normal: '', medium: 'font-medium', semibold: 'font-semibold' }

export function Notice({ icon, children, description, repeat, action, tone = 'neutral', fill, size = 'small', weight = 'normal', testId, className }: {
  icon?: ReactNode
  /** il testo dell'avviso: va a capo, non tronca */
  children: ReactNode
  description?: ReactNode
  repeat?: number
  /** l'azione a destra (per esempio il bottone «Riprova») */
  action?: ReactNode
  tone?: keyof typeof TONE
  fill?: boolean
  /** la taglia del testo: small (il default) · body */
  size?: NoticeSize
  /** il peso del testo: 400 (il default) · 500 · 600 */
  weight?: NoticeWeight
  testId?: string
  className?: string
}): ReactNode {
  // Chat conveys severity through the icon while keeping the message neutral.
  const sign = tone === 'neutral' && isValidElement(icon)
    ? icon.type === CircleAlert ? 'destructive' : icon.type === TriangleAlert ? 'warning' : 'neutral'
    : tone
  const soft = fill ?? (sign !== tone || description !== undefined)
  const alert = soft && sign !== 'neutral'
  const mark = icon ?? (alert ? <Icon icon={sign === 'warning' ? TriangleAlert : Info} /> : null)
  const count = repeat !== undefined && (
    <span className="shrink-0 whitespace-nowrap">
      {' '}<Plural value={repeat} one="· 1 volta" other="· # volte" />
    </span>
  )
  const symbol = mark && (
    <span className={cn('grid size-icon shrink-0 place-items-center [&>svg]:size-icon', soft && TONE[sign])}>
      {mark}
    </span>
  )
  return (
    <div
      data-notice
      data-testid={testId}
      role={alert ? 'alert' : undefined}
      className={cn(
        'flex w-full min-w-0 items-center wrap-anywhere',
        soft
          ? 'flex-wrap gap-btn-inset rounded-menu bg-muted px-4 py-btn-inset text-chat text-foreground'
          : ['min-h-control gap-nav-inset', size === 'body' ? 'text-body' : 'text-small', TONE[tone]],
        WEIGHT[weight],
        className
      )}
    >
      {soft ? (
        <div className="flex min-w-0 grow basis-44 items-center gap-btn-inset">
          {symbol}
          <div className="min-w-0 flex-1">
            {children}{count}
            {description && <Text as="div" size="small" tone="muted">{' '}{description}</Text>}
          </div>
        </div>
      ) : (
        <>
          {symbol}
          <span className="min-w-0 flex-1">{children}</span>
          {count}
        </>
      )}
      {action && (
        <span className="ml-auto flex max-w-full flex-wrap items-center gap-btn-inset">
          {action}
        </span>
      )}
    </div>
  )
}
