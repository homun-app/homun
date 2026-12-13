// OB4 (fase onboarding-b): la preparazione in BACKGROUND dopo la guida —
// una riga DISCRETA nel pannello del bot principale, sotto «Computer»:
// «In preparazione… N%» mentre lo scarico corre (senza percentuale nelle
// altre fasi), «Serve la tua password: Apri l'installazione» sull'attesa
// dell'Installer. NESSUNA notifica di sistema.
// A3.6 (fase aspetto): la riga c'è SOLO mentre la preparazione corre o se è
// FALLITA (l'errore in parole e «Riprova»). Da PRONTA non c'è più: lo dice
// già la riga del Computer qui sopra — prima erano due righe, «In attesa» e
// «Pronto», per la stessa cosa. Mai partita o annullata: niente, come sempre.
// MB4 (fase modalita-box), che vale anche per l'errore: se il computer del
// bot NON è in uso (boxInUse === false) la riga non c'è — contraddirebbe la
// riga «Computer» che dice «Non in uso». Con boxInUse null (lettura non
// ancora arrivata) la riga resta: CCK3, mai un lampo di assenza.
//
// Fase design (DS4): la riga è una Notice del sistema (icona · testo ·
// azione) dentro la sua superficie. NESSUN MARGINE ESTERNO, di proposito: la
// distanza dalla riga «Computer» la decide chi la elenca (il pannello le
// tiene a 4 px).
import { useLingui } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import { AlertCircle } from 'lucide-react'
import { useStore } from '../store'
import { boxSetupActive } from '../lib/box-setup-rows'
import { Button } from './ui/button'
import { Notice } from './ui/notice'
import { Text } from './ui/text'

export function ComputerPrepRow() {
  const { i18n } = useLingui()
  const boxSetup = useStore((s) => s.boxSetup)
  const boxSetupOpenInstaller = useStore((s) => s.boxSetupOpenInstaller)
  const boxSetupRetry = useStore((s) => s.boxSetupRetry)
  const boxInUse = useStore((s) => s.boxInUse)
  const phase = boxSetup?.phase ?? 'idle'
  const failed = phase === 'error'
  const show = boxSetup !== null && (boxSetupActive(phase) || (failed && boxInUse !== false))
  if (!show) return null

  // la percentuale si calcola dai byte veri del download (mai a caso)
  const pct = phase === 'downloading' && boxSetup?.total != null && boxSetup.total > 0 && boxSetup.bytes != null
    ? Math.min(100, Math.round((boxSetup.bytes / boxSetup.total) * 100))
    : null

  if (phase === 'awaiting-installer') {
    return (
      <button
        type="button"
        className="block w-full cursor-pointer rounded-surface bg-card px-3 py-1 text-left transition hover:bg-muted"
        data-testid="bot-prep-row"
        onClick={() => { void boxSetupOpenInstaller() }}
      >
        {/* tutta la riga è il bottone: l'azione a destra è la scritta, non un secondo bottone */}
        <Notice action={<Text as="span" size="small" tone="muted" weight="medium" shrink={false} data-testid="bot-prep-open-installer">{i18n.t(msg`Apri l’installazione`)}</Text>}>
          <span className="font-medium text-foreground">{i18n.t(msg`Serve la tua password`)}</span>
        </Notice>
      </button>
    )
  }
  // la stessa superficie per chi prepara e per chi ha fallito (una sola riga scritta: il tetto conta le classi)
  return (
    <div className="rounded-surface bg-muted/60 px-3 py-1" data-testid="bot-prep-row" data-prep-state={failed ? 'failed' : undefined}>
      {failed ? (
        <Notice
          tone="destructive"
          icon={<AlertCircle className="size-4" aria-hidden="true" />}
          action={<Button size="sm" data-testid="bot-prep-retry" onClick={() => { void boxSetupRetry() }}>{i18n.t(msg`Riprova`)}</Button>}
        >
          <span className="block truncate">{boxSetup?.error?.message ?? i18n.t(msg`Preparazione non riuscita`)}</span>
        </Notice>
      ) : (
        <Notice icon={<span className="block size-2 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />}>
          <span className="block truncate">
            {pct !== null ? i18n.t(msg`In preparazione… ${pct}%`) : i18n.t(msg`In preparazione…`)}
          </span>
        </Notice>
      )}
    </div>
  )
}
