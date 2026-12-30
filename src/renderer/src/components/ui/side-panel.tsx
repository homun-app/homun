// The pieces of the right column, on the mockups approved on 29 December 2026: a search, a strip of
// sheets, groups that open and close, rows of two lines for what is alive and of one for what is over,
// and the line that brings you back. The first line, with the tabs, is in panel-tabs.
import { Fragment, useState, type ReactNode, type Ref } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Trans, useLingui } from '@lingui/react/macro'
import { cn } from '../../lib/utils'
import { Button } from './button'
import { ColumnHead } from './column-head'
import { Check, ChevronDown, ChevronLeft, ChevronRight, PictureInPicture2, Search, TriangleAlert, X } from './glyphs'
import { Icon } from './icon'
import { JobSign, type JobState } from './job-sign'
import { Text } from './text'

const ASK_LONG = 420
const ASK_LINES = 6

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
      <ColumnHead name="pannello" className="gap-1 border-b border-border px-row-inset">{head}</ColumnHead>
      {children}
    </aside>
  )
}

/** A command of the column that is only an icon. `on` when what it does is being applied. */
export function PanelIcon({ icon, label, on, testId, className, ...rest }: { icon: LucideIcon; label: string; on?: boolean; testId?: string } & Omit<React.ComponentProps<typeof Button>, 'variant' | 'size' | 'icon' | 'surface'>): ReactNode {
  return <Button variant="ghost" size="sm" icon className={cn('no-drag size-chip', on && 'bg-(--bubble-user) text-primary', className)} data-testid={testId} aria-label={label} title={label} {...rest}><Icon icon={icon} className="size-4" /></Button>
}

/** The second line of the column: a search, the choice of a view, or the way back. */
export function PanelBar({ children }: { children: ReactNode }): ReactNode {
  return <div className="flex h-12 shrink-0 items-center gap-1 px-row-inset">{children}</div>
}

