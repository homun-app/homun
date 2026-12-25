import type { ComponentPropsWithoutRef } from 'react'
import { cn } from '../../lib/utils'

/** Preserve native form semantics, focus and keyboard activation. */
export function Checkbox({ className, ...props }: Omit<ComponentPropsWithoutRef<'input'>, 'type'>) {
  return <input {...props} type="checkbox" className={cn('accent-primary', className)} />
}
