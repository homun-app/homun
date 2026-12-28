// The writing field, the same in a chat and in a team (mockups approved on 27 December 2026):
// the text has the whole first line for itself, under it one quiet row of commands. What a chat
// and a team put in that row differs, the pieces are these.
import * as React from 'react'
import { useLingui } from '@lingui/react/macro'
import { cn } from '../../lib/utils'
import { Button } from './button'
import { ArrowUp, ChevronDown, File, Square, X } from './glyphs'
import { Icon } from './icon'

/** The surface. `top` is what stays attached above the text, the attachments; `request` is what waits for you. */
export function ComposerFrame({ request, top, children, onSend, className, ...props }: Omit<React.ComponentProps<'form'>, 'onSubmit'> & {
  request?: React.ReactNode
  top?: React.ReactNode
  onSend(): void
}): React.ReactNode {
  return (
    <div className={cn('rounded-composer border border-input bg-popover shadow-soft transition-colors focus-within:border-muted-foreground', className)}>
      {/* outside the form: nothing in a request may ever send the message */}
      {request}
      <form
        {...props}
        className="relative"
        onSubmit={(e) => {
          e.preventDefault()
          // Enter in the search of the model panel, or in a form of its own, never sends the message
          if (e.target === e.currentTarget && !e.currentTarget.querySelector('[data-slot="model-select-popover"]')) onSend()
        }}
      >
        {top && <div className="flex flex-col gap-2 px-3 pt-3 empty:hidden">{top}</div>}
        {children}
      </form>
    </div>
  )
}

/**
 * What an agent waits for: one row, who and what on the left, the answers on the right. `children` is what must be
 * read before answering (a command, a file): it goes under the row, but it is read and reached before the answers.
 */
export function ComposerRequest({ portrait, title, step, actions, children, testId }: {
  portrait: React.ReactNode
  title: React.ReactNode
  /** «1 di 3», with its arrows */
  step?: React.ReactNode
  actions: React.ReactNode
  children?: React.ReactNode
  testId?: string
}): React.ReactNode {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-border py-nav-inset pr-3 pl-card-inset text-body" data-testid={testId}>
      {portrait}
      <p className="min-w-0 flex-[1_1_180px] wrap-anywhere">{title}</p>
      <div className="scroll-thin order-1 flex max-h-60 w-full flex-col gap-2 overflow-y-auto pb-1 empty:hidden">{children}</div>
      {step}
      {actions}
    </div>
  )
}

/** The text: it grows with what is written up to eight lines, then it scrolls. */
export function ComposerField({ className, ...props }: React.ComponentProps<'textarea'>): React.ReactNode {
  return (
    <textarea
      rows={1}
      {...props}
      className={cn('scroll-thin block max-h-49 min-h-10.5 w-full resize-none bg-transparent px-card-inset pt-btn-inset pb-label-gap text-chat outline-none field-sizing-content placeholder:text-muted-foreground', className)}
    />
  )
}

/** The row of commands; `end` holds what sits on the right. */
export function ComposerBar({ children, end }: { children: React.ReactNode; end: React.ReactNode }): React.ReactNode {
  return (
    <div className="flex items-center gap-1 px-2 pt-1 pb-2">
      {children}
      <span className="min-w-0 flex-1" />
      {end}
    </div>
  )
}

/** A choice in the row: who, how free, which model. It opens a menu, so it carries the small arrow. */
export function ComposerPill({ children, className, ...props }: Omit<React.ComponentProps<typeof Button>, 'icon' | 'variant' | 'size'>): React.ReactNode {
  return (
    <Button
      {...props}
      variant="ghost"
      size="sm"
      className={cn('min-w-0 shrink gap-label-gap rounded-field px-nav-inset text-small text-muted-foreground hover:text-foreground aria-expanded:bg-secondary @max-[540px]:px-2 [&_svg]:size-4', className)}
    >
      {children}
      <Icon icon={ChevronDown} className="opacity-70" />
    </Button>
  )
}

