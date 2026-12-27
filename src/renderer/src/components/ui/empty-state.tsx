// C1 (fase linguaggio): EmptyState — lo stato vuoto del catalogo:
// il titolo, la frase che dice COSA fare (non la descrizione della
// pagina, che sotto il titolo non ci sta più: la frase va qui o nell'aiuto).
import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'

/** Lo stato vuoto: titolo · frase · (azione facoltativa). */
export function EmptyState({ titolo, frase, azione, className, testId }: {
  /** il titolo dello stato vuoto */
  titolo: ReactNode
  /** la frase che dice cosa fare (qui sta la descrizione che non entra nella testata) */
  frase?: ReactNode
  /** l'azione che risolve («Creane una») */
  azione?: ReactNode
  className?: string
  testId?: string
}): ReactNode {
  return (
    <div
      className={cn('flex flex-col items-center gap-1.5 px-6 py-empty text-center', className)}
      {...(testId ? { 'data-testid': testId } : {})}
    >
      <p className="text-chat font-medium">{titolo}</p>
      {frase !== undefined && <p className="mx-auto max-w-[46ch] text-chat text-muted-foreground">{frase}</p>}
      {azione !== undefined && <div className="pt-1.5">{azione}</div>}
    </div>
  )
}