/** The search of a list, on the line under the tabs, with its commands at the end. */
export function PanelSearch({ label, value, onChange, testId, children }: { label: string; value: string; onChange(value: string): void; testId?: string; children?: ReactNode }): ReactNode {
  const { t } = useLingui()
  return (
    <PanelBar>
      <label className="flex h-control min-w-0 flex-1 items-center gap-2 rounded-control bg-muted px-nav-inset text-muted-foreground focus-within:ring-2 focus-within:ring-ring">
        <Icon icon={Search} className="size-4 shrink-0" />
        <input type="search" data-slot="input" data-testid={testId} aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape' && value) { e.preventDefault(); e.stopPropagation(); onChange('') } }}
          className="min-w-0 flex-1 bg-transparent text-body text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden" />
        {value && <button type="button" aria-label={t`Cancella la ricerca`} title={t`Cancella la ricerca`} onClick={() => onChange('')} className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-badge hover:text-foreground"><Icon icon={X} className="size-3.5" /></button>}
      </label>
      {children}
    </PanelBar>
  )
}

/** Rows one under the other. */
export function PanelList({ children }: { children: ReactNode }): ReactNode {
  return <div className="flex flex-col gap-hair">{children}</div>
}

/** The small sheet at the start of a row. */
export function PanelThumb({ children }: { children: ReactNode }): ReactNode {
  return <span className="block w-11 shrink-0 overflow-hidden rounded-badge border border-border">{children}</span>
}

/** The body of the column: it scrolls, and every group starts on the same line. */
export function PanelBody({ children, testId, reading, tight }: { children: ReactNode; testId?: string; /** words to read, on wider margins */ reading?: boolean; /** one list with its own line of commands */ tight?: boolean }): ReactNode {
  return (
    <div data-testid={testId} className={cn('panel-scroll flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden pb-5 text-body',
      reading ? 'gap-block px-4 pt-label-gap' : cn('px-row-inset pt-1', tight ? 'gap-1' : 'gap-side-group'))}>
      {children}
    </div>
  )
}

/** The title of a group. With `open` it folds; without, it leads to the whole list. */
export function PanelGroup({ title, open, onClick, end, children, testId }: {
  title: ReactNode
  open?: boolean
  onClick(): void
  /** a command on the same line, at its right end */
  end?: ReactNode
  children?: ReactNode
  testId?: string
}): ReactNode {
  return (
    <section data-testid={testId}>
      <div className="flex items-center justify-between">
        <Button variant="ghost" size="sm" className="h-7 gap-1 rounded-control px-row-inset text-small text-muted-foreground hover:text-foreground [&_svg]:size-3" aria-expanded={open} onClick={onClick}>
          {title}<Icon icon={open ? ChevronDown : ChevronRight} />
        </Button>
        {end}
      </div>
      {open !== false && children}
    </section>
  )
}

/** The title of a group that does not fold: a day, the last times of a routine. */
export function PanelTitle({ children, end }: { children: ReactNode; end?: ReactNode }): ReactNode {
  return <div className="flex h-7 items-center justify-between pl-row-inset text-small text-muted-foreground"><span>{children}</span>{end}</div>
}

/** A small word that acts at the end of a title, or, with `caret`, opens a choice. */
export function PanelToggle({ pressed, caret, children, testId, ...rest }: { pressed?: boolean; caret?: boolean; testId?: string } & Omit<React.ComponentProps<typeof Button>, 'variant' | 'size' | 'icon' | 'surface'>): ReactNode {
  return <Button variant="ghost" size="sm" data-testid={testId} aria-pressed={pressed} className={cn('h-7 max-w-full gap-1 rounded-control px-row-inset text-small text-muted-foreground hover:text-foreground [&_svg]:size-3', pressed && 'bg-secondary text-foreground')} {...rest}>
    {caret ? <><span className="truncate">{children}</span><Icon icon={ChevronDown} /></> : children}
  </Button>
}

/** What one thing is, in words, then its facts: a name on the left and its value on the right. */
export function PanelFacts({ text, rows, flat }: { text?: ReactNode; /** the place already has its margins */ flat?: boolean; rows: ReadonlyArray<{ label: string; value: ReactNode } | false | null | undefined> }): ReactNode {
  return (
    <div className={cn('flex flex-col gap-row-gap', !flat && 'px-row-inset pt-label-gap')}>
      {text && <Text shrink={false} className="whitespace-pre-wrap wrap-anywhere">{text}</Text>}
      <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2">
        {rows.map((row) => row && <Fragment key={row.label}><dt className="text-muted-foreground">{row.label}</dt><dd className="min-w-0 wrap-anywhere">{row.value}</dd></Fragment>)}
      </dl>
    </div>
  )
}

/** The name of what is open and, under it, one small line about it. */
export function PanelHeading({ title, hint, testId, children }: { title: string; hint?: string; testId?: string; children?: ReactNode }): ReactNode {
  return (
    <div className="flex flex-col items-start gap-1">
      <Text as="h2" size="title" weight="semibold" shrink={false} className="wrap-anywhere" title={hint} testId={testId}>{title}</Text>
      {typeof children === 'string' ? <Text size="small" tone="muted">{children}</Text> : children}
    </div>
  )
}

/** The small line under a title when it opens something. */
export function PanelLine({ expanded, onClick, disabled, testId, children }: { expanded: boolean; onClick(): void; disabled?: boolean; testId?: string; children: ReactNode }): ReactNode {
  return <button type="button" data-testid={testId} aria-expanded={expanded} disabled={disabled} onClick={onClick} className="cursor-pointer rounded-control text-left text-small text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">{children}</button>
}

/** A short choice on one line, with what you can do with it at the end. */
export function PanelChoices<T extends string | number>({ label, value, options, onChange, disabled, end }: { label: string; value: T; options: ReadonlyArray<{ value: T; label: string }>; onChange(value: T): void; disabled?: boolean; end?: ReactNode }): ReactNode {
  return (
    <div className="flex flex-wrap items-center gap-1">
      <div role="group" aria-label={label} className="flex min-w-0 flex-1 flex-wrap gap-1">
        {options.map((o) => (
          <Button key={o.value} variant="ghost" size="sm" aria-pressed={o.value === value} disabled={disabled} onClick={() => onChange(o.value)}
            className={cn('h-chip rounded-control px-row-inset font-normal', o.value === value ? 'bg-sidebar-accent text-foreground' : 'text-muted-foreground')}>{o.label}</Button>
        ))}
      </div>
      {end}
    </div>
  )
}

/** When something was made, with the green dot of what you have not opened yet. */
export function PanelFresh({ label, children }: { label: string; children: ReactNode }): ReactNode {
  return <span className="flex items-center gap-label-gap"><span role="img" aria-label={label} title={label} className="size-1.5 rounded-full bg-primary" />{children}</span>
}

/** What comes after the main thing of a page, under a line as wide as the column. */
export function PanelBelow({ children }: { children: ReactNode }): ReactNode {
  return <div className="-mx-2 border-t border-border pt-nav-inset">{children}</div>
}

/** The whole page takes the files you are dragging. */
export function PanelDrop({ children }: { children: ReactNode }): ReactNode {
  return <div className="pointer-events-none absolute inset-2 grid place-items-center rounded-menu border-2 border-dashed border-primary bg-(--bubble-user)"><Text as="span" weight="medium" tone="primary">{children}</Text></div>
}

/** The last sheets side by side, and the way to all the others. */
export function PanelStrip({ children, all, onAll }: { children: ReactNode; all?: boolean; onAll(): void }): ReactNode {
  const { t } = useLingui()
  return (
    <div className="flex gap-2 overflow-hidden px-row-inset">
      {children}
      {all && <button type="button" onClick={onAll} className="grid w-30.5 shrink cursor-pointer place-items-center rounded-button border border-border text-small text-muted-foreground outline-none hover:border-muted-foreground focus-visible:border-ring">{t`Mostra tutti`}</button>}
    </div>
  )
}

/** One sheet: what it looks like, its name, when. A dot says it is new. */
export function PanelSheet({ preview, name, when, fresh, onClick }: { preview: ReactNode; name: string; when: string; fresh?: string | false; onClick(): void }): ReactNode {
  return (
    <button type="button" title={name} onClick={onClick}
      className="w-30.5 shrink-0 cursor-pointer overflow-hidden rounded-button border border-border text-left outline-none hover:border-muted-foreground focus-visible:border-ring">
      {preview}
      <span className="flex items-center gap-label-gap border-t border-border px-row-inset py-1 text-caption">
        {fresh && <span role="img" aria-label={fresh} title={fresh} className="size-1.5 shrink-0 rounded-full bg-primary" />}
        <span className="min-w-0 flex-1 truncate">{name}</span><span className="shrink-0 text-muted-foreground">{when}</span>
      </span>
    </button>
  )
}

/**
 * One row of the column. With a `detail` it has two lines, and it is for what is alive; without, it is
 * one line of 32, for what is over. `end` stays in sight on the right (a switch); `menu` takes the
 * place of the time while the pointer or the keyboard is here. `below` hangs from it.
 */
export function PanelRow({ mark, name, says, detail, waiting, failing, when, leads, bad, tall, hint, onClick, menu, end, below, testId, state }: {
  mark?: ReactNode
  name: ReactNode
  /** grey words after the name, on the same line */
  says?: string
  detail?: ReactNode
  waiting?: boolean
  /** the second line says what went wrong */
  failing?: boolean
  when?: ReactNode
  /** it leads to another place: an arrow at its end */
  leads?: boolean
  /** the right end says that it went wrong */
  bad?: boolean
  /** the mark is as high as the two lines */
  tall?: boolean
  hint?: string
  onClick(): void
  menu?: ReactNode
  end?: ReactNode
  below?: ReactNode
  testId?: string
  state?: string
}): ReactNode {
  const two = detail !== undefined && detail !== null && detail !== ''
  return (
    <div data-testid={testId} data-state={state}>
      <div className="group relative flex items-center rounded-control hover:bg-accent">
        <button type="button" title={hint} onClick={onClick}
          className={cn('flex min-w-0 flex-1 cursor-pointer gap-nav-inset rounded-control px-row-inset text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring', two ? 'py-btn-gap' : 'h-control', two && !tall ? 'items-start' : 'items-center')}>
          {mark && <span className={cn('flex shrink-0 justify-center', !tall && 'min-w-4')}>{mark}</span>}
          <span className="min-w-0 flex-1 truncate">
            {two ? <Text as="span" weight="medium" truncate className="block">{name}</Text> : <span className={says ? 'font-medium' : undefined}>{name}</span>}
            {says && <span className="text-muted-foreground"> {says}</span>}
            {two && <Text as="span" size={tall ? 'small' : 'body'} tone={failing ? 'destructive' : waiting ? 'waiting' : 'muted'} truncate className="block">{detail}</Text>}
          </span>
          {when && <Text as="span" size="small" tone={bad ? 'destructive' : 'muted'} shrink={false} className={cn(two && !tall && 'flex h-5 items-center', menu && 'group-hover:invisible group-focus-within:invisible')}>{when}</Text>}
          {leads && <Icon icon={ChevronRight} className="size-3.5 shrink-0 self-center text-muted-foreground" />}
        </button>
        {end && <span className="flex shrink-0 pr-row-inset">{end}</span>}
        {menu && <span className="absolute right-1 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 has-[[aria-expanded=true]]:opacity-100 [@media(hover:none)]:opacity-100">{menu}</span>}
      </div>
      {below}
    </div>
  )
}

/** The last row of a list that has more to show. */
export function PanelMore({ open, onClick, children }: { open?: boolean; onClick(): void; children: ReactNode }): ReactNode {
  return (
    <button type="button" onClick={onClick} className="flex h-control w-full cursor-pointer items-center gap-nav-inset rounded-control px-row-inset text-left text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
      <span className="grid w-4 place-items-center"><Icon icon={ChevronDown} className={cn('size-3.5', open && 'rotate-180')} /></span>{children}
    </button>
  )
}

/** Grey rows while a list is read for the first time. */
export function PanelWaiting({ label }: { label: string }): ReactNode {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-hair">
      {['w-3/5', 'w-2/5', 'w-1/2', 'w-2/3'].map((w) => <span key={w} className="flex h-control items-center gap-nav-inset px-row-inset"><i className="size-4 rounded-full bg-border" /><i className={cn('h-2 rounded-full bg-border', w)} /></span>)}
    </div>
  )
}

