// C1 (fase linguaggio): FilterChips — LE pillole di filtro della barra, in
// tre varianti chiuse (niente più FilterPill né Button shape="pill" usati
// come filtro, e i <select> di Libreria diventano pillole-menu):
//   · scelta  — la scelta SINGOLA con il conteggio («Tutte · 12»);
//   · menu    — la pillola che apre un menu («Bot: tutti ▾»);
//   · interruttore — la pillola che ACCENDE un filtro («Archiviati»).
// Sono FILTRI: la scelta di un'impostazione è Segmented.
import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '../../lib/utils'
import { Button } from './button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './dropdown-menu'

/**
 * La pillola di scelta singola:
 *  · `default` (barra delle pagine): accesa è piena (`primary`), spenta `secondary`, testo caption;
 *  · `quiet` (pannello laterale — Libreria e sotto-schede del Computer, L2): accesa `secondary`, spenta `ghost`, testo body.
 */
export function FilterChipsScelta({ active, count, variant = 'default', onSelect, children, testId }: {
  active: boolean
  /** il conteggio accanto all'etichetta («Tutte · 12») */
  count?: number
  /** `default` nella toolbar delle pagine · `quiet` nel pannello laterale (Libreria e sotto-schede Computer) */
  variant?: 'default' | 'quiet'
  onSelect(): void
  children: ReactNode
  testId?: string
}): ReactNode {
  const quiet = variant === 'quiet'
  return (
    <Button
      variant={quiet ? (active ? 'secondary' : 'ghost') : (active ? 'primary' : 'secondary')}
      shape="pill"
      size="sm"
      className={quiet ? 'h-7 px-row-inset text-small' : 'text-caption'}
      aria-pressed={active}
      data-active={active ? 'true' : undefined}
      {...(testId ? { 'data-testid': testId } : {})}
      onClick={onSelect}
    >
      {children}
      {count !== undefined && <span> · {count}</span>}
    </Button>
  )
}

/** La riga orizzontale delle pillole (`gap-1`): Libreria e sotto-schede Computer condividono lo stesso contenitore (L2). `bleed`: lo sfondo sporge a sinistra di `--spacing-row-inset` così il testo della prima pillola sta su L (G1). */
export function FilterChipsRow({ children, bleed = false, className, testId }: {
  children: ReactNode
  bleed?: boolean
  className?: string
  testId?: string
}): ReactNode {
  return (
    <div className={cn('flex items-center gap-1', bleed && '-ml-row-inset', className)} {...(testId ? { 'data-testid': testId } : {})}>
      {children}
    </div>
  )
}

/** La pillola che apre un menu: il valore scelto si vede, il menu decide. */
export function FilterChipsMenu<T extends string>({ label, value, options, onSelect, testId }: {
  /** il nome del filtro («Bot») */
  label: ReactNode
  /** il valore scelto («tutti»); null = nessuna scelta */
  value: T | null
  options: ReadonlyArray<{ value: T; label: ReactNode }>
  onSelect(value: T): void
  testId?: string
}): ReactNode {
  const scelto = options.find((o) => o.value === value)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        {...(testId ? { 'data-testid': testId } : {})}
        className="inline-flex h-control-sm shrink-0 items-center gap-1 rounded-full bg-muted px-3 text-caption text-foreground transition hover:bg-muted/70 aria-expanded:bg-foreground aria-expanded:font-medium aria-expanded:text-background"
      >
        {label}{scelto ? `: ${scelto.label}` : ''} <ChevronDown className="size-4" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {options.map((o) => (
          <DropdownMenuItem key={String(o.value)} onClick={() => onSelect(o.value)}>
            {o.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * La pillola-interruttore: accende o spegne UN filtro («Archiviati»). Il
 * `count` è il conteggio accanto all'etichetta («Da sistemare · 2»), come
 * quello della pillola di scelta — fase linguaggio-ritocchi (R3): l'unica
 * cosa che resta fuori dal menu quando le scelte sono tante.
 * `variant` (fase comandi leggibili, C8.3): `default` nella barra delle pagine
 * (accesa `primary`); `quiet` nella riga delle pillole del pannello laterale
 * — le sotto-schede del Computer — con la STESSA misura della pillola di
 * scelta qui accanto (28 px, `small`, accesa `secondary`, spenta `ghost`), così
 * un filtro che sta in quella riga non è un terzo livello di navigazione.
 */
export function FilterChipsInterruttore({ active, count, onToggle, children, testId, variant = 'default', className }: {
  active: boolean
  /** il conteggio accanto all'etichetta («Da sistemare · 2») */
  count?: number
  onToggle(): void
  children: ReactNode
  testId?: string
  /** `default` nella toolbar delle pagine · `quiet` nella riga delle pillole del pannello laterale (sotto-schede del Computer) */
  variant?: 'default' | 'quiet'
  className?: string
}): ReactNode {
  const quiet = variant === 'quiet'
  return (
    <Button
      variant={quiet ? (active ? 'secondary' : 'ghost') : (active ? 'primary' : 'secondary')}
      shape="pill"
      size="sm"
      className={cn(quiet ? 'h-7 px-row-inset text-small' : 'text-caption', className)}
      aria-pressed={active}
      {...(testId ? { 'data-testid': testId } : {})}
      onClick={onToggle}
    >
      {children}
      {count !== undefined && <span> · {count}</span>}
    </Button>
  )
}
