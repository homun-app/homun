// C1 (fase linguaggio): SearchField — L'UNICA ricerca dell'app. Il campo con
// la lente, 36 px (h-control), il fondo tenue e il raggio dei controlli: le
// pagine non scrivono più la loro ricerca (ognuna con la sua misura e il suo
// fondo), chiedono questa. Il valore è controllato: la pagina decide il filtro.
import { useLingui } from '@lingui/react/macro'
import { Search } from './glyphs'
import { Icon } from './icon'
import { cn } from '../../lib/utils'

/** La ricerca dell'app: lente · campo · (il risultato lo conta la pagina). */
export function SearchField({ value, onChange, placeholder, ariaLabel, className, testId, autoFocus, compact, bare, onEnter }: {
  value: string
  onChange(v: string): void
  placeholder?: string
  /** il nome accessibile («Cerca tra plugin e skill») */
  ariaLabel?: string
  className?: string
  testId?: string
  autoFocus?: boolean
  compact?: boolean
  /** senza casa: il campo è già la testata di chi la usa (la finestra «Cerca») */
  bare?: boolean
  onEnter?(): void
}): React.ReactNode {
  const { t } = useLingui()
  return (
    <label className={cn('flex items-center', bare ? 'h-control min-w-0 flex-1 gap-nav-inset text-chat' : 'h-row-side w-72 shrink-0 gap-2 rounded-field border border-input bg-popover px-nav-inset text-body transition-colors focus-within:border-ring', compact && 'w-full min-w-0 shrink', className)}>
      {bare
        ? <Icon icon={Search} className="shrink-0 text-muted-foreground" />
        : <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
      <input
        type="search"
        data-slot="input"
        // la ricerca compatta tiene la crocetta del sistema per svuotarla
        className={cn('min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground', bare ? 'text-chat' : 'text-body', !compact && '[&::-webkit-search-cancel-button]:hidden')}
        {...(testId ? { 'data-testid': testId } : {})}
        {...(ariaLabel ? { 'aria-label': ariaLabel } : {})}
        placeholder={placeholder ?? t`Cerca`}
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) onEnter?.() }}
      />
    </label>
  )
}