/** A live screen hanging from its row. While it is not connected it takes no room. */
export function PanelScreen({ live, inset, label, onOpen, detachLabel, onDetach, children }: { live: boolean; /** under a portrait, which is wider than a sign */ inset?: boolean; label: string; onOpen?(): void; detachLabel: string; onDetach?(): void; children: ReactNode }): ReactNode {
  return (
    <div className={live ? cn('panel-branch group relative mb-label-gap mt-hair w-36', inset ? 'ml-field' : 'ml-row-side') : 'invisible absolute w-36'}>
      <button type="button" aria-label={label} onClick={onOpen}
        className="relative block aspect-4/3 w-full cursor-pointer overflow-hidden rounded-button border border-input outline-none hover:border-muted-foreground focus-visible:border-ring">
        {children}
      </button>
      <Button variant="secondary" size="sm" icon className="absolute right-label-gap top-label-gap size-7 bg-popover opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100" aria-label={detachLabel} title={detachLabel} onClick={onDetach}>
        <Icon icon={PictureInPicture2} className="size-4" />
      </Button>
    </div>
  )
}

/** Where you are inside the column, and the way back. */
export function PanelBack({ name, mark, onBack, label, children }: { name: string; mark?: ReactNode; onBack(): void; label?: string; children?: ReactNode }): ReactNode {
  const { t } = useLingui()
  return (
    <PanelBar>
      <PanelIcon icon={ChevronLeft} label={label ?? t`Torna indietro`} onClick={onBack} />
      {mark && <span className="flex shrink-0 pr-1">{mark}</span>}
      <Text as="h2" weight="medium" truncate className="flex-1" title={name}>{name}</Text>
      {children}
    </PanelBar>
  )
}

