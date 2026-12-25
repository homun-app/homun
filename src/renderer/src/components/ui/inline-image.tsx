import type { ComponentProps } from 'react'
import { cn } from '../../lib/utils'

/** Diagrams require an opaque background even in dark mode. */
export function InlineImage({ diagram, className, ...props }: ComponentProps<'img'> & { diagram?: boolean }) {
  return <img {...props} className={cn('max-w-full rounded-surface', diagram && 'border border-border bg-white', className)} />
}
