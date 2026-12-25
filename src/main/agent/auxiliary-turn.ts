import { beginMemoryTurn } from '../memory/turn-access'
import { uiError, UI } from '../ui-language'
import type { Agent } from '../../shared/types'

// Auxiliary calls buffer their entire answer. Recheck before any provider
// request, during slow streams, and at delivery even for a one-chunk reply.
export async function auxiliaryTurn(agent: Agent) {
  const controller = new AbortController()
  const access = await beginMemoryTurn(agent.id, agent.parentId ?? agent.id, controller)
  return {
    floor: access.floor,
    async run<T>(request: (signal: AbortSignal) => Promise<T>): Promise<T> {
      let pending: Promise<void> | undefined
      let timer: ReturnType<typeof setInterval> | undefined
      try {
        await access.check()
        if (access.buffered) timer = setInterval(() => {
          if (!pending) pending = access.check().catch(() => controller.abort()).finally(() => { pending = undefined })
        }, 250)
        const result = await request(controller.signal)
        clearInterval(timer)
        await pending
        await access.check()
        return result
      } catch (error) {
        if (controller.signal.aborted) throw uiError(UI.memoryAccessChanged)
        throw error
      } finally { clearInterval(timer) }
    }
  }
}
