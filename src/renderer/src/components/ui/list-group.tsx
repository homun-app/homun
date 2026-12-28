// C1 (fase linguaggio): ListGroup — il gruppo di righe a filo: il titolo di
// sezione e le righe DIVISE DA UN FILETTO. Prende il posto di SettingsGroup e
// FlatList: NESSUN riquadro grigio attorno alle righe, né nelle pagine né
// nelle Impostazioni — la sezione si riconosce dal titolo, la riga dal segno.
import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'

/**
 * Il gruppo: un titolo di sezione (text-caption grigio, peso 500) con la sua
 * azione a destra, e sotto le righe a filo — un filetto fra l'una e l'altra,
 * nessuno spazio né riquadro. La distanza fra un gruppo e l'altro la decide
 * chi li elenca (Stack gap-section).
 */
export function ListGroup({ titolo, azione, inset = false, children, className, testId }: {
  /** il titolo di sezione: un'etichetta corta («Bot che lo usano») */
  titolo?: ReactNode
  /** l'azione del titolo, a destra («Mostra tutto») */
  azione?: ReactNode
  /** the title starts on the text of the rows below (12 px in): for clickable rows, whose hover needs its own air */
  inset?: boolean
  children: ReactNode
  className?: string
  testId?: string
}): ReactNode {
  return (
    <div className={cn('flex flex-col gap-1', className)} {...(testId ? { 'data-testid': testId } : {})}>
      {(titolo !== undefined || azione !== undefined) && (
        <div className="flex items-center justify-between gap-3">
          {titolo !== undefined && <h3 className={cn('text-label text-muted-foreground', inset && 'px-3')}>{titolo}</h3>}
          {azione !== undefined && <span className="flex shrink-0 items-center gap-2">{azione}</span>}
        </div>
      )}
      <div className="[&>:not([role=button]):not(:last-child)]:border-b [&>[role=button]+[role=button]]:mt-1">{children}</div>
    </div>
  )
}
