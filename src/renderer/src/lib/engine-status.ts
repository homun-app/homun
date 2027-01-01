// Fase avviso-motore (AM1): lo stato del MOTORE del box in parole — PURA.
// Nata con la riga «Computer dei bot» delle Impostazioni (BX4, OB3, OBR4:
// «Pronto (Apple container)», «Spento» con «Accendi», «Manca il kernel di
// Linux»…) e scesa in lib/ quando anche il pannello del bot ha dovuto dire
// lo stato del motore VERO (lib/computer-notice.ts): due posti che leggono
// lo stesso stato, UNA sola tavola delle parole. Le parole non cambiano
// (le leggono i test e la sonda di box-container): cambia il posto dove
// vivono. Il caso lo decide engineStateKind, una volta sola: «pronto» è
// pronto per la riga e per l'avviso, non si ricalcola.
// Nessuna RPC, nessun React.
import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import type { BoxSetupPhase, EngineStatusInfo } from '../../../shared/types'

/** L'azione che la riga del motore può chiedere (null: nessun bottone). */
export type EngineRowAction = 'start' | 'kernel' | 'install' | 'install-link' | null

/** Il caso, uno per stato. */
export type EngineStateKind = 'ready-docker' | 'docker-down' | 'ready-apple' | 'stopped' | 'kernel-missing' | 'not-installed' | 'unsupported' | 'ready-wslc' | 'wslc-not-installed' | 'wslc-unsupported'

/**
 * Il caso dello stato del motore (pura): prima il motore SCELTO (docker può
 * essere la scelta anche su un Mac che regge Apple), poi gli stati del motore
 * Apple. OB3: not-installed ora ha l'azione «Installa» — la preparazione di
 * OB1 (download, verifica, finestra di Apple, servizio, kernel, immagine).
 */
export function engineStateKind(st: EngineStatusInfo): EngineStateKind {
  // il motore DI DUTY è docker: le sue parole, e non si tocca apple
  if (st.chosen === 'docker') return st.dockerRunning ? 'ready-docker' : 'docker-down'
  if (st.wslcState) return st.wslcState === 'ready' ? 'ready-wslc' : `wslc-${st.wslcState}`
  // apple-container (scelto dall'auto PRONTO, o scelto esplicito), o NESSUN
  // motore (auto senza docker): le parole le dice lo STATO del motore Apple,
  // mai «pronto» se il servizio è spento o il kernel manca
  switch (st.appleState) {
    case 'ready':
      return 'ready-apple'
    case 'stopped':
      return 'stopped'
    case 'kernel-missing':
      return 'kernel-missing'
    case 'not-installed':
      return 'not-installed'
    default:
      return 'unsupported'
  }
}

/** Lo stato in PAROLE della riga (pura). */
export function engineStatusText(st: EngineStatusInfo): { text: MessageDescriptor; action: EngineRowAction } {
  switch (engineStateKind(st)) {
    case 'ready-docker':
      return { text: msg`Pronto (Docker)`, action: null }
    case 'docker-down':
      return { text: msg`Docker non risponde: aprilo e riprova`, action: null }
    case 'ready-apple':
      return { text: msg`Pronto (Apple container)`, action: null }
    case 'ready-wslc':
      return { text: msg`Pronto (WSL)`, action: null }
    case 'wslc-not-installed':
      return { text: msg`Da installare: lo fornisce Windows`, action: 'install' }
    case 'wslc-unsupported':
      return { text: msg`Serve Windows 11, versione 22H2 o successiva. In alternativa, Docker Desktop`, action: null }
    case 'stopped':
      return { text: msg`Spento`, action: 'start' }
    case 'kernel-missing':
      return { text: msg`Manca il sistema Linux consigliato da Apple`, action: 'kernel' }
    case 'not-installed':
      return { text: msg`Da installare: serve macOS 26 o successivo`, action: 'install' }
    default:
      return { text: msg`Serve macOS 26 o successivo, con chip Apple`, action: null }
  }
}

/**
 * OBR4: l'azione che la riga del motore MOSTRA (pura). Con la preparazione
 * in ERRORE il bottone «Installa» sparisce: fa la stessa cosa di «Riprova»
 * (riparte la stessa preparazione) e il riquadro dell'errore deve restare
 * l'UNICO bottone. «Accendi» e «Installa il kernel» (BX4) non sono la
 * preparazione: restano.
 */
export function engineRowAction(action: EngineRowAction, setupPhase: BoxSetupPhase | null): EngineRowAction {
  if (action === 'install' && setupPhase === 'error') return null
  return action
}
