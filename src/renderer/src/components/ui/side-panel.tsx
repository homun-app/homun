// The pieces of the right column, on the mockups approved on 27 December 2026: a strip of sheets,
// groups that open and close, one row for each bot at work, and the line that brings you back.
import { useRef, type ReactNode, type Ref } from 'react'
import { useLingui } from '@lingui/react/macro'
import { cn } from '../../lib/utils'
import { Button } from './button'
import { ColumnHead } from './column-head'
import { X as Cross } from 'lucide-react'
import { Check, ChevronDown, ChevronLeft, ChevronRight, PictureInPicture2 } from './glyphs'
import { Icon } from './icon'
import { Text } from './text'

/** The column itself: one line of tabs and commands on top, the rest below. */
export function PanelColumn({ ref, label, overlay, width, head, children, testId }: {
  ref?: Ref<HTMLElement>
  label: string
  /** it lies over the chat instead of standing beside it */
  overlay: boolean
  width: number
  head: ReactNode
  children: ReactNode
  testId?: string
}): ReactNode {
  return (
    <aside ref={ref} aria-label={label} data-testid={testId} style={{ width }}
      className={cn('@container flex flex-col bg-background text-body', overlay ? 'absolute inset-y-0 right-0 z-10 shadow-soft' : 'relative shrink-0 border-l border-border')}>
      <ColumnHead name="pannello" className="gap-1 border-b border-border pl-nav-inset pr-row-inset">{head}</ColumnHead>
      {children}
    </aside>
  )
}

/** The commands at the right end of the first line. */
export function PanelEnd({ children }: { children: ReactNode }): ReactNode {
  return <div className="ml-auto flex shrink-0 gap-1">{children}</div>
}

/** Rows one under the other, with the names of the columns when they need them. */
export function PanelList({ start, end, children }: { start?: ReactNode; end?: ReactNode; children: ReactNode }): ReactNode {
  return (
    <div className="flex flex-col gap-1">
      {start && <Text tone="muted" className="flex px-row-gap pb-1"><span className="flex-1">{start}</span><span>{end}</span></Text>}
      {children}
    </div>
  )
}

/** The small sheet at the start of a row. */
export function PanelThumb({ children }: { children: ReactNode }): ReactNode {
  return <span className="block w-12.5 shrink-0 overflow-hidden rounded-control border border-input">{children}</span>
}

/** A piece with its own margins inside the reading body. */
export function PanelBleed({ children }: { children: ReactNode }): ReactNode {
  return <div className="-mx-5 -mb-5">{children}</div>
}

/** The body of the column: it scrolls, and every group starts on the same line. */
export function PanelBody({ children, testId, reading }: { children: ReactNode; testId?: string; reading?: boolean }): ReactNode {
  return (
    <div data-testid={testId} className={cn('scroll-thin flex min-h-0 flex-1 flex-col gap-card-inset overflow-y-auto overflow-x-hidden pb-5 [scrollbar-gutter:stable]',
      reading ? 'pl-6 pr-card-inset pt-card-inset text-chat' : 'pl-row-gap pr-label-gap pt-row-gap')}>
      {children}
    </div>
  )
}

/** The title of a group. With `open` it folds; without, it leads to the whole list. */
export function PanelGroup({ title, open, onClick, children, testId }: {
  title: ReactNode
  open?: boolean
  onClick(): void
  children?: ReactNode
  testId?: string
}): ReactNode {
  return (
    <section data-testid={testId}>
      <Button variant="ghost" size="sm" className="mb-1 h-chip gap-1 rounded-control px-row-gap font-normal text-muted-foreground [&_svg]:size-3.5" aria-expanded={open} onClick={onClick}>
        {title}<Icon icon={open ? ChevronDown : ChevronRight} />
      </Button>
      {open !== false && children}
    </section>
  )
}

