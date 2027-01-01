// Fase avviso-motore (AM1): l'AVVISO del pannello del bot in modalità box —
// PURA. Dallo stato del motore (box:engine-status) e dalla fase della
// preparazione (box.setup) dice se il pannello mostra un avviso, e quale.
// Il 10/12 il pannello diceva «Per il computer dei bot serve Docker Desktop»
// con il box che girava col motore di Apple: guardava solo Docker (fase
// rilascio A7, quand'era l'unico motore; dal 12/11, BX1, i motori sono due).
// Ora conta il motore VERO:
//   · pronto — «Pronto (Apple container)» o «Pronto (Docker)», le stesse
//     regole della riga delle Impostazioni (engineStateKind) → NESSUN avviso:
//     Apple pronto con Docker spento non è un problema (il difetto del 10/12);
//   · il motore scelto è docker e non risponde → le parole di Docker, col
//     link a docker.com: l'unico caso in cui Docker si nomina;
//   · il motore Apple non è pronto (spento, senza kernel, da installare, non
//     supportato), anche quando l'auto non ha scelto nulla (chosen null) → le
//     STESSE parole e la STESSA azione della riga delle Impostazioni
//     (engineStatusText, engineRowAction): con la preparazione in errore
//     «Installa» non c'è (OBR4).
// Nessuna RPC, nessun React: la mostra ComputerPanel, che fa le azioni.
import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import type { BoxSetupPhase, EngineStatusInfo } from '../../../shared/types'
import { engineRowAction, engineStateKind, engineStatusText, type EngineRowAction } from './engine-status'

/** Il link di Docker Desktop (fase rilascio A7: lo mostra l'avviso). */
export const DOCKER_DESKTOP_URL = 'https://www.docker.com/products/docker-desktop/'

/** L'avviso del pannello: niente, il testo di Docker, o la riga del motore Apple. */
export type ComputerNotice =
  | { kind: 'none' }
  | { kind: 'docker'; text: MessageDescriptor; linkLabel: MessageDescriptor; url: string }
  | { kind: 'engine'; text: MessageDescriptor; action: EngineRowAction }

/**
 * L'avviso del pannello del bot (pura). `st` è lo stato del motore, o null
 * finché la lettura non è arrivata: nessun avviso (mai uno inventato
 * all'apertura). `setupPhase` è la fase della preparazione del computer del
 * bot (null: mai partita) — serve solo a OBR4: con l'errore l'azione
 * «Installa» sparisce. `running` è il computer già acceso: lo stato del
 * motore si legge all'apertura e può essere vecchio, e un avviso non copre
 * mai uno schermo che funziona.
 */
export function computerNotice(st: EngineStatusInfo | null, setupPhase: BoxSetupPhase | null, running = false): ComputerNotice {
  if (st === null || running) return { kind: 'none' }
  const kind = engineStateKind(st)
  if (kind === 'ready-apple' || kind === 'ready-wslc' || kind === 'ready-docker') return { kind: 'none' }
  if (kind === 'docker-down') {
    return {
      kind: 'docker',
      text: msg`Per il computer dei bot serve Docker Desktop: installalo e aprilo, poi Riprova.`,
      linkLabel: msg`docker.com`,
      url: DOCKER_DESKTOP_URL
    }
  }
  const { text, action } = engineStatusText(st)
  return { kind: 'engine', text, action: engineRowAction(action, setupPhase) }
}
