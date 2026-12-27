// Requests written before any model was connected wait in the queue. They start
// again as soon as their own assistant has a model, its own or the main one.
import { db, getAgent, getSetting, listProviders } from '../main/store/db'
import { releaseJobsHeldForModel } from '../main/store/jobs'
import { resolveAgentModel } from '../shared/agent-model'
import type { MainModel } from '../shared/types'

export function releaseWaitingRequests(): number {
  const main = getSetting<MainModel | null>('models.main', null)
  const providers = listProviders()
  // A main model whose provider is gone cannot answer either.
  const usable = main && providers.some((p) => p.id === main.providerId && p.enabled) ? main : null
  const released = releaseJobsHeldForModel(db(), Date.now(), (id) => {
    const agent = getAgent(id)
    return !!agent && resolveAgentModel(agent, usable, providers) !== null
  })
  if (released > 0) console.log(`[sandbotd] ${released} waiting requests start again: a model is available`)
  return released
}
