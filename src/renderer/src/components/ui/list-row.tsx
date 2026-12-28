// C1 (fase linguaggio): ListRow — LA riga di elenco dell'app, un solo oggetto
// per ogni elenco: segno · titolo · sottotititolo · metadato · azione. Prende
// il posto di SettingsRow, AppRow, YourRow e delle righe scritte a mano in
// Libreria, Attività e Da approvare: stesse misure ovunque (min-h-row 52 col
// segno, 40 senza; respiro py-row-pad; segno nella casa da 32, così il testo
// parte sempre dalla stessa ascissa).
// Le REGOLE dell'azione: in una riga è sempre Button variant="secondary"
// size="sm"; Switch solo per acceso/spento; i link di testo spariscono.
import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'

/**
 * Una riga di elenco. `clickable` (o `onClick`) la rende un bottone — come le
 * righe di sempre, un div con ruolo e tasto, NON un <button>: dentro possono
 * starci interruttori e selettori (HTML valido). `below` sta SOTTO la riga,
 * alla stessa ascissa del titolo (il motivo per esteso di un collegamento
// che non è partito, il conflitto da decidere).
 */
export function ListRow({ segno, naturalSign, titolo, sottotitolo, preview, metadato, azione, below, onClick, clickable, testId, className }: {
  /** il segno che precede il titolo: un'icona, un logo, un puntino, la mascotte */
  segno?: ReactNode
  /** Search leaves exactly one row gap after the mark. */
  naturalSign?: boolean
  titolo: ReactNode
  /** la riga grigia sotto il titolo */
  sottotitolo?: ReactNode
  preview?: boolean
  /** il dato grigio a destra, prima dell'azione (la data, il conteggio) */
  metadato?: ReactNode
  /** l'azione a destra: Button secondary sm, Switch, o chi per lei */
  azione?: ReactNode
  /** ciò che sta sotto la riga, all'ascissa del titolo */
  below?: ReactNode
  onClick?(): void
  /** la riga si può aprire: cursore e hover tenue */
  clickable?: boolean
  testId?: string
  className?: string
}): ReactNode {
  const conSegno = segno !== undefined
  const apribile = Boolean(clickable || onClick)
  const corpo = (
    <>
      {conSegno && <span className={cn('grid shrink-0 place-items-center', !naturalSign && 'min-w-6')}>{segno}</span>}
      <span className="min-w-0 flex-1">
        <span className={apribile ? 'block truncate text-chat font-medium' : 'block truncate text-chat'}>{titolo}</span>
        {sottotitolo !== undefined && <span className={cn('text-muted-foreground', apribile ? 'text-body' : 'pt-0.5 text-small', preview ? 'line-clamp-2 wrap-anywhere' : 'block truncate')}>{sottotitolo}</span>}
      </span>
      {metadato !== undefined && <span className={cn('shrink-0 text-small text-muted-foreground', !apribile && 'ml-2')}>{metadato}</span>}
      {azione !== undefined && <span className={cn('flex min-w-0 shrink-0 items-center justify-end gap-2', !apribile && metadato === undefined && 'ml-2')}>{azione}</span>}
    </>
  )
  const cls = cn(
    'flex w-full items-center gap-row-gap',
    apribile ? 'cursor-pointer rounded-field px-3 py-item-pad text-start transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring' : 'py-row-pad',
    className
  )
  const extra = testId ? { 'data-testid': testId } : {}
  const riga = apribile
    ? (
        <div
          role="button"
          tabIndex={0}
          className={cls}
          {...extra}
          onClick={onClick}
          onKeyDown={(e) => {
            // a key pressed on a button inside the row belongs to that button
            if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault()
              onClick?.()
            }
          }}
        >
          {corpo}
        </div>
      )
    : <div className={cls} {...extra}>{corpo}</div>
  if (below === undefined) return riga
  return (
    <div {...extra}>
      {riga}
      <div className={cn('flex gap-row-gap pb-3', apribile && 'px-3')}>
        {conSegno && <span className="w-6 shrink-0" aria-hidden="true" />}
        <div className="min-w-0 flex-1">{below}</div>
      </div>
    </div>
  )
}