/** Sheets side by side, with an arrow when they do not fit. */
export function PanelStrip({ children, count }: { children: ReactNode; count: number }): ReactNode {
  const { t } = useLingui()
  const strip = useRef<HTMLDivElement>(null)
  const next = (): void => {
    const el = strip.current
    if (!el) return
    const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4
    el.scrollBy({ left: end ? -el.scrollWidth : 300, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }
  return (
    <div className="relative">
      <div ref={strip} data-strip className={cn('flex snap-x snap-proximity scroll-pl-row-gap gap-nav-inset overflow-x-auto pl-row-gap pr-12 [scrollbar-width:none]', count > 2 && 'panel-strip-fade')}>{children}</div>
      {count > 2 && <Button variant="ghost" size="sm" icon className="absolute right-0 top-1/2 -translate-y-1/2" aria-label={t`Altri artefatti`} onClick={next}><Icon icon={ChevronRight} /></Button>}
    </div>
  )
}

/** One sheet of the strip: what it looks like, its name, when. */
export function PanelSheet({ preview, name, when, fresh, onClick }: { preview: ReactNode; name: string; when: string; fresh?: ReactNode; onClick(): void }): ReactNode {
  return (
    <button type="button" title={name} onClick={onClick}
      className="relative w-35 shrink-0 cursor-pointer snap-start overflow-hidden rounded-segment border border-input text-left outline-none hover:bg-accent focus-visible:border-ring">
      {preview}
      {fresh && <span className="absolute left-label-gap top-label-gap rounded-badge bg-primary px-label-gap text-caption text-primary-foreground">{fresh}</span>}
      <span className="flex gap-row-inset border-t border-border px-nav-inset py-label-gap text-small">
        <span className="min-w-0 flex-1 truncate">{name}</span><span className="shrink-0 text-muted-foreground">{when}</span>
      </span>
    </button>
  )
}

/** One row of the column: a mark, a name, what it is doing and when. `below` hangs from it. */
export function PanelRow({ mark, name, detail, waiting, when, hint, onClick, menu, below, testId, state }: {
  mark: ReactNode
  name: string
  detail?: ReactNode
  waiting?: boolean
  when?: string
  hint?: string
  onClick(): void
  /** more commands, in place of the time while the pointer or the keyboard is here */
  menu?: ReactNode
  below?: ReactNode
  testId?: string
  state?: string
}): ReactNode {
  return (
    <div data-testid={testId} data-state={state} className={cn(menu && 'group relative')}>
      <button type="button" title={hint} onClick={onClick}
        className="flex w-full cursor-pointer items-start gap-row-gap rounded-field px-row-gap py-item-pad text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <span className="flex shrink-0">{mark}</span>
        <span className="min-w-0 flex-1">
          <Text as="span" weight="medium" truncate shrink={false} className="block">{name}</Text>
          {detail && <Text as="span" tone={waiting ? 'waiting' : 'muted'} truncate shrink={false} className="block">{detail}</Text>}
        </span>
        {when && <Text as="span" size="small" tone="muted" shrink={false} className={cn(menu && 'self-center group-hover:mr-10 group-focus-within:mr-10 [@media(hover:none)]:mr-10')}>{when}</Text>}
      </button>
      {menu && <div className="absolute right-row-inset top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100">{menu}</div>}
      {below}
    </div>
  )
}

/** A live screen hanging from its row. While it is not connected it takes no room. */
export function PanelScreen({ live, label, onOpen, detachLabel, onDetach, children }: { live: boolean; label: string; onOpen?(): void; detachLabel: string; onDetach?(): void; children: ReactNode }): ReactNode {
  return (
    <div className={live ? 'panel-branch group relative mb-2 ml-12 mt-1 w-37' : 'invisible absolute w-37'}>
      <button type="button" aria-label={label} onClick={onOpen}
        className="relative block aspect-16/10 w-full cursor-pointer overflow-hidden rounded-button border border-input outline-none hover:border-muted-foreground focus-visible:border-ring">
        {children}
      </button>
      <Button variant="secondary" size="sm" icon className="absolute right-label-gap top-label-gap opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100" aria-label={detachLabel} title={detachLabel} onClick={onDetach}>
        <Icon icon={PictureInPicture2} />
      </Button>
    </div>
  )
}

/** Where you are inside the column, and the way back. */
export function PanelBack({ name, mark, onBack, children }: { name: string; mark?: ReactNode; onBack(): void; children?: ReactNode }): ReactNode {
  const { t } = useLingui()
  return (
    <div className="flex h-10.5 shrink-0 items-center gap-row-inset border-b border-border px-row-inset">
      <Button variant="ghost" size="sm" icon aria-label={t`Torna indietro`} onClick={onBack}><Icon icon={ChevronLeft} /></Button>
      {mark}
      <Text as="h2" weight="medium" truncate className="flex-1">{name}</Text>
      {children}
    </div>
  )
}

/** Things done, one line each, with their time on the right. */
export function PanelTimes({ label, rows }: { label: string; rows: ReadonlyArray<{ text: string; when: string }> }): ReactNode {
  return (
    <ul aria-label={label} data-testid="screen-steps" className="panel-edge flex flex-col gap-1.5 pb-5">
      {rows.map((r, i) => <li key={i} className="flex items-baseline gap-row-gap">
        <Text as="span" truncate title={r.text} className="flex-1">{r.text}</Text>
        <Text as="span" size="small" tone="muted" shrink={false}>{r.when}</Text>
      </li>)}
    </ul>
  )
}

/** A state as a dot of its colour, on the right line of the column. Its name shows under the pointer and is read aloud. */
export function PanelDot({ tone, label, testId }: { tone: string; label: string; testId?: string }): ReactNode {
  return <span role="img" aria-label={label} title={label} data-testid={testId} className="mr-label-gap grid size-5 shrink-0 place-items-center"><span className={cn('size-2 rounded-full', tone)} /></span>
}

/** What someone asked, on the right as in a chat, with who asked it. */
export function PanelAsk({ children, from, own }: { children: ReactNode; from?: ReactNode; own?: boolean }): ReactNode {
  return (
    <div className="flex max-w-[88%] flex-col items-end gap-1 self-end">
      <div className={cn('wrap-anywhere whitespace-pre-wrap rounded-menu px-btn-inset py-item-pad', own ? 'bg-(--bubble-user) text-(--bubble-user-foreground)' : 'bg-muted')}>{children}</div>
      {from && <Text as="span" size="small" tone="muted">{from}</Text>}
    </div>
  )
}

/** Where you write, still at the foot of the column. */
export function PanelFoot({ children }: { children: ReactNode }): ReactNode {
  return <div className="flex shrink-0 flex-col gap-label-gap px-4 pb-4 pt-1">{children}</div>
}

/** One line under the field: who reads it, or what went wrong. */
/** `row`: on the line where the rows of a list start. */
export function PanelNote({ error, row, testId, children }: { error?: boolean; row?: boolean; testId?: string; children: ReactNode }): ReactNode {
  return <Text role={error ? 'alert' : undefined} size="small" tone={error ? 'destructive' : 'muted'} className={row ? 'px-row-gap' : 'px-1'} data-testid={testId}>{children}</Text>
}

/** What is happening now, on one line. */
export function PanelNow({ working, waiting, end, children }: { working?: boolean; waiting?: boolean; end?: ReactNode; children: ReactNode }): ReactNode {
  return (
    <div className="flex items-center gap-nav-inset">
      {working && <WorkingDots />}
      <Text as="span" tone={waiting ? 'waiting' : 'muted'} className="flex-1" aria-live={working ? 'polite' : undefined}>{children}</Text>
      {end}
    </div>
  )
}

export type StepSign = 'done' | 'running' | 'waiting' | 'failed' | 'stopped'

/** The steps of one job: a line that sums them up, and the rows in sight. With `more` it opens and closes. */
export function PanelSteps({ title, open, more, onToggle, children }: { title: string; open: boolean; more?: string; onToggle(): void; children?: ReactNode }): ReactNode {
  const line = 'flex h-8 w-full items-center gap-row-inset rounded-button px-row-inset text-left text-small text-muted-foreground'
  return (
    <div data-testid="agent-steps" className="flex flex-col gap-row-inset rounded-menu bg-muted p-row-inset text-body">
      {more ? <button type="button" aria-expanded={open} onClick={onToggle} className={cn(line, 'cursor-pointer outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring')}>
        <span className="flex-1">{title}</span><span>{more}</span>
      </button> : <div className={line}>{title}</div>}
      {children}
    </div>
  )
}

/** One step: the sign has a shape of its own for each state, and `said` tells it to who listens. */
export function PanelStep({ sign, note, said, children }: { sign: StepSign; note?: string; said: string; children: ReactNode }): ReactNode {
  return (
    <div data-sign={sign} className="flex items-start gap-choice-pad px-row-inset last:pb-1">
      <span aria-hidden="true" className="grid h-5 w-4.5 shrink-0 place-items-center">
        {sign === 'done' ? <Icon icon={Check} className="stroke-primary" /> : sign === 'running' ? <span className="guide-spin" />
          : sign === 'waiting' ? <span className="size-1.5 rounded-full bg-primary" />
          : sign === 'failed' ? <Icon icon={Cross} size="sm" className="text-destructive" /> : <span className="size-2 bg-muted-foreground" />}
      </span>
      <span className="min-w-0 flex-1 wrap-anywhere">
        <Text as="span" tone={sign === 'done' ? 'muted' : undefined} shrink={false}>{children}</Text>
        {note ? <Text as="span" size="small" tone={sign === 'failed' ? 'destructive' : 'muted'} shrink={false} className="block">{note}</Text> : <span className="sr-only">, {said}</span>}
      </span>
    </div>
  )
}

/** Leads to a deeper place of the column. */
export function PanelLink({ onClick, children }: { onClick(): void; children: ReactNode }): ReactNode {
  return <Button variant="ghost" size="sm" className="-ml-row-inset self-start px-row-inset text-muted-foreground" onClick={onClick}>{children}<Icon icon={ChevronRight} /></Button>
}

/** Three dots that breathe: someone is at work. */
export function WorkingDots(): ReactNode {
  return <span aria-hidden="true" className="working-dots"><i /><i /><i /></span>
}

/** Who is at work, who worked and what came out, in the chat: it leads to its place in the column. */
export function WorkChip({ mark, onClick, busy, testId, children }: { mark: ReactNode; onClick(): void; busy?: boolean; testId?: string; children: ReactNode }): ReactNode {
  return (
    <button type="button" data-testid={testId} onClick={onClick}
      className="flex h-chip max-w-full cursor-pointer items-center gap-btn-gap self-start rounded-button border border-border bg-muted px-choice-pad text-body text-muted-foreground outline-none hover:bg-accent focus-visible:border-ring">
      <span className="flex shrink-0">{mark}</span><span aria-live={busy ? 'polite' : undefined} className="truncate">{children}</span>{busy && <WorkingDots />}
    </button>
  )
}
