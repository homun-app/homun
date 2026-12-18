import { createHash } from 'node:crypto'
import { botActor, memoryEngine, MemoryUnavailableError, type EngrammaEngine } from './engine'
import { memoryContextFloor } from '../store/db'

// A grant renewed for the same cell is a new authorization. Keep the original
// transcript for its owner but never include earlier turns in the model cache.
async function snapshot(engine: EngrammaEngine, actor: string) {
  const view = await engine.grants!.list()
  if (view.preset !== 'libero' && view.preset !== 'gestisci') throw Error('Unknown memory policy')
  const grants = view.grants.filter(g => g.inForce && (g.subject === actor || g.subject === 'host:*'))
  const rules = grants.map(g => JSON.stringify([g.id, g.cell, g.actions, g.until])).sort()
  const digest = createHash('sha256').update(JSON.stringify([actor, view.preset, rules])).digest('hex')
  const deadline = Math.min(Infinity, ...grants.filter(g => g.until !== undefined).map(g => Date.parse(g.until!)))
  if (!(Date.now() < deadline)) throw Error('Memory access expired')
  return { digest, deadline, managed: view.preset === 'gestisci' || grants.some(g => g.until || g.subject === actor) }
}

export async function beginMemoryTurn(agent: string, owner: string, controller: AbortController) {
  let engine: EngrammaEngine | undefined
  try { engine = await memoryEngine() } catch (error) {
    if (!(error instanceof MemoryUnavailableError)) throw error
  }
  const actor = botActor(owner)
  const policy = engine?.reader ? await snapshot(engine, actor) : null
  const digest = policy?.digest ?? 'offline'
  const floor = memoryContextFloor(agent, digest, !!policy?.managed)
  return {
    floor,
    buffered: !!policy,
    session: (id: string) => policy || floor ? id + '-' + digest + '-' + floor : id,
    async check() {
      if (!policy || !engine) return
      try {
        if (engine === await memoryEngine() && (await snapshot(engine, actor)).digest === policy.digest &&
          Date.now() < policy.deadline && !controller.signal.aborted) return
      } catch { /* a failed check never authorizes delivery */ }
      controller.abort(new Error('MEMORY_ACCESS_CHANGED'))
      throw controller.signal.reason
    }
  }
}
