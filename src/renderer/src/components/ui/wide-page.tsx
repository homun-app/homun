// A whole page of the sidebar, Library and To approve, on the mockups approved on 29 December 2026:
// the name and its search, one line of tabs with the filters at its end, and rows of two lines. What is
// open stands in a column on the right (DetailColumn).
import { useEffect, useRef, type ReactNode, type Ref } from 'react'
import type { LucideIcon } from 'lucide-react'
import { useLingui } from '@lingui/react/macro'
import { cn } from '../../lib/utils'
import { Button } from './button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from './dropdown-menu'
import { ChevronDown, Search, X } from './glyphs'
import { Icon } from './icon'
import { PanelCount } from './panel-tabs'
import { Text } from './text'

const COLUMN = 'mx-auto w-full max-w-wide px-8'

export interface WideTab<T extends string> { id: T; label: string; count?: number; countLabel?: string }

export function WidePage<T extends string>({ title, search, tabs, value, onChange, end, detail, children, testId, tabTestId }: {
  title: string
  search?: ReactNode
  tabs: ReadonlyArray<WideTab<T>>
  value: T
  onChange(id: T): void
  /** the filters and the commands of the open tab, at the end of the line of the tabs */
  end?: ReactNode
  /** the column of what is open */
  detail?: ReactNode
  children: ReactNode
  testId?: string
  tabTestId?(id: T): string
}): ReactNode {
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => { body.current?.scrollTo?.({ top: 0 }) }, [value])
  return (
    <div data-testid={testId} data-page-shell="root" className="no-drag @container absolute inset-0 z-20 flex bg-background text-body">
      <div className="wide-column @container flex min-h-0 min-w-0 flex-1 flex-col">
        <header data-col-head="larga" className="wide-head drag-region shrink-0">
          <div className={cn(COLUMN, 'flex items-center gap-3 pb-side-group')}>
            <h1 className="min-w-0 flex-1 truncate text-heading font-semibold">{title}</h1>
            {search}
          </div>
        </header>
        <div className="shrink-0">
          <div className={COLUMN}>
            <div className="flex min-h-11 flex-wrap items-center gap-x-1 border-b border-border">
              <PageTabs label={title} tabs={tabs} value={value} onChange={onChange} testId={tabTestId} />
              <span className="flex-1" />
              {end}
            </div>
          </div>
        </div>
        <div ref={body} data-page-shell="scroll" className="panel-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          <div role="tabpanel" aria-label={tabs.find((x) => x.id === value)?.label} className={cn(COLUMN, 'wide-body flex flex-col pb-10')}>{children}</div>
        </div>
      </div>
      {detail}
    </div>
  )
}

function PageTabs<T extends string>({ label, tabs, value, onChange, testId }: { label: string; tabs: ReadonlyArray<WideTab<T>>; value: T; onChange(id: T): void; testId?(id: T): string }): ReactNode {
  const row = useRef<HTMLDivElement>(null)
  const onKey = (e: React.KeyboardEvent, i: number): void => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = (i + step + tabs.length) % tabs.length
    onChange(tabs[next]!.id)
    row.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus()
  }
  return (
    <div ref={row} role="tablist" aria-label={label} className="wide-tabs flex">
      {tabs.map((tab, i) => {
        const on = tab.id === value
        return (
          <button key={tab.id} type="button" role="tab" aria-selected={on} tabIndex={on ? 0 : -1} data-testid={testId?.(tab.id)} onClick={() => onChange(tab.id)} onKeyDown={(e) => onKey(e, i)}
            className={cn('relative -mb-px flex h-11 shrink-0 cursor-pointer items-center gap-label-gap px-hair whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring', on ? 'font-medium text-foreground' : 'text-muted-foreground hover:text-foreground')}>
            {tab.label}{!!tab.count && <PanelCount aria-label={tab.countLabel}>{tab.count}</PanelCount>}
            {on && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-foreground" />}
          </button>
        )
      })}
    </div>
  )
}

/** The search of the page. ⌘F brings you here, Esc empties it. */
export function PageSearch({ value, onChange, label, testId }: { value: string; onChange(value: string): void; label: string; testId?: string }): ReactNode {
  const { t } = useLingui()
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'f' || e.defaultPrevented || document.querySelector('[aria-modal=true]')) return
      e.preventDefault()
      field.current?.focus()
      field.current?.select()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  return (
    <label className="no-drag flex h-control w-60 shrink-0 items-center gap-2 rounded-control bg-muted px-nav-inset text-muted-foreground focus-within:ring-2 focus-within:ring-ring">
      <Icon icon={Search} className="size-4 shrink-0" />
      <input ref={field} type="search" data-slot="input" data-testid={testId} aria-label={label} aria-keyshortcuts="Meta+F" placeholder={t`Cerca`} value={value} onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape' && value) { e.preventDefault(); e.stopPropagation(); onChange('') } }}
        className="min-w-0 flex-1 bg-transparent text-body text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden" />
      {value ? <button type="button" aria-label={t`Cancella la ricerca`} title={t`Cancella la ricerca`} onClick={() => { onChange(''); field.current?.focus() }} className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-badge hover:text-foreground"><Icon icon={X} className="size-3.5" /></button>
        : <Text as="span" size="small" aria-hidden="true">⌘F</Text>}
    </label>
  )
}

