// OB2 (fase onboarding-b): il passo «Computer» della guida — il bottone
// del consenso («Prepara il computer») con SOTTO, in parole, cosa farà, e
// la lista d'avanzamento condivisa (BoxSetupProgress). Il consenso del
// bottone VALE ANCHE per il kernel: la frase lo dice, niente secondo
// dialogo. I GB sono CALCOLATI (mai inventati).
// OBD2 (fase onboarding-b-dettagli): il consenso elenca SOLO i passi del
// PIANO (RPC box:setup-plan — stessa funzione pura della partenza): con lo
// strumento già installato niente righe di GitHub, password o kernel, e la
// riga in più «non serve la password del Mac»; i GB sono del piano.
import { useCallback, useEffect, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import { api, useStore } from '../store'
import type { BoxSetupState } from '../../../shared/types'
import { boxSetupPlanBytes, type BoxSetupRowId } from '../../../shared/box-setup-plan'
import { BoxSetupProgress } from './BoxSetupProgress'
import { boxSetupActive } from '../lib/box-setup-rows'
import { GuideStep, StepAlert } from './ui/step-row'
import { Button } from './ui/button'

export function GuideComputerStep() {
  const { i18n } = useLingui()
  const boxSetup = useStore((s) => s.boxSetup)
  const boxSetupStart = useStore((s) => s.boxSetupStart)
  const boxSetupCancel = useStore((s) => s.boxSetupCancel)
  const boxSetupRetry = useStore((s) => s.boxSetupRetry)
  const boxSetupOpenInstaller = useStore((s) => s.boxSetupOpenInstaller)

  const [planFailed, setPlanFailed] = useState(false)
  const readPlan = useCallback((): void => {
    setPlanFailed(false)
    void api.boxSetupPlan().then((p) => {
      useStore.setState({ boxSetupPlan: p.steps })
    }).catch(() => setPlanFailed(true))
  }, [])

  // lo stato e il PIANO arrivano dal daemon (RPC + evento box-setup): li si
  // chiede appena il passo si monta, poi lo stato lo tiene aggiornato
  // l'evento — senza ricaricare
  useEffect(() => {
    void api.boxSetupState().then((s) => {
      if (s) useStore.setState({ boxSetup: s })
    }).catch(() => undefined)
    readPlan()
  }, [readPlan])

  const state: BoxSetupState | null = boxSetup
  const phase = state?.phase ?? 'idle'
  const running = boxSetupActive(phase)
  // OBD2: il piano decide le righe del consenso e i GB (la stima dei SOLI
  // passi che succederanno, calcolata dal piano — mai la stima intera)
  const plan = useStore((s) => s.boxSetupPlan)
  const planKnown = plan !== null
  const windows = state?.system === 'windows'
  const inPlan = (id: BoxSetupRowId): boolean => plan?.includes(id) === true
  const gb = planKnown ? Math.ceil(boxSetupPlanBytes(plan) / 1e9) : 0

  return (
    <GuideStep
      testId="guide-step-computer"
      titolo={i18n.t(msg`Il computer del bot`)}
      frase={windows
        ? i18n.t(msg`Un computer tutto suo, dentro il tuo PC. Lavora lì senza toccare i tuoi file, e tu decidi cosa può vedere.`)
        : i18n.t(msg`Un computer tutto suo, dentro il tuo Mac. Lavora lì senza toccare i tuoi file, e tu decidi cosa può vedere.`)}
    >
      {!running && phase !== 'ready' && phase !== 'error' && (
        <>
          {/* il consenso: SOLO i passi del piano, IN PAROLE (il piano è della
              partenza: non può promettere quello che non farà) */}
          <div className="guide-consent rounded-menu bg-muted px-4 py-btn-inset text-body">
            <div className="pb-label-gap font-medium">{i18n.t(msg`Cosa succede`)}</div>
            <ul className="m-0 list-none pl-0" data-testid="guide-computer-consent">
              {inPlan('download') && <li className="py-1">{i18n.t(msg`Scarico da GitHub lo strumento di Apple, 170 MB, firmato da Apple.`)}</li>}
              {inPlan('installer') && <li className="py-1">{windows
                ? i18n.t(msg`Installo WSL, il sistema di Microsoft per usare Linux su Windows. Windows ti chiede il permesso e può servire un riavvio.`)
                : i18n.t(msg`Si apre l’installazione di Apple, che ti chiede la password del Mac.`)}</li>}
              {inPlan('kernel') && <li className="py-1">{i18n.t(msg`Scarico il sistema Linux consigliato da Apple.`)}</li>}
              {planKnown && <li className="py-1">{gb > 0 ? i18n.t(msg`Preparo il computer del bot, circa ${gb} GB.`) : i18n.t(msg`Preparo il computer del bot.`)}</li>}
              {planKnown && !inPlan('installer') && !windows && <li className="py-1">{i18n.t(msg`Non serve la password del Mac.`)}</li>}
            </ul>
          </div>
          {/* chi non sa ancora che cosa succede non può dire di sì */}
          {planFailed && !planKnown ? (
            <StepAlert testId="guide-computer-plan-error" azione={<Button variant="secondary" onClick={readPlan}>{i18n.t(msg`Riprova`)}</Button>}>
              {windows ? i18n.t(msg`Non riesco a leggere che cosa serve su questo PC.`) : i18n.t(msg`Non riesco a leggere che cosa serve su questo Mac.`)}
            </StepAlert>
          ) : phase === 'cancelled' ? (
            <div><Button data-testid="guide-computer-retry" disabled={!planKnown} onClick={() => { void boxSetupRetry() }}><Trans>Riprova</Trans></Button></div>
          ) : (
            <div><Button data-testid="guide-computer-prepare" disabled={!planKnown} onClick={() => { void boxSetupStart() }}>{i18n.t(msg`Prepara il computer`)}</Button></div>
          )}
        </>
      )}

      {phase === 'error' && state?.error && (
        <StepAlert testId="guide-computer-error" azione={<Button variant="secondary" data-testid="guide-computer-retry" onClick={() => { void boxSetupRetry() }}>{i18n.t(msg`Riprova`)}</Button>}>
          {state.error.message}
        </StepAlert>
      )}

      {(running || phase === 'ready' || phase === 'error') && state && (
        <BoxSetupProgress
          state={state}
          onOpenInstaller={() => { void boxSetupOpenInstaller() }}
          onCancel={() => { void boxSetupCancel() }}
        />
      )}
    </GuideStep>
  )
}
