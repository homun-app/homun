// C1 (fase linguaggio): Switch — l'interruttore del catalogo, SOLO per
// acceso/spento (V5: l'interruttore Attivo di una riga). Il bottone è alto
// 32 (il controllo piccolo: il bersaglio), la pista 24 e la pallina 20, come
// l'interruttore che le Impostazioni già disegnavano: la forma passa al
// catalogo, il gesto resta.
import { cn } from '../../lib/utils'

/** L'interruttore: acceso/spento, nient'altro (le scelte sono Segmented). */
export function Switch({ checked, onChange, disabled, label, testId, className }: {
  checked: boolean
  onChange(v: boolean): void
  disabled?: boolean
  /** il nome accessibile dell'interruttore («Attivo», «Tutti i bot») */
  label: string
  testId?: string
  className?: string
}): React.ReactNode {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      {...(testId ? { 'data-testid': testId } : {})}
      className={cn('relative h-5.5 w-9 shrink-0 cursor-pointer rounded-full transition-colors before:absolute before:-inset-x-0.5 before:-inset-y-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring', checked ? 'bg-primary' : 'bg-input', disabled && 'pointer-events-none opacity-45', className)}
      onClick={() => onChange(!checked)}
    >
      <span className={`absolute top-seg-pad left-seg-pad size-4 rounded-full bg-primary-foreground transition-transform ${checked ? 'translate-x-3.5' : ''}`} />
    </button>
  )
}
