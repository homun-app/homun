// PP4 (fase plugin-pulita): le righe A FILO — il pezzo riusabile con cui la
// pagina Plugin e la sua scheda smettono di essere «un muro di contenitori».
// Nessun fondo, nessun riquadro: le righe si seguono separate da un filetto,
// con respiro verticale, e l'hover tenue c'è SOLO dove si può cliccare.
// Slot: leading (icona o logo), title, subtitle? (la riga grigia), trailing?
// (l'azione o l'interruttore, a destra). Solo token già usati dall'app
// (border, muted, muted-foreground, foreground): chiaro e scuro. La 0.3.2 lo
// userà nel resto dell'app; SettingsGroup / SettingsRow non si toccano.
//
// Fase design (DS2): le misure sono quelle di DS1, che stanno in un posto
// solo (styles.css). Prima erano scritte a mano (15px, 13px, py-3, gap-3) e
// la guardia non le lascia più scrivere. Dalla spec: «riga di elenco: altezza
// minima 52 px (con icona/logo) o 40 px (solo testo), padding verticale
// 12 px, 12 px tra icona e testo»; pesi «500 etichette e titoli di riga».
// PERCHÉ lo slot da 32 (grid size-8) intorno al leading: può essere un'icona
// (size-4) o un logo (size-8) — dentro la stessa casa il testo parte sempre
// dalla stessa ascissa, e la riga non cambia aspetto secondo ciò che le
// passa il chiamante. Lo slot c'è SOLO con il leading, ed è il leading a
// decidere se la riga è da 52 (min-h-row) o da 40 (min-h-row-text).
import type { ReactNode } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import { Button } from './button'
import { Text } from './text'
import { cn } from '../../lib/utils'

/** L'elenco a filo: un filetto tra una riga e l'altra. `bleed` (G1): estende di 8 px a sinistra e destra così gli sfondi sporgono fuori da L e R. */
export function FlatList({ children, bleed = false, className, testId }: {
  children: ReactNode
  bleed?: boolean
  className?: string
  testId?: string
}): ReactNode {
  return (
    <div className={cn('divide-y divide-border/50', bleed && '-mx-row-inset', className)} {...(testId ? { 'data-testid': testId } : {})}>
      {children}
    </div>
  )
}

/**
 * Una riga a filo. `clickable` (o `onClick`) la rende un bottone: come le
 * righe di sempre della pagina, un div con ruolo e tasto — non un <button>,
 * perché dentro possono starci interruttori e selettori (un interruttore in
 * un bottone non è HTML valido). Invio e spazio fanno quello che fa il clic.
 */
