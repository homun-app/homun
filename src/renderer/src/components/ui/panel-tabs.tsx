// The first line of a right column (mockups approved on 29 December 2026): its tabs, the way to add
// the missing ones, and the two commands of the column at the end. A tab never changes its width under
// the pointer: the cross takes the place of its icon.
import { useEffect, useRef, type ReactNode } from 'react'
import { useLingui } from '@lingui/react/macro'
import type { LucideIcon } from 'lucide-react'
import { cn } from '../../lib/utils'
import { Button } from './button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './dropdown-menu'
import { Maximize2, Minimize2, PanelRight, Plus, X } from './glyphs'
import { Icon } from './icon'
import { PanelIcon } from './side-panel'

export interface PanelTab<T extends string> {
  id: T
  label: string
  icon: LucideIcon
  /** names the button that closes it; without, the tab stays */
  close?: string
  /** a state on the icon: the class of its colour and its name */
  dot?: { tone: string; label: string }
  /** how many wait for you */
  count?: number
  testId?: string
}

/** From this many tabs on, the closed ones are only their icon. */
const NARROW = 3

export function PanelTabs<T extends string>({ label, value, tabs, onChange, onClose, add, addTestId }: {
  label: string
  value: T
  tabs: ReadonlyArray<PanelTab<T>>
  onChange(id: T): void
  onClose(id: T): void
  /** what the plus can open; with nothing left it goes away */
  add: ReadonlyArray<{ id: string; label: string; icon: LucideIcon; testId?: string; onSelect(): void }>
  addTestId?: string
}): ReactNode {
  const { t } = useLingui()
  const row = useRef<HTMLDivElement>(null)
  const closed = useRef(false)
  // what had the focus went away with its tab: the open one takes it
  useEffect(() => {
    if (closed.current) row.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true })
    closed.current = false
  }, [value, tabs.length])
  const shut = (id: T): void => { closed.current = true; onClose(id) }
  const onKey = (e: React.KeyboardEvent, i: number): void => {
    const tab = tabs[i]!
    if (tab.close && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); shut(tab.id); return }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const next = (i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length
    onChange(tabs[next]!.id)
    row.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus()
  }
  return (
    <div className="contents">
      <div ref={row} role="tablist" aria-label={label} className="flex min-w-0 items-center gap-1">
        {tabs.map((tab, i) => {
          const active = tab.id === value
          const named = active || tabs.length < NARROW
          return (
            <span key={tab.id} role="presentation" className={cn('group relative flex h-chip shrink-0 rounded-control', active ? 'text-foreground ring-1 ring-inset ring-input' : 'text-muted-foreground hover:bg-accent')}>
              <button type="button" role="tab" data-testid={tab.testId} aria-selected={active} aria-label={named ? undefined : tab.label} title={named ? undefined : tab.label}
                aria-keyshortcuts={tab.close && 'Delete'} tabIndex={active ? 0 : -1} onClick={() => onChange(tab.id)} onKeyDown={(e) => onKey(e, i)}
                className="no-drag flex cursor-pointer items-center gap-label-gap whitespace-nowrap rounded-control px-item-pad text-body focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
                <span className={cn('relative block', tab.close && 'group-hover:opacity-0')}>
                  <Icon icon={tab.icon} className="size-4" />
                  {tab.dot && <span role="img" aria-label={tab.dot.label} title={tab.dot.label} data-testid={tab.testId && `${tab.testId}-dot`}
                    className={cn('absolute -right-1 -top-1 size-2 rounded-full ring-2 ring-background', tab.dot.tone)} />}
                </span>
                {named && <span>{tab.label}</span>}
                {!!tab.count && <PanelCount>{tab.count}</PanelCount>}
              </button>
              {tab.close && <button type="button" tabIndex={-1} aria-label={tab.close} title={tab.close} onClick={() => shut(tab.id)}
                className="no-drag absolute left-1 top-1 grid size-5.5 cursor-pointer place-items-center rounded-badge text-foreground opacity-0 hover:bg-secondary group-hover:opacity-100">
                <Icon icon={X} className="size-3.5" />
              </button>}
            </span>
          )
        })}
      </div>
      {add.length > 0 && <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" icon className="no-drag size-chip" data-testid={addTestId} aria-label={t`Aggiungi una scheda`} title={t`Aggiungi una scheda`}><Icon icon={Plus} className="size-4" /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {add.map((a) => <DropdownMenuItem key={a.id} data-testid={a.testId} onSelect={a.onSelect}><Icon icon={a.icon} />{a.label}</DropdownMenuItem>)}
        </DropdownMenuContent>
      </DropdownMenu>}
    </div>
  )
}

/** How many wait for you, in the colour of waiting. */
export function PanelCount({ className, children, ...rest }: React.ComponentProps<'span'>): ReactNode {
  return <span {...rest} className={cn('grid h-4.5 min-w-4.5 place-items-center rounded-full bg-waiting/14 px-1 text-caption font-medium tabular-nums text-waiting', className)}>{children}</span>
}

/** The right end of the line: the column as wide as the window, and its way out. */
export function PanelTabsEnd({ wide, onWide, onClose }: { wide: boolean; onWide?(): void; onClose(): void }): ReactNode {
  const { t } = useLingui()
  return (
    <div className="ml-auto flex shrink-0 gap-1">
      {onWide && <PanelIcon icon={wide ? Minimize2 : Maximize2} label={wide ? t`Riduci il pannello` : t`Ingrandisci il pannello`} aria-pressed={wide} onClick={onWide} />}
      <PanelIcon icon={PanelRight} label={t`Chiudi il pannello`} testId="bot-panel-close" onClick={onClose} />
    </div>
  )
}