/** The words of a pill. In a narrow field `first` (who, which model) goes last, the rest goes before. */
export function PillText({ children, first, waiting }: { children: React.ReactNode; first?: boolean; waiting?: boolean }): React.ReactNode {
  return <span className={cn('truncate', first ? 'max-w-44 text-foreground @max-[410px]:hidden' : !waiting && '@max-[540px]:hidden', waiting && 'text-waiting')}>{children}</span>
}

/** Send: grey until there is something to send. */
export function ComposerSend(props: Omit<React.ComponentProps<'button'>, 'type' | 'children'> & { 'aria-label': string; 'data-testid'?: string }): React.ReactNode {
  return (
    <Button {...props} type="submit" size="sm" icon
      className="ml-1 rounded-full disabled:border-transparent disabled:bg-border disabled:text-muted-foreground disabled:opacity-100">
      <Icon icon={ArrowUp} />
    </Button>
  )
}

/** Stop takes the place of Send while the bot works. */
export function ComposerStop({ onClick }: { onClick(): void }): React.ReactNode {
  const { t } = useLingui()
  return (
    <Button size="sm" icon aria-label={t`Ferma`} title={t`Ferma`} onClick={onClick}
      className="ml-1 rounded-full border-foreground bg-foreground text-background hover:bg-foreground/85">
      <Icon icon={Square} />
    </Button>
  )
}

/** The writing field on one line, for the chat with one agent in the right column. `end` holds the ring and Stop. */
export function ComposerLine({ onSend, end, send, ...field }: Omit<React.ComponentProps<'textarea'>, 'rows' | 'onKeyDown'> & {
  onSend(): void
  end?: React.ReactNode
  send: { label: string; disabled: boolean; testId?: string }
}): React.ReactNode {
  return (
    <ComposerFrame onSend={onSend}>
      <div className="flex items-end gap-1 py-label-gap pr-btn-gap">
        <textarea
          rows={1}
          {...field}
          className="scroll-thin block max-h-49 min-h-8 min-w-0 flex-1 resize-none bg-transparent py-1 pl-4 pr-1 text-chat outline-none field-sizing-content placeholder:text-muted-foreground"
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
            e.preventDefault()
            onSend()
          }}
        />
        {end}
        <ComposerSend aria-label={send.label} title={send.label} disabled={send.disabled} data-testid={send.testId} />
      </div>
    </ComposerFrame>
  )
}

/** One attachment above the text: what it is, and the way to take it off. */
export function ComposerAttachment({ name, detail, image, disabled, onRemove }: {
  name: string
  detail: React.ReactNode
  /** the picture itself, as a data URL */
  image?: string
  disabled?: boolean
  onRemove(): void
}): React.ReactNode {
  const { t } = useLingui()
  return (
    <span className="flex h-12 max-w-full min-w-0 items-center gap-nav-inset rounded-menu border border-border bg-muted pr-label-gap pl-3 text-small">
      {image ? <img alt="" className="size-8 shrink-0 rounded-control object-cover" src={image} />
        : <span className="text-muted-foreground"><Icon icon={File} /></span>}
      <span className="min-w-0">
        <span className="block max-w-48 truncate" title={name}>{name}</span>
        <span className="block text-muted-foreground">{detail}</span>
      </span>
      <Button variant="ghost" size="sm" icon disabled={disabled} aria-label={t`Togli ${name}`} onClick={onRemove}><Icon icon={X} /></Button>
    </span>
  )
}

/** How full the conversation is. Without a known capacity only a dot: no invented percentage. */
export function ContextRing({ percent }: { percent?: number }): React.ReactNode {
  return (
    <svg viewBox="0 0 20 20" fill="none" strokeWidth="2.5" aria-hidden="true" className={cn('-rotate-90', percent !== undefined && percent >= CONTEXT_FULL && 'text-waiting')}>
      <circle cx="10" cy="10" r="7.5" className="stroke-input" />
      {percent === undefined ? <circle cx="10" cy="10" r="2" fill="currentColor" />
        : <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeLinecap="round" pathLength={100} strokeDasharray={`${percent} 100`} />}
    </svg>
  )
}

/** From here on the ring turns amber: the space is about to end. */
export const CONTEXT_FULL = 85
