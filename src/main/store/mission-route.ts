import { createHash } from 'node:crypto'
import { getProvider } from '../agent/providers'
import { resolveAgentModel } from '../../shared/agent-model'
import type { MainModel } from '../../shared/types'
import { getAgent, getSetting } from './db'

export function routeKey(route: Pick<MainModel, 'providerId' | 'model'>): string | null {
  const provider = getProvider(route.providerId)
  if (!provider?.enabled) return null
  // Bind the configured destination, never the transient integrated server port.
  // URLs may contain private paths or query strings. Keep them out of the plan.
  const key = JSON.stringify([route.providerId, route.model, provider.kind, provider.baseUrl])
  return createHash('sha256').update(key).digest('hex')
}

// Never persist credentials or resolve a missing
// explicit provider through the main model for a reviewed proposal.
export function coordinatorRoute(id: string): string | null {
  const agent = getAgent(id)
  const route = agent && resolveAgentModel(agent, getSetting<MainModel | null>('models.main', null))
  return route ? routeKey(route) : null
}
