// LA TESTATA DI UNA PAGINA A TUTTA AREA: indietro · icona (o logo) · titolo · azioni a destra,
// sulla riga che vale per ogni colonna (ColumnHead: la fascia di trascinamento della finestra),
// larga quanto l'area e con un filetto sotto. Il titolo ha la taglia del testo, peso 500: la pagina
// la riconosci dalla voce scelta nella barra. Sotto, facoltativa, la descrizione: mai nella riga.
// Le MISURE le decide la testata, non chi la usa. Le azioni stanno nella fascia di trascinamento:
// devono portare no-drag ciascuna, come lo porta «indietro».
import type { ReactNode } from 'react'
import { ChevronLeft } from 'lucide-react'
import { Button } from './button'
import { ColumnHead } from './column-head'
import { Icon } from './icon'
import { PageColumn, useHeadName } from './page-shell'

export function PageHeader({ title, icon, logo, back, actions, description, testId }: {
  /** il titolo di pagina; se è una stringa, finisce anche nell'attributo title */
  title: ReactNode
  /** l'icona della pagina (18 px, grigia): un'icona lucide */
  icon?: ReactNode
  /** il logo dell'app (24 px), nelle testate di scheda: al posto dell'icona */
  logo?: ReactNode
  /** il bottone indietro; `label` è il suo nome accessibile (lo passa chi chiama), `testId` il suo testid (quello che le sonde cercano) */
  back?: { onClick(): void; label: string; testId?: string }
  /** le azioni a destra: controlli che portano ciascuno no-drag */
  actions?: ReactNode
  /** sotto la riga: text-small grigio, alla larghezza del contenuto */
  description?: ReactNode
  /** il testid della testata */
  testId?: string
}): ReactNode {
  // il nome lo dà il guscio (PageShell, headName): la sonda sa di quale colonna sta misurando la riga
  const name = useHeadName()
  // shrink-0 sulla radice: è una testata FISSA, in qualunque colonna flex la si metta
  return (
    <div className="shrink-0" data-testid={testId}>
      <ColumnHead name={name} className="gap-2 border-b border-border pl-5 pr-3">
        {back !== undefined && (
          <Button
            variant="ghost"
            size="sm"
            icon
            aria-label={back.label}
            {...(back.testId ? { 'data-testid': back.testId } : {})}
            className="no-drag"
            onClick={back.onClick}
          >
            <Icon icon={ChevronLeft} />
          </Button>
        )}
        {logo !== undefined ? (
          <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center [&>img]:size-6 [&>svg]:size-6">
            {logo}
          </span>
        ) : icon !== undefined ? (
          <span aria-hidden="true" className="flex shrink-0 items-center justify-center text-muted-foreground [&>svg]:size-icon">
            {icon}
          </span>
        ) : null}
        {/* min-w-0 truncate: il titolo cede lo spazio alle azioni e tronca; se è
            una stringa l'attributo title fa leggere il nome intero al passaggio */}
        <h1 className="min-w-0 flex-1 truncate text-chat font-medium" {...(typeof title === 'string' ? { title } : {})}>
          {title}
        </h1>
        {actions !== undefined && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </ColumnHead>
      {description !== undefined && (
        // 6 px per lato, come gli altri slot fermi del guscio: allineata al corpo che scorre
        <div className="px-1.5">
          <PageColumn className="pt-5 text-small text-muted-foreground">{description}</PageColumn>
        </div>
      )}
    </div>
  )
}
