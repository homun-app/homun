// Fase design (DS2): LA TABELLA UNICA — la useranno «Collegati», «Uso e
// costi», «Attività» e ogni altra tabella dell'app. Prima ogni pagina ne
// aveva una con regole sue: in «Collegati» le intestazioni erano in
// MAIUSCOLETTO e il testo andava a capo («Tutti i / bot», «tramite /
// Composio»). Le regole, dalla spec: intestazioni text-caption grigie in tono
// normale · celle text-body · seconde righe text-small · righe da 52 px ·
// filetti tra le righe (e sotto le intestazioni) · NIENTE A CAPO nei valori
// brevi, troncati col testo intero al passaggio · scorrimento orizzontale
// DENTRO la tabella se la finestra è stretta.
//
// COME si ottengono:
//  - niente a capo: table-fixed con una <col> per colonna. Se la larghezza la
//    decide la <col> e non il contenuto, una cella non si allarga per far
//    stare il suo testo — e `truncate` lo chiude coi puntini. Le colonne
//    senza larghezza (grow) si dividono lo spazio che resta.
//  - il titolo intero al passaggio: `title` sulla riga di testo, quando il
//    contenuto è una stringa (un nodo non ha un «titolo intero» da mostrare).
//  - scorrimento dentro, mai nella pagina: la tabella è larga come il
//    contenitore e ALMENO la somma delle colonne (min-width: + 160 per ogni
//    colonna che cresce); sotto quella misura scorre il contenitore.
//  - i filetti: border-t sulla riga, border-b sulla riga delle intestazioni;
//    con border-collapse i due che si toccano sono uno.
//  - la riga che si apre: un <tr> con tabIndex, Invio e Spazio — SENZA
//    role="button". Il ruolo lo cambia per davvero: una riga che si dice
//    bottone esce dalla tabella, per gli aid. (FlatRow è un div, e il ruolo
//    serve; qui no.) Il suo anello del fuoco è esplicito e verso l'interno
//    (focus-visible:outline-2 con -outline-offset-2, nel colore --ring come
//    gli altri pezzi di components/ui): il contenitore scorre, dunque
//    ritaglia al proprio riquadro, e la riga è larga quanto il riquadro — un
//    anello fuori dal bordo, ai lati, sparirebbe.
//
// Dove stanno insieme una dimensione di testo e un colore si usa clsx, che
// concatena e basta: qui non c'è nulla da fondere. (cn, in lib/utils, conosce
// i token di DS1 dal commit 626750e2: il motivo era un cn che non li conosceva.)
import { isValidElement, useState, useRef, useEffect, type ReactNode } from 'react'
import { Maximize2 } from './glyphs'
import { Trans, useLingui } from '@lingui/react/macro'
import { Dialog, DialogTrigger, DialogContent, DialogTitle } from './dialog'
import { Button } from './button'
import { clsx } from 'clsx'
import { cn } from '../../lib/utils'

export interface DataTableColumn<Row> {
  id: string
  header: ReactNode
  cell: (row: Row) => ReactNode
  /** larghezza fissa della colonna in px (default 128) */
  width?: number
  /** la colonna si prende lo spazio che resta (minimo 160) */
  grow?: boolean
  /** l'allineamento della COLONNA: vale per l'intestazione e per le celle */
  align?: 'left' | 'right' | 'center'
  /** in a narrow place the column goes away: what it says stands under the main one, in a `Folded` */
  folds?: boolean
}

/** What the columns that fold say, shown only while they are away. */
export function Folded({ children }: { children: ReactNode }): ReactNode {
  return <span className="block text-small text-muted-foreground @min-[640px]/table:hidden">{children}</span>
}
const FOLDS = '@max-[640px]/table:hidden'

/** La larghezza di una colonna che non la dice. */
const DEFAULT_WIDTH = 128
/** Il minimo di una colonna che cresce: sotto questo, la tabella scorre. */
const GROW_MIN = 160

/**
 * Lo slot del leading nelle celle (logo o icona): lo stesso di FlatRow — 32
 * px, centrati. Un'icona da 16 e un logo da 32 mettono il testo alla stessa
 * ascissa, riga dopo riga.
 */
const SLOT = 'grid min-w-6 shrink-0 place-items-center'

