// C1 (fase linguaggio): Card — LA superficie del catalogo: una forma sola
// (rounded-surface, bordo, fondo card, senza ombra) per le card in chat e le
// schede della griglia. Chi ci mette DENTRO decide il ritmo (Stack); la forma
// la decide il catalogo.
import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'

export type CardPadding = 'none' | 'block'

const PAD: Record<CardPadding, string> = {
  none: '',
  block: 'px-card-inset py-4'
}

/** La superficie: una forma sola per le card in chat e le schede della griglia. */
export function Card({ padding = 'block', soft, children, className, testId, ...rest }: {
  /** il respiro interno: block 16 sopra e sotto, 18 ai lati (default) · none (chi lo decide da sé) */
  padding?: CardPadding
  /** a grey ground without a border, for what explains a choice */
  soft?: boolean
  children: ReactNode
  className?: string
  testId?: string
} & React.HTMLAttributes<HTMLDivElement>): ReactNode {
  return (
    <div
      className={cn(soft ? 'rounded-choice bg-muted px-4 py-btn-inset' : ['rounded-surface border border-input bg-card', PAD[padding]], className)}
      {...(testId ? { 'data-testid': testId } : {})}
      {...rest}
    >
      {children}
    </div>
  )
}
