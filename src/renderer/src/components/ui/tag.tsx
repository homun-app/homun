// K2 (fase conversione-chat): Tag — l'etichetta piccola di stato, accanto a
// un titolo («token scaduto», «in attesa», «eliminata»): parole del colore del
// loro tono, senza riquadro. Prima la si scriveva a
// mano dove serviva (la card di un'app, la memoria, il progresso del box),
// ognuna con le sue classi. Non è un bottone (Button), non è un filtro
// (FilterChips): si legge e basta.
import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'

export type TagTone = 'muted' | 'waiting' | 'error' | 'ok'

/** Il colore del testo, per tono. */
const TONE: Record<TagTone, string> = {
  muted: 'text-muted-foreground',
  waiting: 'text-waiting',
  error: 'text-destructive',
  ok: 'text-chart-2'
}

export function Tag({ tone = 'muted', className, testId, children }: {
  /** il tono: neutro (il default) · attesa · errore · riuscito */
  tone?: TagTone
  className?: string
  testId?: string
  children: ReactNode
}): ReactNode {
  return (
    <span
      data-slot="tag"
      className={cn('inline-flex shrink-0 items-center text-body', TONE[tone], className)}
      {...(testId ? { 'data-testid': testId } : {})}
    >
      {children}
    </span>
  )
}
