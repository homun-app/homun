// Fase design (DS1, DS4): il CAMPO di testo dell'interfaccia — un controllo
// (36 px di default, h-control; nelle righe delle impostazioni 32, con una
// classe in più che vince), il raggio dei controlli, il testo del corpo. Le
// pagine non gli scrivono stile locale: al più la misura (h-control-sm) e la
// larghezza. L'anello del fuoco solo da tastiera (focus-visible:), lo stesso
// del pezzo Button. `dashed` (K4a, fase conversione-chat) è il bordo
// tratteggiato della risposta libera sotto le scelte di una domanda.
import * as React from 'react'
import { cn } from '../../lib/utils'

/** Le classi del campo: le stesse per Input e Select, così su una riga hanno la stessa altezza e lo stesso corpo del testo. */
export const FIELD_CLASS =
  'flex min-w-0 rounded-field border border-input bg-popover px-3 text-body transition-colors outline-none disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-45 focus-visible:border-ring aria-invalid:border-destructive'

function Input({ className, type, dashed = false, ...props }: React.ComponentProps<'input'> & {
  /**
   * K4a (fase conversione-chat): il bordo TRATTEGGIATO — la risposta LIBERA
   * sotto le scelte di una domanda in chat («Scrivi tu…»): un campo che non è
   * una delle scelte (ChoiceRow). Stesso campo, stesso anello del fuoco.
   */
  dashed?: boolean
}) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'h-field w-full py-1 file:inline-flex file:h-7 file:border-0 file:bg-transparent file:font-medium file:text-foreground placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground',
        FIELD_CLASS,
        dashed && 'border-dashed',
        className
      )}
      {...props}
    />
  )
}

export { Input }