/** What someone asked, on the right as in a chat, with who asked it. */
export function PanelAsk({ children, from, own }: { children: ReactNode; from?: ReactNode; own?: boolean }): ReactNode {
  const [all, setAll] = useState(false)
  // what the bot writes to a job is long: the first lines say it, the rest opens
  const long = typeof children === 'string' && (children.length > ASK_LONG || children.split('\n').length > ASK_LINES + 2)
  return (
    <div className="flex max-w-[86%] flex-col items-end gap-1 self-end">
      <div className={cn('wrap-anywhere whitespace-pre-wrap rounded-menu px-row-pad py-2', own ? 'bg-(--bubble-user) text-(--bubble-user-foreground)' : 'bg-muted')}>
        {long ? <div className={all ? undefined : 'line-clamp-6'}>{children}</div> : children}
      </div>
      {long && <PanelMore open={all} onClick={() => setAll(!all)}>{all ? <Trans>Mostra meno</Trans> : <Trans>Mostra tutto</Trans>}</PanelMore>}
      {from && <Text as="span" size="small" tone="muted">{from}</Text>}
    </div>
  )
}

/** The still line at the foot of a job, of a routine, of the terminal: how it stands, and what you can do. */
export function PanelStatus({ waiting, small, children, end, testId }: { waiting?: boolean; small?: boolean; children?: ReactNode; end?: ReactNode; testId?: string }): ReactNode {
  return (
    <div data-testid={testId} className="flex min-h-col-head shrink-0 items-center gap-2 border-t border-border py-row-inset pl-4 pr-row-inset">
      <Text as="span" size={small ? 'small' : 'body'} tone={waiting ? 'waiting' : 'muted'} className="line-clamp-3 flex-1 wrap-anywhere" aria-live="polite">{children}</Text>
      {end}
    </div>
  )
}

