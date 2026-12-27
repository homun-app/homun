// I pezzi che i passi della guida hanno in comune, sulle misure dei mockup
// approvati: il titolo con la sua frase, la riga con il segno di stato (il
// riepilogo e la preparazione del computer) e il segno di un servizio.
import type { ReactNode } from 'react'
import { useLingui } from '@lingui/react/macro'
import { Check, Ellipsis } from './glyphs'
import { cn } from '../../lib/utils'
import { Icon } from './icon'

/** Un passo: titolo, frase e contenuto, 24 px fra un blocco e l'altro. */
export function GuideStep({ titolo, frase, testId, children }: {
  titolo: string
  frase?: ReactNode
  testId: string
  children?: ReactNode
}): ReactNode {
  return (
    <div className="guide-stepin flex w-full flex-col gap-6 text-left text-chat" data-testid={testId}>
      <div>
        <h1 className="m-0 text-page font-semibold">{titolo}</h1>
        {frase !== undefined && <p className="m-0 mt-label-gap text-muted-foreground">{frase}</p>}
      </div>
      {children}
    </div>
  )
}

export type StepMark = 'done' | 'missing' | 'todo' | 'running' | 'skipped' | 'error'

/**
 * Il segno davanti a una riga: la forma dice lo stato, non solo il colore. Un
 * passo che si è fermato torna «da fare»: che cosa è successo lo dice
 * l'avviso sopra le righe.
 */
function Mark({ stato }: { stato: StepMark }): ReactNode {
  // il verde dei riempimenti, come nei mockup: text-primary è quello delle parole
  if (stato === 'done') return <Icon icon={Check} className="stroke-primary" />
  if (stato === 'missing') return <span className="text-waiting"><Icon icon={Ellipsis} size="sm" /></span>
  if (stato === 'running') return <span className="guide-spin" />
  if (stato === 'skipped') return <span className="text-muted-foreground">–</span>
  return <span className="guide-todo" />
}

/** La riga con il segno: il titolo e, sotto, il dettaglio in piccolo. */
export function StepRow({ stato, titolo, children, testId }: {
  stato: StepMark
  titolo: ReactNode
  children?: ReactNode
  testId: string
}): ReactNode {
  const { t } = useLingui()
  // il segno è un disegno: a chi ascolta lo schermo lo stato lo dice questa parola
  const detto: Record<StepMark, string> = {
    done: t`Fatto`, missing: t`Da completare`, todo: t`Da fare`, running: t`In corso`, skipped: t`Saltato`, error: t`Non riuscito`
  }
  return (
    <div className="flex items-start gap-3 py-2 text-chat" data-testid={testId} data-status={stato}>
      <span aria-hidden className="grid h-5.5 w-5 shrink-0 place-items-center"><Mark stato={stato} /></span>
      <div className="min-w-0 flex-1">
        <div className={cn((stato === 'todo' || stato === 'error') && 'text-muted-foreground')}>{titolo}<span className="sr-only">, {detto[stato]}</span></div>
        {children !== undefined && children !== null && <div className="text-small text-muted-foreground">{children}</div>}
      </div>
    </div>
  )
}

/** L'avviso di qualcosa che non è riuscito: il testo e, a destra, il comando che lo risolve. */
export function StepAlert({ azione, testId, children }: { azione?: ReactNode; testId?: string; children: ReactNode }): ReactNode {
  return (
    <div role="alert" className="flex items-center gap-4 rounded-menu bg-destructive-soft px-4 py-btn-inset" data-testid={testId}>
      <span className="min-w-0 flex-1 text-destructive">{children}</span>
      {azione}
    </div>
  )
}

/** Il segno di un servizio nell'elenco: la sua lettera in un riquadro da 32. */
export function ServiceMark({ lettera }: { lettera: string }): ReactNode {
  return (
    <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-button border border-border bg-muted text-body font-medium text-muted-foreground">
      {lettera}
    </span>
  )
}