/** Il testo intero da mostrare al passaggio: solo una stringa lo ha. */
const titleOf = (content: ReactNode): string | undefined => (typeof content === 'string' ? content : undefined)

export function DataTable<Row>({ columns, rows, rowKey, onRowClick, rowTestId, testId, empty, reading = false }: {
  /** Wrap document cells and keep headers in the caller's scroll area. */
  reading?: boolean
  columns: ReadonlyArray<DataTableColumn<Row>>
  rows: ReadonlyArray<Row>
  rowKey: (row: Row) => string
  /** se c'è, la riga si apre: cursore, hover tenue, tasto (Invio e Spazio fanno il clic) */
  onRowClick?: (row: Row) => void
  rowTestId?: (row: Row) => string
  /** il testid del contenitore che scorre */
  testId?: string
  /** cosa mostrare senza righe, al posto della tabella (senza: restano le intestazioni) */
  empty?: ReactNode
}): ReactNode {
  if (rows.length === 0 && empty !== undefined) return <>{empty}</>
  const openable = onRowClick !== undefined
  const minWidth = columns.reduce((sum, c) => sum + (c.folds ? 0 : c.grow ? GROW_MIN : c.width ?? DEFAULT_WIDTH), 0)
  return (
    <div className={reading ? 'w-full' : clsx('overflow-x-auto scroll-thin', columns.some((c) => c.folds) && '@container/table')} {...(testId ? { 'data-testid': testId } : {})}>
      <table className={reading ? 'w-full border-separate border-spacing-0 text-left text-body tabular-nums' : 'w-full table-fixed border-collapse text-left text-body tabular-nums'}
        style={reading ? undefined : { minWidth }}>
        {!reading && <colgroup>
          {columns.map((c) => <col key={c.id} className={c.folds ? FOLDS : undefined} style={c.grow ? undefined : { width: c.width ?? DEFAULT_WIDTH }} />)}
        </colgroup>}
        <thead className={reading ? 'sticky top-0 bg-card' : undefined}>
          <tr className="border-b border-border">
            {columns.map((c) => (
              <th
                key={c.id}
                scope="col"
                // clsx e non cn: qui stanno insieme text-caption e un colore (vedasi in testa)
                className={clsx(c.folds && FOLDS, 'py-item-pad align-middle font-normal text-body text-muted-foreground whitespace-nowrap',
                  c.align === 'right' ? 'pr-0' : 'pr-btn-inset', reading && 'border-b border-border', c.align === 'right' ? 'text-right' : c.align === 'center' ? 'text-center' : 'text-left')}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              className={cn(!reading && 'border-b border-border',
                openable && 'cursor-pointer transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring')}
              tabIndex={openable ? 0 : undefined}
              {...(rowTestId ? { 'data-testid': rowTestId(row) } : {})}
              onClick={openable ? () => onRowClick(row) : undefined}
              onKeyDown={openable ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  // lo spazio non deve far scorrere la pagina
                  e.preventDefault()
                  onRowClick(row)
                }
              } : undefined}
            >
              {columns.map((c) => (
                <td key={c.id} className={clsx(
                  c.folds && FOLDS,
                  reading ? 'py-item-pad align-top text-body border-b border-border break-words' : 'py-item-pad align-middle',
                  c.align === 'right' ? 'pr-0' : 'pr-btn-inset',
                  c.align === 'right' && 'text-right', c.align === 'center' && 'text-center'
                )}>
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/**
 * Una cella da UNA riga, troncata (niente a capo), col testo intero nel
 * title. `secondary`: la cella di dettaglio, text-small grigia (metadati,
 * seconda informazione). `leading`: logo o icona, nello slot da 32, sulla
 * stessa riga.
 */
export function Cell({ children, secondary, leading }: {
  children: ReactNode
  secondary?: boolean
  leading?: ReactNode
}): ReactNode {
  const text = (
    <span
      // clsx e non cn: con secondary stanno insieme text-small e un colore. In una riga flex
      // il testo deve poter restringersi (min-w-0) o `truncate` non avrebbe nulla da troncare
      className={clsx('block truncate', leading !== undefined && 'min-w-0 flex-1', secondary && 'text-small text-muted-foreground')}
      title={titleOf(children)}
    >
      {children}
    </span>
  )
  if (leading === undefined) return text
  return (
    <span className="flex items-center gap-row-gap">
      <span className={SLOT}>{leading}</span>
      {text}
    </span>
  )
}

/**
 * Una cella da DUE righe volute: il titolo text-body in peso medio (il
 * titolo di riga di DS1) e sotto la riga grigia text-small. Tutte e due
 * troncate, col titolo intero nel title quando sono stringhe. `leading`:
 * logo o icona nello slot da 32, accanto alle due righe. `secondaryTitle`
 * (R4 b20-ritocchi): il suggerimento della riga grigia quando è diverso dal
 * testo che mostra — il NOME del comando nella riga, il PERCORSO intero al
 * passaggio.
 */
export function CellStack({ primary, secondary, secondaryTitle, leading }: {
  primary: ReactNode
  secondary?: ReactNode
  secondaryTitle?: string
  leading?: ReactNode
}): ReactNode {
  const lines = (
    <span className={clsx('block', leading !== undefined && 'min-w-0 flex-1')}>
      <span className="block truncate text-body font-medium" title={titleOf(primary)}>{primary}</span>
      {secondary !== undefined && <span className="block truncate text-small text-muted-foreground" title={secondaryTitle ?? titleOf(secondary)}>{secondary}</span>}
    </span>
  )
  if (leading === undefined) return lines
  return (
    <span className="flex items-center gap-row-gap">
      <span className={SLOT}>{leading}</span>
      {lines}
    </span>
  )
}

// Keep the table local to the bubble. Offer the wider reader only when needed.
export function ReadingTable({ children, ...props }: React.ComponentPropsWithoutRef<'table'>) {
  const { t } = useLingui()
  const box = useRef<HTMLDivElement>(null)
  const [wide, setWide] = useState(false)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const el = box.current
    if (!el) return
    // Compare against the full row, including the space occupied by the trigger.
    // Measuring only the scroller would keep the button visible after a resize.
    const row = el.parentElement!
    const resize = new ResizeObserver(() => setWide(el.scrollWidth > row.clientWidth))
    resize.observe(row)
    resize.observe(el.querySelector('table')!)
    return () => resize.disconnect()
  }, [])
  const table = <table {...props} className="w-full border-collapse text-start">{children}</table>
  return <div className="flex w-full min-w-0 items-start">
    {(wide || open) && <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button icon variant="ghost" size="sm" className="order-last ms-1 text-muted-foreground" data-testid="expand-markdown-table"
          aria-label={t`Schermo intero`} title={t`Schermo intero`}>
          <Maximize2 className="size-4" aria-hidden="true" />
        </Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined} className="flex max-h-[90dvh] w-[95vw] max-w-[95vw] flex-col overflow-hidden">
        <DialogTitle className="sr-only"><Trans>Schermo intero</Trans></DialogTitle>
        <div dir={props.dir} tabIndex={0}
          className="scroll-thin mt-8 min-h-0 overflow-auto scroll-pt-12 [&_thead]:sticky [&_thead]:top-0 [&_thead]:z-10 [&_thead]:bg-background [&_thead]:shadow-[0_1px_var(--border)]">
          {table}
        </div>
      </DialogContent>
    </Dialog>}
    <div ref={box} dir={props.dir} tabIndex={wide ? 0 : undefined} className="min-w-0 flex-1 scroll-thin overflow-x-auto">{table}</div>
  </div>
}

/** The words of a cell, whatever wraps them. */
const words = (node: ReactNode): string => Array.isArray(node) ? node.map(words).join('')
  : isValidElement<{ children?: ReactNode }>(node) ? words(node.props.children)
  : typeof node === 'string' || typeof node === 'number' ? String(node) : ''

/** A time or a price stays on one line and takes only its own room, a sentence never less than 14 characters. */
export function ReadingCell(p: React.ComponentPropsWithoutRef<'td'>) {
  const short = words(p.children).length <= 14
  return (
    <td {...p} className={clsx(short ? 'whitespace-nowrap' : 'min-w-[14ch] max-w-[32ch] wrap-break-word', 'border-b border-border px-3 py-item-pad text-start align-top text-body first:ps-0')} />
  )
}