/** The views of one place, as wide as each other: they never move. With `tabs` each one opens a panel of its own. */
export function PanelSegments<T extends string>({ label, value, options, onChange, tabs, testId }: { label: string; value: T; options: ReadonlyArray<{ value: T; label: string }>; onChange(value: T): void; tabs?: boolean; testId?: string }): ReactNode {
  const move = (e: React.KeyboardEvent<HTMLButtonElement>, i: number): void => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!tabs || !step) return
    e.preventDefault()
    const next = (i + step + options.length) % options.length
    onChange(options[next]!.value)
    ;(e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus()
  }
  return (
    <div role={tabs ? 'tablist' : 'radiogroup'} aria-label={label} data-testid={testId} className="grid flex-1 auto-cols-fr grid-flow-col gap-hair rounded-segment bg-muted p-hair">
      {options.map((o, i) => <button key={o.value} type="button" {...(tabs ? { role: 'tab', 'aria-selected': o.value === value, tabIndex: o.value === value ? 0 : -1 } : { role: 'radio', 'aria-checked': o.value === value })} onClick={() => onChange(o.value)} onKeyDown={(e) => move(e, i)}
        className={cn('h-7 min-w-0 cursor-pointer truncate rounded-control text-body outline-none focus-visible:ring-2 focus-visible:ring-ring', o.value === value ? 'bg-popover text-foreground ring-1 ring-border' : 'text-muted-foreground hover:text-foreground')}>{o.label}</button>)}
    </div>
  )
}

/** What stays at the top of a column while the rest scrolls under it. */
export function PanelPin({ children }: { children: ReactNode }): ReactNode {
  return <div className="sticky top-0 z-10 -mb-2 flex flex-col gap-side-group bg-background pb-2">{children}</div>
}

/** Some lines of a column under a small title, with its command at the right end. With `onToggle` the title folds them. */
export function PanelSection({ title, end, open, onToggle, children, testId }: { title: ReactNode; end?: ReactNode; open?: boolean; onToggle?(): void; children: ReactNode; testId?: string }): ReactNode {
  return (
    <section data-testid={testId}>
      <div className="flex h-7 items-center justify-between gap-2 text-small text-muted-foreground">
        {onToggle
          ? <button type="button" aria-expanded={open} onClick={onToggle} className="flex h-full cursor-pointer items-center gap-1 rounded-control outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3">{title}<Icon icon={open ? ChevronDown : ChevronRight} /></button>
          : <h3>{title}</h3>}
        {end}
      </div>
      {(!onToggle || open) && children}
    </section>
  )
}

