// Il contesto condiviso dai moduli dei metodi RPC: i parametri di
// buildApiMethods e le chiusure che servono a più di un namespace.
import * as store from '../../main/store/db'
import type { JobWorker } from '../worker'
import type { ConnectorsManager } from '../../main/connectors'
import type { Presence } from '../presence'
import type { Onboarding } from '../onboarding'
// fase 17c (C2/C3): testi del catalogo UI — errori RPC nella lingua
// dell'interfaccia, meta.ui sui messaggi [sistema] (il testo per il modello
// resta inglese) e sulle notice
import { uiLanguage, formatUi } from '../../main/ui-language'
import type { UiText } from '../../shared/types'
import type { Emitter } from './support'

export interface BuildApiOptions {
  chatProtection?: (action: unknown) => Promise<string>
  webhookPort?: number
  onboarding?: Onboarding
  marketplaces?: import('../../main/connectors/marketplace-manager').MarketplaceManager
  /** fase app: il manager Composio del daemon (niente RPC senza) */
  composio?: import('../../main/connectors/composio').ComposioManager
  /** fase Composio OAuth (C5): il gateway delle app dentro il server Composio */
  composioGateway?: import('../../main/connectors/composio-gateway').ComposioGatewayManager
  /**
   * B3 (fase b20-bug): il tempo massimo (ms) con cui apps:connect aspetta
   * l'avvio di un'app Composio. Di serie APP_CONNECT_DAEMON_TIMEOUT_MS (o
   * l'override della sonda, SANDBOT_TEST_APP_CONNECT_TIMEOUT_MS); i test lo
   * accorciano da qui.
   */
  appConnectTimeoutMs?: number
  /** OB1 (fase onboarding-b): la preparazione del computer del bot */
  boxSetup?: import('../box-setup').BoxSetupController
}

export function createApiContext(
  emit: Emitter,
  worker: JobWorker,
  connectors?: ConnectorsManager,
  presence?: Presence,
  opts: BuildApiOptions = {}
) {
  const mcp = () => import('../../main/mcp')
  /** fase 13: il wiring del daemon registra qui i deps d'installazione */
  const installBridge = () => import('../../main/connectors/install-bridge')

  // fase 3: notice di sistema e entry aggiornata, emesse alla UI come le altre.
  // Fase 17c (C2): col testo del catalogo UI — content nella lingua
  // dell'interfaccia, meta.ui per la ritraduzione
  const appendLocalNotice = (agentId: string, text: UiText): void => {
    store.appendEntry({ agentId, kind: 'notice', role: 'system', content: formatUi(text, uiLanguage()), meta: { ui: text } })
    emit({ type: 'entries', agentId, entries: store.getEntries(agentId).slice(-1) })
  }
  const emitUpdatedEntry = (agentId: string, entryId: number): void => {
    const updated = store.getEntries(agentId).find((e) => e.id === entryId)
    if (updated) emit({ type: 'entries', agentId, entries: [updated] })
  }
  return { emit, worker, connectors, presence, opts, mcp, installBridge, appendLocalNotice, emitUpdatedEntry }
}

export type ApiContext = ReturnType<typeof createApiContext>
