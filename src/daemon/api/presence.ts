// Le RPC della presenza (i segnali della finestra) e della outbox aperta.
import * as store from '../../main/store/db'
import { deliverHeldForAgent } from '../outbox'
// fase 17c (C2/C3): testi del catalogo UI — errori RPC nella lingua
// dell'interfaccia, meta.ui sui messaggi [sistema] (il testo per il modello
// resta inglese) e sulle notice
import { uiError } from '../../main/ui-language'
import { UI } from '../../shared/ui-messages'
import type { ApiContext } from './context'

export function presenceMethods(ctx: ApiContext): Record<string, (params: unknown[]) => unknown> {
  const { emit, presence } = ctx
  return {
    // ---- fase 6: presenza (§3ter T2) e consegna dell'outbox ----
    'presence:signal': ([kind]) => {
      if (!presence) throw uiError(UI.rpcPresenceUnavailable)
      presence.onSignal(kind === 'typing' ? 'typing' : 'active')
    },
    'presence:viewing': ([agentId]) => {
      if (!presence) throw uiError(UI.rpcPresenceUnavailable)
      presence.onViewing(typeof agentId === 'string' && agentId ? agentId : null)
    },

    // A4 (fase centro-autorizzazioni): il fuoco della finestra (focus/blur)
    'presence:window-focus': ([focused]) => {
      if (!presence) throw uiError(UI.rpcPresenceUnavailable)
      presence.onWindowFocus(focused === true)
    },
    'outbox:opened': ([agentId]) => {
      // l'utente ha aperto la chat di questo agente: la sua outbox si consegna subito
      const delivered = deliverHeldForAgent(agentId as string, emit, {
        now: Date.now(),
        lastSeen: store.getSetting<number>('presence.lastSeen', 0)
      })
      return { delivered: delivered.length }
    }
  }
}
