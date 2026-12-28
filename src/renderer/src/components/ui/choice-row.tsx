// K4a (fase conversione-chat): ChoiceRow — LA RIGA-SCELTA di una domanda in
// chat (WidgetCard): una risposta possibile, alta quanto un controllo (32),
// col bordo e il raggio dei bottoni, con la sua LETTERA nel quadratino.
// Prima la scriveva a mano la card della domanda, con le sue classi; nessun
// pezzo del catalogo faceva al caso suo — ListRow è la riga che si APRE,
// Segmented la scelta in una pillola, Button un'azione — così la riga-scelta
// entra nel catalogo.
// Tre stati, chiusi:
//   · normale   il bordo, al passaggio il fondo di ogni riga;
//   · scelta    (le domande a più risposte) il fondo della voce scelta: la risposta è
//               tra quelle scelte, e lo dice anche ad aria-pressed;
//   · primaria  piena (verde): la risposta che il bot raccomanda — solo
//               nelle domande a risposta sola.
// È un <button>: l'anello del fuoco SOLO da tastiera (focus-visible:), quello
// del sistema, staccato della larghezza dell'offset.
import * as React from 'react'
import { cn } from '../../lib/utils'
import { ChevronRight } from './glyphs'
import { Text } from './text'

export function ChoiceRow({ lettera, scelta, primaria = false, example, className, children, ...props }: React.ComponentProps<'button'> & {
  /** First chat: an example below the topic and a chevron in place of a letter. */
  example?: React.ReactNode
  /** la lettera (o il segno) nel quadratino da 20, davanti alla risposta */
  lettera?: React.ReactNode
  /** le domande a più risposte: questa risposta è tra quelle scelte (il fondo della voce scelta). Nelle domande a risposta sola non si dà */
  scelta?: boolean
  /** la risposta raccomandata dal bot: piena. Solo nelle domande a risposta sola */
  primaria?: boolean
}) {
  return (
    <button
      type="button"
      data-slot="choice-row"
      aria-pressed={scelta}
      className={cn(
        'flex min-h-control w-full cursor-pointer items-center gap-3 rounded-button border px-3 py-2 text-left text-body transition-colors disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        primaria
          ? 'border-transparent bg-primary text-primary-foreground hover:bg-primary-hover'
          : scelta
            ? 'border-input bg-secondary'
            : 'border-input hover:bg-accent',
        example && 'rounded-field px-4 py-3',
        className
      )}
      {...props}
    >
      {lettera !== undefined && (
        <span className={cn('grid size-5 shrink-0 place-items-center rounded-control text-caption font-semibold', primaria ? 'bg-primary-foreground/20' : 'bg-muted')}>
          {lettera}
        </span>
      )}
      {example ? <>
        <span className="min-w-0 flex-1">
          <Text as="span" size="chat" weight="medium" className="block">{children}</Text>
          <Text as="span" tone="muted" className="block">{example}</Text>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </> : children}
    </button>
  )
}
