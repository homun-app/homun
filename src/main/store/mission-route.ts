import { resolveAgentModel } from '../../shared/agent-model'
import type { MainModel } from '../../shared/types'
import { getAgent, getSetting } from './db'

export function routeKey(route: Pick<MainModel, 'providerId' | 'model'>): string {
  return JSON.stringify([route.providerId, route.model])
}

// Snapshot identifiers only. Never persist credentials or resolve a missing
// explicit provider through the main model for a reviewed proposal.
export function coordinatorRoute(id: string): string | null {
  const agent = getAgent(id)
  const route = agent && resolveAgentModel(agent, getSetting<MainModel | null>('models.main', null))
  return route ? routeKey(route) : null
}