/** A choice on the line of the tabs: it says what is chosen, and stays lit while it takes something away. The first choice is «all». */
export function PageFilter<T extends string>({ label, value, onChange, options, testId }: { label: string; value: T; onChange(value: T): void; options: ReadonlyArray<{ value: T; label: string; count?: number }>; testId?: string }): ReactNode {
  const on = options[0]?.value !== value
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" data-testid={testId} aria-label={`${label}: ${options.find((o) => o.value === value)?.label ?? ''}`} className={cn('h-chip max-w-48 gap-1 rounded-control px-row-inset font-normal text-muted-foreground hover:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground [&_svg]:size-3', on && 'bg-muted text-foreground')}>
          <span className="truncate">{options.find((o) => o.value === value)?.label}</span><Icon icon={ChevronDown} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(v as T)}>
          {options.map((o) => <DropdownMenuRadioItem key={o.value} value={o.value}>{o.count === undefined ? o.label : `${o.label} (${o.count})`}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Two ways of looking at the same things, as two small icons. */
export function PageViews<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange(value: T): void; options: ReadonlyArray<{ value: T; label: string; icon: LucideIcon; testId?: string }> }): ReactNode {
  return (
    <div role="radiogroup" aria-label={label} className="ml-1 flex rounded-control bg-muted p-hair">
      {options.map((o) => <button key={o.value} type="button" role="radio" aria-checked={o.value === value} aria-label={o.label} title={o.label} data-testid={o.testId} onClick={() => onChange(o.value)}
        className={cn('grid h-6.5 w-7 cursor-pointer place-items-center rounded-badge outline-none focus-visible:ring-2 focus-visible:ring-ring', o.value === value ? 'bg-popover text-foreground ring-1 ring-border' : 'text-muted-foreground hover:text-foreground')}><Icon icon={o.icon} className="size-4" /></button>)}
    </div>
  )
}

/** Rows under a small grey title: a day, a state, a bot. */
export function PageGroup({ title, children, testId }: { title?: ReactNode; children: ReactNode; testId?: string }): ReactNode {
  return (
    <section data-testid={testId}>
      {title && <Text as="h2" size="small" tone="muted" className="mb-1 flex h-5 items-center">{title}</Text>}
      {children}
    </section>
  )
}

/** The square with an icon at the start of a row. */
export function PageMark({ icon }: { icon: LucideIcon }): ReactNode {
  return <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-badge bg-muted text-muted-foreground"><Icon icon={icon} className="size-4" /></span>
}

/** The small picture of an artifact, in a row. */
export function PageThumb({ children }: { children: ReactNode }): ReactNode {
  return <span className="flex h-9 w-13 shrink-0 items-center overflow-hidden rounded-badge border border-border">{children}</span>
}

/** The square that starts a choice: seen under the pointer, with the keyboard, and always where there is no pointer. */
const TICK_HIDDEN = 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100'

