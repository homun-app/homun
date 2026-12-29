// The pieces of the left column, on the mockups approved on 29 December 2026: sections 14 px apart with
// rows 2 px apart, the row while its name is being written, the word that acts at the end of a row,
// and the dark bar of what can still be undone.
import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'

/** One group of rows. With `first` nothing stands above it. */
export function SideSection({ first, className, children, ...rest }: React.ComponentProps<'div'> & { first?: boolean }): ReactNode {
  return <div className={cn('flex shrink-0 flex-col gap-hair', !first && 'pt-side-group', className)} {...rest}>{children}</div>
}

/** The row while its name is being written: the field takes it all. With `title` it stands where the title of a section will be. */
export function SideEdit({ title, children }: { title?: boolean; children: ReactNode }): ReactNode {
  return <span className={cn('flex min-w-0 items-center gap-nav-inset px-row-inset text-body', title ? 'mt-side-group h-control shrink-0' : 'h-full flex-1 rounded-control bg-sidebar-hover')}>{children}</span>
}

/** The word that acts at the end of a row: it shows with the pointer or the keyboard, or always with `shown`. */
export function SideAction({ shown, className, children, ...rest }: React.ComponentProps<'button'> & { shown?: boolean }): ReactNode {
  return (
    <button type="button" className={cn('h-full shrink-0 rounded-control px-row-inset text-small text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50',
      !shown && 'opacity-0 focus-visible:opacity-100 group-hover:opacity-100', className)} {...rest}>{children}</button>
  )
}

/** What was just removed, and the way back while there is time. It stands above the foot of the column and covers nothing. */
export function SideUndo({ text, action, onAction, testId }: { text: string; action: string; onAction(): void; testId?: string }): ReactNode {
  return (
    <div role="status" data-testid={testId} className="mx-2 mb-2 flex h-field shrink-0 items-center rounded-button bg-foreground pl-row-gap pr-label-gap text-body text-background">
      <span className="min-w-0 flex-1 truncate" title={text}>{text}</span>
      <button type="button" className="shrink-0 rounded-badge px-nav-inset py-1 font-medium transition-colors hover:bg-background/15" onClick={onAction}>{action}</button>
    </div>
  )
}
