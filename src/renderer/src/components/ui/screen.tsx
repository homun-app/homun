import { Trans } from '@lingui/react/macro'
import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { Card } from './card'
import { Row } from './row'
import { Tag } from './tag'
import { Text } from './text'

export function ScreenFrame({ control, children, className, testId, ...rest }: {
  control?: boolean
  children: ReactNode
  className?: string
  testId?: string
} & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <Card {...rest} padding="none" testId={testId}
      className={cn('relative shrink-0 overflow-hidden rounded-menu', control && 'border-primary ring-1 ring-primary', className)}>
      {children}
    </Card>
  )
}

export function ScreenBar({ state, label, children }: {
  state: 'live' | 'control' | 'request' | 'last'
  label: ReactNode
  children: ReactNode
}) {
  return (
    <Row gap="tight" className={cn('border-t p-2 pl-btn-inset', state === 'request' && 'bg-(--bubble-user)')}>
      {state === 'live' && <span aria-hidden="true" className="size-btn-gap shrink-0 rounded-full bg-primary" />}
      <Text as="span" tone={state === 'control' ? 'primary' : state === 'request' ? 'normal' : 'muted'}
        truncate={state !== 'request'} className="flex-1" role="status">{label}</Text>
      <Row gap="none" className="shrink-0 gap-1">{children}</Row>
    </Row>
  )
}

export function ScreenSpinner() {
  return <span aria-hidden="true" className="size-row-pad rounded-full border-2 border-input border-t-primary motion-safe:animate-spin" />
}

export function ScreenPlace({ title, description, loading, children }: {
  title: ReactNode
  description?: ReactNode
  loading?: boolean
  children?: ReactNode
}) {
  return (
    <Card padding="none" className="flex min-h-50 shrink-0 flex-col items-center justify-center gap-nav-inset rounded-menu border-dashed p-5 text-center">
      <Text weight="medium" role="status" className="wrap-anywhere">{title}</Text>
      {description && <Text tone="muted" size="small">{description}</Text>}
      {loading && <ScreenSpinner />}
      {children}
    </Card>
  )
}

export function ScreenStill({ src }: { src: string }) {
  return (
    <div className="relative">
      <img src={src} alt="" className="block aspect-48/29 w-full object-contain opacity-35 grayscale" />
      <Tag className="absolute bottom-3 left-3 h-chip rounded-button border bg-popover px-choice-pad">
        <Trans>Ultima immagine</Trans>
      </Tag>
    </div>
  )
}
