import { openChatText } from '../main/store/chat-protection'
import { routeKey } from '../main/store/mission-route'
import { ensureLocalTurnProvider } from './local-model'
import { drainMissionCall } from '../main/agent/call-usage'
import { sourceBrief } from '../main/store/mission-sources'
import type { DatabaseSync } from 'node:sqlite'
import type { MainModel, ModelPriceMap } from '../shared/types'
import type { Job } from '../main/store/jobs'
import { getAgent, getSetting } from '../main/store/db'
import { resolveAgentModel } from '../shared/agent-model'
import { getProvider } from '../main/agent/providers'
import { llmStream } from '../main/agent/llm'

// One explicitly requested, tool-free call. Only a separate local decision
// may schedule group turns. Missing output leaves the plan editable.
export async function proposeMissionPlan(db: DatabaseSync, job: Job, stream = llmStream): Promise<void> {
  const root = Number(job.payload.missionId)
  const brief = db.prepare(`SELECT m.proposal_route, m.criteria, m.citation, m.excerpt, m.sources, g.group_id, g.text FROM team_missions m
    JOIN group_messages g ON g.id=m.root AND g.group_id=m.group_id
    WHERE m.root=? AND m.coordinator=? AND m.state='planning' AND m.plan IS NULL`).get(root, job.agent_id)
  if (!brief) return
  const agent = getAgent(job.agent_id)
  if (!agent) return
  const resolved = resolveAgentModel(agent, getSetting<MainModel | null>('models.main', null))
  if (!resolved || !brief.proposal_route || brief.proposal_route !== routeKey(resolved)) return
  const provider = getProvider(resolved.providerId)
  if (!provider || provider.enabled === false) return
  try {
    // The integrated server assigns its endpoint and key at startup, never in settings.
    const objective = openChatText(db, 'group_messages', Number(brief.group_id), root, brief.text)
    const active = await ensureLocalTurnProvider(provider)
    const response = await drainMissionCall({
      agentId: agent.id, providerId: provider.id, providerKind: provider.kind, model: resolved.model, source: 'mission-plan'
    }, stream(active, resolved.model, [
      { role: 'system', content: 'Propose a short numbered work plan in the language of the objective. Only plan. Never claim to have acted. Identify sources, checks for each criterion and any action needing approval. Use plain text under 1500 characters.' },
      { role: 'user', content: JSON.stringify({ objective, criteria: JSON.parse(String(brief.criteria)), ...sourceBrief(brief) }) }
    ], [], AbortSignal.timeout(60000), {
      maxRetries: 0, direct: true, modelPrices: getSetting<ModelPriceMap>('providers.modelPrices', {})
    }))
    const plan = response.text.trim()
    if (!plan || plan.length > 1500 || response.toolCalls.length || response.finishReason !== 'stop') return
    db.prepare("UPDATE team_missions SET plan=? WHERE root=? AND state='planning' AND plan IS NULL").run(plan, root)
  } catch {
    // No implicit retries or provider fallback. The user can supply a plan.
    console.warn('[mission-plan] Unable to prepare a plan')
  }
}