/** One line of a section: what it is on the left, what you decide about it on the right. */
export function PanelItem({ mark, name, hint, note, end, below, testId }: { mark?: ReactNode; name: ReactNode; hint?: string; /** one small line under the name */ note?: ReactNode; end?: ReactNode; /** what opens under the line */ below?: ReactNode; testId?: string }): ReactNode {
  return (
    <div data-testid={testId} className="flex flex-col gap-2 py-label-gap">
      <div className="flex items-center gap-2">
        {mark}
        <div className="min-w-0 flex-1" title={hint}><div className="truncate">{name}</div>{note && <div className="truncate text-small text-muted-foreground">{note}</div>}</div>
        {end && <span className="flex shrink-0 items-center gap-2">{end}</span>}
      </div>
      {below}
    </div>
  )
}

/** The small choice at the end of a line: as wide as the word it shows. */
export function PanelSelect({ className, ...rest }: React.ComponentProps<'select'>): ReactNode {
  return <select data-slot="select" className={cn('select-arrow select-arrow-small field-sizing-content h-7 shrink-0 cursor-pointer rounded-control border border-input bg-background py-0 pr-6 pl-row-inset text-body text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring', className)} {...rest} />
}

/** A command of the column, in words. */
export function PanelButton({ primary, danger, bare, className, ...rest }: Omit<React.ComponentProps<typeof Button>, 'variant' | 'size' | 'icon' | 'surface'> & { primary?: boolean; danger?: boolean; /** on the page itself, not on a tinted line: no ground of its own */ bare?: boolean }): ReactNode {
  return <Button variant={primary ? 'primary' : 'secondary'} size="sm" className={cn('h-chip gap-label-gap rounded-control px-row-gap font-normal [&_svg]:size-4', !primary && !bare && 'bg-background', danger && 'text-destructive hover:text-destructive', className)} {...rest} />
}

/** One line that says what is wrong, what is going on or what was done, with what you can do. Always under the search. */
export function PanelAlert({ tone = 'plain', sign, icon, children, end, testId }: { tone?: 'plain' | 'care' | 'bad'; sign?: JobState; /** what a plain line is about */ icon?: LucideIcon; children: ReactNode; end?: ReactNode; testId?: string }): ReactNode {
  return (
    <div data-testid={testId} role={tone === 'bad' ? 'alert' : 'status'} className={cn('flex flex-wrap items-center gap-x-nav-inset gap-y-2 rounded-field py-row-inset pl-row-gap pr-row-inset', tone === 'bad' ? 'bg-destructive/8' : tone === 'care' ? 'bg-waiting/9' : 'bg-muted')}>
      {sign ? <span aria-hidden="true"><JobSign sign={sign} /></span> : (icon || tone !== 'plain') && <Icon icon={icon ?? TriangleAlert} className={cn('size-4 shrink-0', tone === 'bad' ? 'text-destructive' : tone === 'care' ? 'text-waiting' : 'text-muted-foreground')} />}
      <span className="min-w-0 flex-1 basis-40 wrap-anywhere">{children}</span>
      {end && <span className="flex flex-wrap gap-2">{end}</span>}
    </div>
  )
}

/** What a place without rows is for, and the one thing to do from there. */
export function PanelEmpty({ children, end, testId }: { children: ReactNode; end?: ReactNode; testId?: string }): ReactNode {
  return <div data-testid={testId} className="flex flex-col items-start gap-nav-inset p-row-inset text-muted-foreground"><Text tone="muted">{children}</Text>{end}</div>
}

/** Where you write, still at the foot of the column. */
export function PanelFoot({ children }: { children: ReactNode }): ReactNode {
  return <div className="flex shrink-0 flex-col gap-label-gap px-row-gap pb-nav-inset pt-1">{children}</div>
}

