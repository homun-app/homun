import type { ComponentProps } from 'react'
import { cn } from '../../lib/utils'

/** In-panel search strip with a single set of navigation and close actions. */
export function FloatingSearch({ className, ...props }: ComponentProps<'div'>) {
  return <div {...props} role="search" className={cn(
    'absolute right-4 top-16 z-20 flex max-w-[calc(100%-2rem)] items-center gap-1 rounded-menu border border-input bg-popover p-menu-pad shadow-menu',
    '[&_input::-webkit-search-cancel-button]:hidden',
    className
  )} />
}
