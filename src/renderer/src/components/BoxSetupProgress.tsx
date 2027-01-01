// OB2 (fase onboarding-b): la lista d'avanzamento della preparazione del
// computer del bot — SEI righe verticali (download, verifica,
// installazione, servizio, kernel, immagine), ognuna col suo stato: da
// fare, in corso (barra per il download, spinner per le altre), fatta ✓,
// SALTATA – (OBD2: non serviva — segno neutro e testo che dice perché),
// errore. Su awaiting-installer la riga dell'installazione diventa il
// bottone «Apri l'installazione». Il componente è CONDIVISO: lo usa il
// passo Computer della guida e la scheda del motore nelle Impostazioni
// (OB3). Le righe le decide la funzione pura boxSetupRows (lib).
// Il segno e le misure di una riga stanno in ui/step-row.
import { useLingui } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import type { BoxSetupState, BuildProgress } from '../../../shared/types'
import { boxSetupRows, boxSetupCancellable } from '../lib/box-setup-rows'
import { Button } from './ui/button'
import { Card } from './ui/card'
import { StepRow } from './ui/step-row'

/**
 * OBD3: il dettaglio della riga dell'immagine in PAROLE del catalogo — solo
 * l'attività e i numeri, mai il testo dei comandi. I MB/GB sono CALCOLATI
 * (decimali, la virgola), mai scritti a mano.
 */
function buildDetailText(i18n: { t(d: MessageDescriptor, values?: Record<string, string>): string }, p: BuildProgress | null): string {
  if (p?.activity === 'downloading' && p.bytes !== null && p.total !== null) {
    return i18n.t(msg`${fmtBytes(p.bytes)} di ${totalOf(p.bytes, p.total)}`)
  }
  if (p?.activity === 'extracting') return i18n.t(msg`estraggo la base`)
  if (p?.activity === 'running' && p.step !== null && p.steps !== null) return i18n.t(msg`passo ${String(p.step)} di ${String(p.steps)}`)
  if (p?.activity === 'exporting') return i18n.t(msg`salvo il computer`)
  return i18n.t(msg`preparo…`)
}

/** I byte in parole (MB/GB decimali, virgola): 640 MB, 1,4 GB. */
function fmtBytes(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1).replace('.', ',')} GB`
  if (n >= 1_000_000) return `${Math.round(n / 1_000_000)} MB`
  return `${Math.round(n / 1_000)} kB`
}

/** Il tempo dall'inizio della fase, in piccolo: «Da 3 minuti». */
function elapsedText(i18n: { t(d: MessageDescriptor, values?: Record<string, string>): string }, startedAt: number): string {
  const min = Math.max(0, Math.floor((Date.now() - startedAt) / 60_000))
  if (min < 1) return i18n.t(msg`Da meno di un minuto`)
  if (min === 1) return i18n.t(msg`Da 1 minuto`)
  if (min >= 60) return i18n.t(msg`Da ${String(Math.floor(min / 60))} h ${String(min % 60)} min`)
  return i18n.t(msg`Da ${String(min)} minuti`)
}

/** I pezzi del dettaglio in una frase sola, con l'iniziale maiuscola. */
function sentence(parts: Array<string | null>): string {
  const s = parts.filter(Boolean).join(', ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** Il totale accanto a quanto è arrivato: «1,1 GB di 3», l'unità una volta sola quando è la stessa. */
function totalOf(bytes: number, total: number): string {
  const [n = '', unit = ''] = fmtBytes(total).split(' ')
  const short = n.replace(/[.,]0$/, '')
  return fmtBytes(bytes).endsWith(` ${unit}`) ? short : `${short} ${unit}`
}

/** Le etichette delle sei righe, in parole. */
const ROW_LABEL: Record<string, MessageDescriptor> = {
  download: msg`Scarico lo strumento di Apple`,
  verify: msg`Controllo che sia autentico`,
  installer: msg`Installazione`,
  service: msg`Accendo il servizio`,
  kernel: msg`Scarico il sistema`,
  image: msg`Preparo il computer`
}

/**
 * OBD2 (fase onboarding-b-dettagli): il testo sotto l'etichetta di una riga
 * SALTATA — non serviva, e il testo dice perché (catalogo it/en).
 */
const ROW_SKIP_TEXT: Record<string, MessageDescriptor> = {
  download: msg`Già installato: niente da scaricare`,
  verify: msg`Non serve`,
  installer: msg`Già installato`,
  service: msg`Era già acceso`,
  kernel: msg`Era già presente`
}

export function BoxSetupProgress({ state, onOpenInstaller, onCancel }: {
  state: BoxSetupState
  onOpenInstaller?(): void
  onCancel?(): void
}) {
  const { i18n } = useLingui()
  const rows = boxSetupRows(state)
  return (
    <div className="flex flex-col items-start gap-6" data-testid="box-setup-progress">
      <div className="w-full">
        {rows.map((row) => {
          const label = i18n.t(ROW_LABEL[row.id]!)
          if (row.status === 'action') {
            return (
              <div key={row.id} className="py-2" data-testid={`box-setup-row-${row.id}`} data-status="action">
                <Card>
                  <div className="flex items-center gap-nav-inset text-chat">
                    <span className="min-w-0 flex-1">
                      {label}
                      <span className="block text-small text-muted-foreground">{state.system === 'windows' ? i18n.t(msg`Il permesso lo chiede Windows. Può servire un riavvio del PC.`) : i18n.t(msg`La password la chiede Apple, Homun non la vede.`)}</span>
                    </span>
                    <Button data-testid="box-setup-open-installer" onClick={() => onOpenInstaller?.()}>{i18n.t(msg`Apri l’installazione`)}</Button>
                  </div>
                </Card>
              </div>
            )
          }
          return (
            <StepRow key={row.id} testId={`box-setup-row-${row.id}`} stato={row.status} titolo={label}>
              {row.status === 'skipped' ? (
                // OBD2: una riga saltata non è FATTA: segno neutro (–) e il testo che dice perché
                <span data-testid={`box-setup-skip-text-${row.id}`}>{i18n.t(ROW_SKIP_TEXT[row.id]!)}</span>
              ) : row.status !== 'running' ? null : row.id === 'download' && row.bytes != null && row.total != null ? (
                <span data-testid="box-setup-download-bytes">{i18n.t(msg`${fmtBytes(row.bytes)} di ${totalOf(row.bytes, row.total)}`)}</span>
              ) : row.id === 'image' ? (
                // OBD3: il dettaglio del build in parole — attività e numeri, mai comandi
                <span data-testid="box-setup-build-detail">
                  {sentence([row.phaseStartedAt !== null ? elapsedText(i18n, row.phaseStartedAt) : null, buildDetailText(i18n, row.buildPhase)])}
                </span>
              ) : null}
            </StepRow>
          )
        })}
      </div>
      {boxSetupCancellable(state.phase) && onCancel && (
        <Button variant="secondary" data-testid="box-setup-cancel" onClick={() => onCancel()}>{i18n.t(msg`Annulla`)}</Button>
      )}
    </div>
  )
}
