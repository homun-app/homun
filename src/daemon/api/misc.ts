import { auxiliaryHistory } from '../../main/agent/auxiliary-history'
import { auxiliaryTurn } from '../../main/agent/auxiliary-turn'
// Le RPC fuori gruppo: la domanda rapida (quickask) e il ping di vita.
import * as store from '../../main/store/db'
import * as providers from '../../main/agent/providers'
import { llmStream } from '../../main/agent/llm'
import { secondaryPrompts } from '../../main/agent/prompts'
import { noteHumanText, currentUserLanguage } from '../../main/agent/user-language'
import type { MainModel, ModelPriceMap } from '../../shared/types'
// fase 17c (C2/C3): testi del catalogo UI — errori RPC nella lingua
// dell'interfaccia, meta.ui sui messaggi [sistema] (il testo per il modello
// resta inglese) e sulle notice
import { uiError } from '../../main/ui-language'
import { UI } from '../../shared/ui-messages'
import type { ApiContext } from './context'

export function miscMethods(ctx: ApiContext): Record<string, (params: unknown[]) => unknown> {
  return {
    // ---- quick-ask (domanda effimera, non inquina il transcript) ----
    quickask: async ([agentId, question]) => {
      // fase 17b (A2): la domanda della quick ask è testo di una persona
      noteHumanText(String(question ?? ''))
      const agent = store.getAgent(agentId as string)
      // fase 16c (C3.3): il modello risolto («Come gli altri» compreso)
      const { resolveAgentModel } = await import('../../main/agent/model-defaults')
      const resolved = agent ? resolveAgentModel(agent, store.getSetting<MainModel | null>('models.main', null)) : null
      if (!agent || !resolved) throw uiError(UI.rpcConfigureProvider)
      const provider = providers.getProvider(resolved.providerId)
      if (!provider) throw uiError(UI.rpcProviderNotFound)
      // fase 3: ciò che il bot ha DETTO all'utente sono le send-message (il
      // testo libero è ragionamento interno e non entra nel contesto)
      const access = await auxiliaryTurn(agent)
      const context = auxiliaryHistory(store.getEntries(agent.id, access.floor), 'question')
        .map((e) => `${e.role === 'user' ? 'USER' : 'BOT'}: ${e.content.slice(0, 400)}`)
        .join('\n')
      const prompt = secondaryPrompts.quickAsk(context, question as string, currentUserLanguage())
      return access.run(async signal => {
        const modelPrices = store.getSetting<ModelPriceMap>('providers.modelPrices', {})
        const stream = llmStream(provider, resolved.model, [{ role: 'user', content: prompt }], [], signal, { modelPrices })
        let acc = ''
        let usage: import('../../main/agent/llm').LlmChunk['usage'] | undefined
        for await (const ch of stream) {
          if (ch.textDelta) acc += ch.textDelta
          if (ch.usage) usage = ch.usage
        }
        // fase 18a (E4): uso registrato della quick ask
        if (usage) {
          store.recordModelUsage({
            agentId: agentId as string,
            providerId: provider.id,
            providerKind: provider.kind,
            model: resolved.model,
            source: 'quick-ask',
            input: usage.input,
            output: usage.output,
            cacheRead: usage.cacheRead ?? 0,
            cacheWrite: usage.cacheWrite ?? 0,
            costUsd: usage.costUsd ?? null
          })
        }
        return acc
      })
    },

    // diagnostica
    ping: () => ({ pong: true, pid: process.pid, queue: ctx.worker.queueHealth() })
  }
}