/** One thing, on two lines. The row is one button; what acts on it (`end`, `menu`) stands beside it. */
export function PageRow({ ref, mark, name, detail, tone = 'muted', note, when, picture, on, hint, onClick, menu, end, lead, choosing, onMouseDown, openTestId, testId, dataId, state }: {
  ref?: Ref<HTMLButtonElement>
  mark?: ReactNode
  name: ReactNode
  detail?: ReactNode
  tone?: 'muted' | 'waiting' | 'destructive'
  /** a third line, for what went wrong */
  note?: ReactNode
  when?: ReactNode
  picture?: ReactNode
  /** what it says is open in the column */
  on?: boolean
  hint?: string
  /** without it the row only says */
  onClick?(e: React.MouseEvent): void
  /** shown under the pointer, in place of the time */
  menu?: ReactNode
  end?: ReactNode
  /** a square to choose it: on the picture under the pointer, before the row once something is chosen */
  lead?: ReactNode
  choosing?: boolean
  onMouseDown?(e: React.MouseEvent): void
  openTestId?: string
  testId?: string
  dataId?: string
  state?: string
}): ReactNode {
  const inside = <>
    {mark && <span className="flex min-w-7 shrink-0 justify-center">{mark}</span>}
    <span className="min-w-0 flex-1">
      <Text as="span" weight={detail ? 'medium' : 'normal'} truncate className="block">{name}</Text>
      {detail && <Text as="span" tone={tone} truncate className="block">{detail}</Text>}
      {note}
    </span>
    {picture}
    {when && <Text as="span" size="small" tone="muted" shrink={false} className={cn('whitespace-nowrap', menu && !end && 'group-hover:invisible group-focus-within:invisible')}>{when}</Text>}
  </>
  const box = cn('flex min-w-0 flex-1 items-center gap-3 rounded-field px-nav-inset text-left', detail ? 'min-h-13 py-2' : 'min-h-field py-1')
  return (
    <div data-testid={testId} data-id={dataId} data-state={state} className={cn('group relative -mx-nav-inset flex items-center rounded-field', on ? 'bg-secondary' : onClick && 'hover:bg-accent')}>
      {lead && <span className={cn('flex shrink-0', choosing ? 'pl-nav-inset' : cn('absolute left-3 top-1/2 -translate-y-1/2', TICK_HIDDEN))}>{lead}</span>}
      {onClick ? <button ref={ref} type="button" title={hint} data-testid={openTestId} aria-expanded={on} onClick={onClick} onMouseDown={onMouseDown} className={cn(box, 'cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring')}>{inside}</button> : <div className={box}>{inside}</div>}
      {menu && <span className={cn(end ? 'shrink-0' : 'absolute right-1.5 top-1/2 -translate-y-1/2', 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 has-[[aria-expanded=true]]:opacity-100 [@media(hover:none)]:opacity-100')}>{menu}</span>}
      {end && <span className="flex shrink-0 items-center gap-2 pr-nav-inset">{end}</span>}
    </div>
  )
}

/** The pictures of a list of artifacts, four on a line. */
export function PageGrid({ children }: { children: ReactNode }): ReactNode {
  return <div className="grid grid-cols-2 gap-x-4 gap-y-5 @min-[560px]:grid-cols-4">{children}</div>
}

export function PageCard({ picture, name, detail, on, chosen, hint, onClick, onMouseDown, corner, tick, choosing, testId, dataId, openTestId }: {
  picture: ReactNode
  name: ReactNode
  detail: ReactNode
  on?: boolean
  /** chosen together with others */
  chosen?: boolean
  hint?: string
  onClick(e: React.MouseEvent): void
  onMouseDown?(e: React.MouseEvent): void
  /** its menu, on the picture under the pointer */
  corner?: ReactNode
  /** the square to choose it, on the picture: under the pointer, always there once something is chosen */
  tick?: ReactNode
  choosing?: boolean
  testId?: string
  dataId?: string
  openTestId?: string
}): ReactNode {
  return (
    <div data-testid={testId} data-id={dataId} className="group relative min-w-0">
      <button type="button" title={hint} aria-expanded={on} data-testid={openTestId} onClick={onClick} onMouseDown={onMouseDown} className="block w-full cursor-pointer rounded-field text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background">
        <span className={cn('mb-2 block overflow-hidden rounded-field border group-hover:border-muted-foreground', on || chosen ? 'border-muted-foreground' : 'border-border')}>{picture}</span>
        <Text as="span" weight="medium" truncate className="block">{name}</Text>
        <Text as="span" size="small" tone="muted" truncate className="block">{detail}</Text>
      </button>
      {tick && <span className={cn('absolute left-2 top-2 flex', !choosing && TICK_HIDDEN)}>{tick}</span>}
      {corner && <span className="absolute right-1.5 top-1.5 rounded-control border border-input bg-popover opacity-0 [&_button]:size-7 group-hover:opacity-100 group-focus-within:opacity-100 has-[[aria-expanded=true]]:opacity-100 [@media(hover:none)]:opacity-100">{corner}</span>}
    </div>
  )
}

/** Nothing here: why, in one sentence, and the one thing to do. */
export function PageEmpty({ title, children, end, testId }: { title: ReactNode; children?: ReactNode; end?: ReactNode; testId?: string }): ReactNode {
  return (
    <div data-testid={testId} className="flex flex-col items-center gap-label-gap pt-16 pb-5 text-center">
      <Text as="p" size="reading" weight="semibold" shrink={false}>{title}</Text>
      {children && <Text as="p" tone="muted" shrink={false} className="max-w-95">{children}</Text>}
      {end && <span className="flex pt-2">{end}</span>}
    </div>
  )
}

/** An idea ready to be used: a name and what it does, in a wide button. */
export function PageIdea({ icon, name, detail, onClick, testId }: { icon: LucideIcon; name: string; detail: string; onClick(): void; testId?: string }): ReactNode {
  return (
    <button type="button" data-testid={testId} onClick={onClick} className="flex cursor-pointer items-center gap-3 rounded-field border border-border px-side-group py-3 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
      <PageMark icon={icon} />
      <span className="min-w-0 flex-1">
        <Text as="span" weight="medium" className="block">{name}</Text>
        <Text as="span" size="small" tone="muted" className="block">{detail}</Text>
      </span>
    </button>
  )
}

export function PageIdeas({ children }: { children: ReactNode }): ReactNode {
  return <div className="grid gap-nav-inset @min-[560px]:grid-cols-2">{children}</div>
}

/** At the end of a long list: when it comes into view the list goes on. */
export function PageRest({ onMore }: { onMore(): void }): ReactNode {
  const mark = useRef<HTMLDivElement>(null)
  const more = useRef(onMore)
  more.current = onMore
  useEffect(() => {
    if (!mark.current || typeof IntersectionObserver === 'undefined') return
    const watch = new IntersectionObserver((seen) => { if (seen.some((x) => x.isIntersecting)) more.current() }, { rootMargin: '300px' })
    watch.observe(mark.current)
    return () => watch.disconnect()
  }, [])
  return <div ref={mark} aria-hidden="true" className="h-1" />
}