/** One line under the field: who reads it, or what went wrong. `row`: on the line where the rows of a list start. */
export function PanelNote({ error, row, testId, children }: { error?: boolean; row?: boolean; testId?: string; children: ReactNode }): ReactNode {
  return <Text role={error ? 'alert' : undefined} size="small" tone={error ? 'destructive' : 'muted'} className={row ? 'px-row-inset' : 'px-1'} data-testid={testId}>{children}</Text>
}

export type StepSign = 'done' | 'running' | 'waiting' | 'failed' | 'stopped' | 'next'
const STEP: Record<StepSign, JobState | null> = { done: null, next: 'queued', running: 'running', waiting: 'waiting', failed: 'failed', stopped: 'cancelled' }

/** The steps of one job. With `title` they are over: one line that sums them up, and opens them. */
export function PanelSteps({ title, open, onToggle, children }: { title?: string; open: boolean; onToggle(): void; children?: ReactNode }): ReactNode {
  return (
    <div data-testid="agent-steps" className="flex flex-col gap-2">
      {title && <Button variant="ghost" size="sm" aria-expanded={open} onClick={onToggle} className="-ml-row-inset h-7 gap-1 self-start rounded-control px-row-inset text-small text-muted-foreground hover:text-foreground [&_svg]:size-3">
        {title}<Icon icon={open ? ChevronDown : ChevronRight} />
      </Button>}
      {children}
    </div>
  )
}

/** One step: the sign has a shape of its own for each state, and `said` tells it to who listens. */
export function PanelStep({ sign, note, said, children }: { sign: StepSign; note?: string; said: string; children: ReactNode }): ReactNode {
  const state = STEP[sign]
  return (
    <div data-sign={sign} className="flex items-start gap-nav-inset">
      {state ? <span aria-hidden="true"><JobSign sign={state} /></span> : <span aria-hidden="true" className="grid h-5 w-4 shrink-0 place-items-center text-muted-foreground/70"><Icon icon={Check} className="size-4" /></span>}
      <span className="min-w-0 flex-1 wrap-anywhere">
        <Text as="span" tone={sign === 'running' || sign === 'waiting' ? undefined : 'muted'} shrink={false}>{children}</Text>
        {note ? <Text as="span" size="small" tone={sign === 'failed' ? 'destructive' : 'muted'} shrink={false} className="block">{note}</Text> : <span className="sr-only">, {said}</span>}
      </span>
    </div>
  )
}

/** Three dots that breathe: someone is at work. */
export function WorkingDots(): ReactNode {
  return <span aria-hidden="true" className="working-dots"><i /><i /><i /></span>
}

/** What came out of a row, under its name. */
export function PanelUnder({ children }: { children: ReactNode }): ReactNode {
  return <div className="flex flex-col gap-1 pb-2 pl-8 pr-row-inset">{children}</div>
}

/** A job in the chat, one line under the words that took it on: it is alive while the job is, and leads to it. */
export function JobLink({ mark, name, says, more, onClick, testId }: { mark: ReactNode; name: string; says?: ReactNode; /** what it shows under the pointer, or the keyboard */ more?: ReactNode; onClick(): void; testId?: string }): ReactNode {
  return (
    <div data-testid={testId} className="group relative -ml-row-inset max-w-full self-start">
      <button type="button" onClick={onClick}
        className="flex min-h-8 max-w-full cursor-pointer items-center gap-nav-inset rounded-control px-row-inset text-left text-body outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
        <span className="flex shrink-0">{mark}</span>
        <span className="min-w-0 truncate font-medium">{name}</span>
        {says && <span className="flex min-w-0 shrink-0 items-center gap-1 text-muted-foreground">{says}</span>}
        <Icon icon={ChevronRight} className="size-3 shrink-0 text-muted-foreground" />
      </button>
      {more && <div role="tooltip" className="pointer-events-none absolute left-row-inset top-full z-20 hidden w-80 max-w-full rounded-menu border border-border bg-popover p-row-gap text-popover-foreground shadow-soft group-focus-within:block group-hover:block">{more}</div>}
    </div>
  )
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
