// The screen of a bot: the picture, always in the shape of the real one (1280 by 960), and one line
// under it. What takes the place of the picture has the same shape, so nothing below ever moves.
import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { Card } from './card'
import { Row } from './row'
import { Text } from './text'

export function ScreenFrame({ control, children, className, testId, ...rest }: {
  control?: boolean
  children: ReactNode
  className?: string
  testId?: string
} & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <Card {...rest} padding="none" testId={testId}
      className={cn('relative shrink-0 overflow-hidden rounded-field', control && 'border-primary ring-1 ring-primary', className)}>
      {children}
    </Card>
  )
}

export function ScreenBar({ state, label, children }: {
  state: 'live' | 'control' | 'request' | 'last'
  label: ReactNode
  children?: ReactNode
}) {
  return (
    <Row gap="none" className="min-h-chip gap-label-gap">
      <span aria-hidden="true" className={cn('size-btn-gap shrink-0 rounded-full', state === 'request' ? 'bg-waiting' : state === 'last' ? 'bg-muted-foreground' : 'bg-primary')} />
      <Text as="span" weight={state === 'control' ? 'medium' : undefined} tone={state === 'control' ? 'normal' : state === 'request' ? 'waiting' : 'muted'}
        truncate={state !== 'request'} className="flex-1" role="status">{label}</Text>
      <Row gap="none" className="shrink-0 gap-label-gap">{children}</Row>
    </Row>
  )
}

export function ScreenSpinner() {
  return <span aria-hidden="true" className="size-4 rounded-full border-2 border-input border-t-primary motion-safe:animate-spin" />
}

export function ScreenPlace({ title, description, loading, testId, children }: {
  title: ReactNode
  description?: ReactNode
  loading?: boolean
  testId?: string
  children?: ReactNode
}) {
  return (
    <Card padding="none" testId={testId} className="flex aspect-4/3 w-full shrink-0 flex-col items-center justify-center gap-nav-inset overflow-hidden rounded-field bg-muted p-5 text-center">
      {loading && <ScreenSpinner />}
      <Text weight="medium" role="status" className="wrap-anywhere">{title}</Text>
      {description && <Text tone="muted" size="small" className="line-clamp-4 wrap-anywhere">{description}</Text>}
      {children}
    </Card>
  )
}

export function ScreenStill({ src }: { src: string }) {
  return <img src={src} alt="" className="block aspect-4/3 w-full object-contain opacity-35 grayscale" />
}
