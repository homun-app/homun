// C2 (fase linguaggio): ListPage — IL MODELLO della pagina di elenco: testata
// (titolo + azione principale) → barra degli strumenti FERMA (le schede, UN
// livello, a sinistra — oppure la ricerca — poi le pillole, la vista a
// destra) → corpo con ListGroup/DataTable. Larghezza UNA SOLA, wide, che non
// cambia con la scheda. Niente descrizione sotto il titolo: la frase va nello
// stato vuoto o nell'aiuto. La pagina si RIEMPIE, non si ridisegna.
import type { ReactNode } from 'react'
import { PageShell } from './page-shell'
import { PageHeader } from './page-header'
import { PageToolbar } from './page-toolbar'
import { UnderlineTabs } from './underline-tabs'

/**
 * La pagina di elenco. La barra è UNA riga di 40: `schede` (UnderlineTabs, UN
 * livello: Plugin › Tutto · Connettori · Skill · Collegati) a sinistra — se
 * non ci sono, la ricerca — poi `pillole` e `vista` a destra; con `toolbar`
 * si passa la barra già fatta.
 */
export function ListPage<T extends string>({ titolo, icona, logo, azione, indietro, schede, toolbar, ricerca, pillole, vista, panel, children, testId, headName, contentClassName }: {
  /** il titolo della pagina (testo di pagina, font-display: lo mette la testata) */
  titolo: ReactNode
  /** l'icona da 20 accanto al titolo */
  icona?: ReactNode
  /** il logo da 40 accanto al titolo (le pagine di cosa) */
  logo?: ReactNode
  /** l'azione principale della testata, a destra («Aggiungi») */
  azione?: ReactNode
  /**
   * il «‹ indietro» della pagina aperta sopra la chat (Activity, Library):
   * where it returns and its name. The sidebar closes the page too, so it is
   * the discreet ghost button at the left of the title, never an action
   */
  indietro?: { onClick(): void; label: string; testId?: string }
  /** UN livello di schede (UnderlineTabs), a sinistra della barra; le «strade» interne diventano pillole */
  schede?: { tabs: ReadonlyArray<readonly [T, ReactNode]>; value: T; onChange(v: T): void; testId?: string }
  /** la barra già fatta (PageToolbar): senza, la si compone con schede/ricerca/pillole/vista */
  toolbar?: ReactNode
  /** la ricerca (SearchField), a sinistra della barra quando non ci sono schede */
  ricerca?: ReactNode
  /** le pillole di filtro (FilterChips) */
  pillole?: ReactNode
  /** lo slot della vista a destra della barra */
  vista?: ReactNode
  /** la colonna a destra (DetailColumn): the detail of the chosen row; the page takes the rest of the area */
  panel?: ReactNode
  /** il corpo che scorre: ListGroup/ListRow, oppure DataTable */
  children: ReactNode
  testId?: string
  headName?: string
  contentClassName?: string
}): ReactNode {
  const empty = schede === undefined && ricerca === undefined && pillole === undefined && vista === undefined
  const barra = toolbar ?? (empty ? undefined : (
    <PageToolbar
      ricerca={schede !== undefined
        ? <UnderlineTabs<T> tabs={schede.tabs} value={schede.value} onChange={schede.onChange} {...(schede.testId ? { testId: schede.testId } : {})} className="min-w-0 flex-1" />
        : ricerca}
      pillole={pillole}
      vista={vista}
    />
  ))
  return (
    <PageShell
      width="page"
      testId={testId}
      z={20}
      headName={headName}
      header={<PageHeader title={titolo} icon={icona} logo={logo} back={indietro} actions={azione} />}
      toolbar={barra}
      panel={panel}
      contentClassName={contentClassName}
    >
      {children}
    </PageShell>
  )
}