export function FlatRow({ leading, title, subtitle, trailing, detail, onClick, clickable, size = 'default', inset = false, testId, className }: {
  leading?: ReactNode
  title: ReactNode
  /** la seconda riga: `small` grigia nel default; nella compatta `caption` grigia e la riga diventa alta quanto il contenuto */
  subtitle?: ReactNode
  trailing?: ReactNode
  /** G5 (fase gerarchia-pannello): dettaglio espanso sotto la riga (4 px sotto, testo sulla x del testo della riga, sfondo che sporge di 8 a sinistra e finisce su R, 8 px sotto) */
  detail?: ReactNode
  onClick?(): void
  /** la riga si può aprire: cursore e hover tenue */
  clickable?: boolean
  /** fase colonna-destra: default (52/40 px) o compact (36 px, icona 16 px, testo body/400); nella compatta il `subtitle` è la seconda riga */
  size?: 'default' | 'compact'
  /** G1/L3: rientro orizzontale di 8 px (px-row-inset) e angoli rounded-control per l'hover che sporge da L e R */
  inset?: boolean
  testId?: string
  className?: string
}): ReactNode {
  const compact = size === 'compact'
  // compatta con la seconda riga (fase comandi leggibili, C8 — chi ha fatto il comando: un
  // aiutante, un altro bot): alta quanto il contenuto, 2 linee (body 20 + caption 16) e lo stesso
  // padding sopra e sotto (6 + 6 → 48); icona e ora restano centrate sulla PRIMA riga di testo (G2)
  const twoLine = compact && subtitle !== undefined
  const conLeading = leading !== undefined
  const body = (
    <>
      {conLeading && (
        <span
          className={
            compact
              ? (twoLine ? 'grid h-5 w-4 shrink-0 place-items-center self-start text-muted-foreground' : 'grid size-4 shrink-0 place-items-center text-muted-foreground')
              : 'grid size-8 shrink-0 place-items-center'
          }
        >
          {leading}
        </span>
      )}
      <span className="min-w-0 flex-1">
        {/* Stringhe fisse, NON cn(): qui non c'è nulla da fondere, si scrivono
            e basta (una riga grigia resta text-body anche davanti al colore). */}
        <span className={compact ? 'block truncate text-body font-normal text-foreground' : 'block truncate text-body font-medium'}>{title}</span>
        {subtitle !== undefined && (
          <span className={compact ? 'block truncate text-caption text-muted-foreground' : 'block truncate text-small text-muted-foreground'}>{subtitle}</span>
        )}
      </span>
      {trailing !== undefined && (
        <span
          className={
            compact
              ? (twoLine ? 'flex h-5 min-w-0 shrink-0 items-center justify-end gap-2 self-start tabular-nums' : 'flex min-w-0 shrink-0 items-center justify-end gap-2 tabular-nums')
              : 'flex min-w-0 shrink-0 items-center justify-end gap-2'
          }
        >
          {trailing}
        </span>
      )}
    </>
  )
  const cls = cn(
    compact
      ? (twoLine ? 'flex min-h-row-nav w-full items-start gap-2 py-1.5' : 'flex h-row-nav w-full items-center gap-2')
      : 'flex w-full items-center gap-row-gap py-row-pad',
    !compact && (conLeading ? 'min-h-row' : 'min-h-row-text'),
    inset && 'rounded-control px-row-inset',
    (clickable || onClick) && 'cursor-pointer transition hover:bg-muted/50',
    className
  )
  const extra = {
    ...(testId ? { 'data-testid': testId } : {}),
    ...(compact ? { 'data-flat-row': 'compact' } : {})
  }
  const detailNode = detail !== undefined ? (
    <div
      data-flat-row-detail
      className={cn(
        'mt-1 mb-2 mr-row-inset max-h-56 overflow-y-auto scroll-thin rounded-control bg-muted/40 py-2 pr-3',
        conLeading ? 'pl-8' : 'pl-row-inset'
      )}
    >
      {detail}
    </div>
  ) : null
  if (clickable || onClick) {
    const row = (
      <div
        role="button"
        tabIndex={0}
        className={cls}
        {...extra}
        onClick={onClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onClick?.()
          }
        }}
      >
        {body}
      </div>
    )
    if (detailNode) return <>{row}{detailNode}</>
    return row
  }
  const row = <div className={cls} {...extra}>{body}</div>
  if (detailNode) return <>{row}{detailNode}</>
  return row
}

// Shared tracks keep the header and expandable rows aligned, even with one item.
export function ScheduleLine({ name, owner, when, toggle, expanded }: {
  name: ReactNode
  owner: ReactNode
  when: ReactNode
  toggle?: () => void
  expanded?: boolean
}) {
  const grid = 'grid w-full grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(8rem,0.7fr)_1rem] items-center gap-row-gap px-row-inset text-start'
  const cells = <>
    <span className="min-w-0 wrap-anywhere">{name}</span>
    <span className="flex min-w-0 items-center gap-2 wrap-anywhere">{owner}</span>
    <span className="flex min-w-0 flex-wrap items-baseline justify-end gap-x-2 text-end tabular-nums">{when}</span>
  </>
  if (!toggle) return <div className={cn(grid, 'py-2 text-caption text-muted-foreground')}>{cells}</div>
  return <button type="button" onClick={toggle} aria-expanded={expanded}
    className={cn(grid, 'min-h-row cursor-pointer py-row-pad text-body transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring')}>
    {cells}
    <span className={cn('text-muted-foreground', expanded && 'rotate-90')}>
      <ChevronRight className="size-4" aria-hidden="true" />
    </span>
  </button>
}

/** A multiline choice keeps the same text width when the selection changes. */
export function ChoiceRow({ label, description, selected, disabled, onClick, testId }: {
  label: ReactNode
  description: ReactNode
  selected: boolean
  disabled?: boolean
  onClick: () => void
  testId?: string
}) {
  return (
    <Button variant="ghost" aria-pressed={selected} data-testid={testId}
      disabled={disabled} onClick={onClick}
      className="h-auto w-full items-start gap-2 rounded-control px-3 py-2 whitespace-normal text-start font-normal text-foreground">
      <span className="flex min-w-0 flex-1 flex-col gap-1 wrap-anywhere">
        <Text as="span" weight="medium">{label}</Text>
        <Text as="span" size="caption" tone="muted">{description}</Text>
      </span>
      <span className="mt-1 size-4 shrink-0" aria-hidden="true">
        {selected && <Check className="size-4" />}
      </span>
    </Button>
  )
}
