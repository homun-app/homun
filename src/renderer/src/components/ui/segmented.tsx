// C1 (fase linguaggio): Segmented — la scelta ESCLUSIVA in una pillola, alta
// 36: la scelta di UN'IMPOSTAZIONE («Sistema · Chiaro · Scuro», «Chiedi ·
// Automatico · Non chiedere»), non un filtro (quelli sono FilterChips).
// Porta al catalogo il pezzo che le Impostazioni chiamavano SettingsSegments,
// alla misura dei controlli di pagina; è un radiogroup con nome, la voce
// attiva piena, le altre grigie, ogni voce raggiungibile col Tab. Too many
// entries for the width scroll inside the pill, without a bar.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from './dropdown-menu'
import { ChevronDown } from './glyphs'
import { Icon } from './icon'

const ENTRY = 'inline-flex h-full min-w-0 shrink-0 items-center justify-center rounded-control px-3 text-body transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-45'

/**
 * I segmenti: due o più voci esclusive. `fill` divide la larghezza (il
 * segmento largo quanto il suo contenitore); senza, la pillola è larga
 * quanto le sue voci.
 */
export function Segmented<T extends string>({ options, value, onChange, label, fill, wide, disabled, testId, end }: {
  /** le voci, nell'ordine in cui si vedono */
  options: ReadonlyArray<{ value: T; label: ReactNode; testId?: string }>
  /** la voce attiva; null finché non si conosce */
  value: T | null
  onChange(value: T): void
  /** il nome accessibile del gruppo («Tema», «Quando chiedere») */
  label?: string
  /** le voci si dividono la larghezza che c'è */
  fill?: boolean
  /** as wide as its container, the entries at their own width */
  wide?: boolean
  /** nessuna voce si può scegliere (mentre lavora) */
  disabled?: boolean
  testId?: string
  /** what follows the entries inside the pill (the menu of SegmentedFit) */
  end?: ReactNode
}): ReactNode {
  return (
    <div
      role="radiogroup"
      {...(label ? { 'aria-label': label } : {})}
      {...(testId ? { 'data-testid': testId } : {})}
      className={cn('inline-flex h-row-side max-w-full overflow-x-auto [&::-webkit-scrollbar]:hidden items-center gap-1 rounded-segment border border-input p-seg-pad', (fill || wide) && 'flex w-full')}
    >
      {options.map((o) => {
        const active = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            {...(o.testId ? { 'data-testid': o.testId } : {})}
            className={cn(
              ENTRY,
              fill && 'flex-1',
              active ? 'bg-secondary' : 'hover:bg-accent'
            )}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        )
      })}
      {end}
    </div>
  )
}

/**
 * PURE: how many entries stay in the row. All of them when they fit; otherwise the first ones, with
 * room for a menu as wide as the longest name: the row does not move when the choice is in the menu.
 */
export function entriesThatFit(widths: readonly number[], room: number, gap: number, arrow: number): number {
  const all = widths.reduce((sum, w) => sum + w, 0) + gap * Math.max(0, widths.length - 1)
  if (all <= room) return widths.length
  let used = Math.max(0, ...widths) + arrow
  let count = 0
  for (const w of widths) {
    used += gap + w
    if (used > room) break
    count++
  }
  return Math.max(1, count)
}

/** The space the arrow of the menu takes beside its name. */
const ARROW = 24

type FitProps<T extends string> = {
  options: ReadonlyArray<{ value: T; label: string; testId?: string }>
  value: T
  onChange(value: T): void
  label: string
  /** the name of the menu that holds the entries without room («Altro») */
  more: string
  testId?: string
}

/** Segmented for a list that can be longer than the page: no entry is ever cut, those without room go in a menu at the end. */
export function SegmentedFit<T extends string>(props: FitProps<T>): ReactNode {
  // new names have new widths: measured again from the start
  return <Fit key={props.options.map((o) => o.label).join()} {...props} />
}

function Fit<T extends string>({ options, value, onChange, label, more, testId }: FitProps<T>): ReactNode {
  const box = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(options.length)
  useLayoutEffect(() => {
    const el = box.current
    const pill = el?.firstElementChild
    if (!el || !pill) return
    // the first render has every entry
    const widths = [...pill.children].map((c) => c.getBoundingClientRect().width)
    const css = getComputedStyle(pill)
    const px = (v: string): number => parseFloat(v) || 0
    const frame = px(css.paddingLeft) + px(css.paddingRight) + px(css.borderLeftWidth) + px(css.borderRightWidth)
    const fit = (): void => { if (el.clientWidth > 0) setShown(entriesThatFit(widths, el.clientWidth - frame, px(css.columnGap), ARROW)) }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const rest = options.slice(shown)
  const chosen = rest.find((o) => o.value === value)
  return (
    <div ref={box} className="w-full min-w-0">
      <Segmented options={options.slice(0, shown)} value={value} onChange={onChange} label={label} testId={testId}
        end={rest.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className={cn(ENTRY, 'gap-1', chosen ? 'bg-secondary' : 'hover:bg-accent')} {...(testId ? { 'data-testid': `${testId}-more` } : {})}>
                {chosen?.label ?? more}<Icon icon={ChevronDown} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(v as T)}>
                {rest.map((o) => <DropdownMenuRadioItem key={o.value} value={o.value} data-testid={o.testId}>{o.label}</DropdownMenuRadioItem>)}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )} />
    </div>
  )
}
