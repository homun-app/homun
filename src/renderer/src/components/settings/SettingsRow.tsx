// The settings row (mockups approved on 27 December 2026): the name on the left in `text-chat`, 400,
// with its grey sentence 2 px below; the control on the right, 20 px away; 13 px above and below.
// The hairline belongs to the group. Under 420 px of content the control goes below the name.
// The plugin windows in chat use it too: they declare the @container in one place.
import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { Text } from '../ui/text'

/**
 * Il campo (Input o Select di components/ui) DENTRO UNA RIGA: 32 px
 * (h-control-sm, l'altezza dei controlli piccoli di DS1: toolbar, righe), il
 * raggio dei campi (rounded-control) e il testo dell'interfaccia (text-body).
 * Le classi passano da cn dentro il pezzo: vince l'ultima, sui token di DS1
 * come sulla scala di Tailwind — così la pagina decide la misura (il default
 * dei campi è 36, h-control: DS5 li ha portati anche loro ai token).
 */
export const FIELD_ROW_CLS = 'h-control-sm rounded-control text-body'

/** Il campo in una PAGINA (il modulo di un foglio, l'editor di una routine): il default dei controlli, 36 px. */
export const FIELD_PAGE_CLS = 'h-control rounded-control text-body'

/**
 * L'anello del fuoco dei controlli scritti a mano (le voci della navigazione,
 * i segmenti, le righe che si aggiungono): le STESSE classi di Button, e per
 * gli stessi motivi. Solo `focus-visible:` — mai `focus:`, che scatterebbe
 * anche dopo un clic del mouse.
 */
export const FOCUS_RING = 'outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background'

/**
 * L'azione che TOGLIE qualcosa (scollega, rimuovi, disinstalla): ROSSA, ma
 * solo nel testo. PERCHÉ non il bottone distruttivo pieno: quello è la
 * CONFERMA di un'azione distruttiva (il «Scollega» dopo la domanda, «Non
 * chiedere più»); questa è la domanda. Si aggiunge a Button `ghost`, e cn fa
 * vincere l'hover.
 */
export const ROSSA_QUIETA = 'text-destructive hover:text-destructive'

/**
 * Come ROSSA_QUIETA, ma GRIGIA finché non ci si passa sopra (elimina, revoca):
 * sta in mezzo ad altre azioni grigie, e a riposo non deve pesare più di loro.
 * Il rosso resta nel testo, mai nel fondo.
 */
export const ROSSA_AL_PASSAGGIO = 'hover:text-destructive'

/** A sentence between two rows of a group (progress, an outcome, an error), or at its foot. */
export function SettingsNote({ children, tone = 'muted', foot, className, testId }: {
  children: ReactNode
  /** it closes the group: nearer to the rows, and never wider than it reads well */
  foot?: boolean
  tone?: 'muted' | 'destructive'
  className?: string
  testId?: string
}): ReactNode {
  return (
    <p
      className={cn(foot ? 'max-w-foot pt-2 text-small' : 'py-3 text-small', tone === 'destructive' ? 'text-destructive' : 'text-muted-foreground', className)}
      {...(testId ? { 'data-testid': testId } : {})}
    >
      {children}
    </p>
  )
}

export function SettingsRow({ title, leading, description, control, children, clickable, onClick, muted, stacked, testId }: {
  title: ReactNode
  /** a 32 px mark before the name (the logo of a source) */
  leading?: ReactNode
  description?: ReactNode
  /** il controllo a destra (interruttore, selettore, campo…) */
  control?: ReactNode
  /** contenuto libero a tutta larghezza (la scheda del provider aperta) */
  children?: ReactNode
  clickable?: boolean
  onClick?(): void
  /** R3: la riga si attenua (via alternativa momentaneamente non in gioco) */
  muted?: boolean
  /** il controllo resta sotto il nome anche in un contenitore largo */
  stacked?: boolean
  /** il testid della riga. Sta sulla riga, non su un involucro: un div in mezzo alla scheda rompebbe il filetto (la riga diventerebbe il primo figlio di quell'involucro) */
  testId?: string
}) {
  const words = (
      <span className="min-w-0 flex-1">
        <span className="block wrap-break-word text-chat">{title}</span>
        {description !== undefined && (
          <Text as="span" size="small" tone="muted" shrink={false} className="block max-w-sentence pt-0.5">{description}</Text>
        )}
      </span>
  )
  const body = (
    <>
      {leading === undefined ? words : <span className="flex min-w-0 flex-1 items-center gap-row-gap">{leading}{words}</span>}
      {control !== undefined && (
        <span className="flex min-w-0 max-w-full shrink-0 flex-wrap items-center gap-2">
          {control}
        </span>
      )}
      {children}
    </>
  )
  const cls =
    'flex w-full flex-col gap-2 py-row-pad text-left ' +
    (stacked === true ? '' : '@[420px]:flex-row @[420px]:items-center @[420px]:gap-5 ') +
    (muted === true ? 'opacity-55 transition-opacity ' : '')
  if (clickable || onClick) {
    return (
      // l'anello della riga-bottone è verso l'INTERNO (come le righe di DataTable): la riga è
      // larga quanto la scheda, che la ritaglia ai suoi angoli — un anello fuori dal bordo
      // sparirebbe ai lati. Da tastiera si vede; dopo un clic no (focus-visible)
      <button
        type="button"
        className={`${cls}transition hover:bg-muted/70 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring ${clickable ? '' : 'text-left'}`}
        {...(testId ? { 'data-testid': testId } : {})}
        onClick={onClick}
      >
        {body}
      </button>
    )
  }
  return <div className={cls} {...(testId ? { 'data-testid': testId } : {})}>{body}</div>
}
