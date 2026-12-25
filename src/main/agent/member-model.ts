import { isDeepStrictEqual } from 'node:util'
import { mainAgentOf } from '../../daemon/presence'
import { resolveAgentModel } from '../../shared/agent-model'
import { providerPlace } from '../../shared/network-host'
import type { MainModel, ModelPriceMap } from '../../shared/types'
import { UI } from '../../shared/ui-messages'
import { ui, uiText, uiLanguage } from '../ui-language'
import { deliveryTransaction } from '../store/delivery'
import { db, getAgent, getSetting, listAgents, updateAgent } from '../store/db'
import { currentMission } from '../store/mission-context'
import { modelCapabilities } from './llm-pi'
import { actionBlocked } from './permissions'
import { listProviders, listProviderModels, modelSupportsTools } from './providers'
import { resolveTeammate, type TeamScope } from './team-member'

const fields = new Set(['target', 'action', 'recipient', 'provider', 'model'])
type Input = Record<string, unknown>

// The snapshot stays in the daemon. Only the display values enter the card.
function snapshot(owner: string, input: Input, scope: TeamScope) {
  if (input.target !== 'member_model' || typeof input.recipient !== 'string' || !input.recipient.trim() ||
      Object.keys(input).some(k => !fields.has(k)) || currentMission() !== scope.mission) return null
  const follow = input.action === 'follow_main'
  if (follow ? input.provider !== undefined || input.model !== undefined :
      input.action !== 'change_model' || typeof input.provider !== 'string' || !input.provider ||
      typeof input.model !== 'string' || !input.model) return null
  const member = resolveTeammate(owner, input.recipient, scope)
  if (!member || mainAgentOf(listAgents(), getSetting<string | null>('mainAgentId', null))?.id === member.id ||
      actionBlocked('update_agent', { agentId: member.id }) || actionBlocked('update_state', input)) return null
  const bot = getAgent(member.id)
  if (!bot) return null
  const main = getSetting<MainModel | null>('models.main', null)
  const providers = listProviders().filter(p => p.enabled)
  const old = resolveAgentModel(bot, main, providers)
  const matches = providers.filter(p => follow ? p.id === main?.providerId :
    p.id === input.provider || p.name === input.provider)
  const provider = matches[0]
  const model = follow ? main?.model : input.model
  if (matches.length !== 1 || !provider || typeof model !== 'string' || !model) return null
  const patch = follow ? { providerId: null, model: null } : { providerId: provider.id, model }
  if (bot.providerId === patch.providerId && bot.model === patch.model) return null
  const caps = modelCapabilities(provider, model, getSetting<ModelPriceMap>('providers.modelPrices', {}))
  if (caps.tools === false) return null
  const previous = providers.find(p => p.id === old?.providerId)
  return { owner, ...member, recipient: bot.name, model, follow, patch, provider, previous, old,
    prior: [bot.providerId, bot.model, bot.thinking], main: follow || old?.followsMain ? main : null,
    cost: caps.cost, mission: scope.mission }
}

type Snapshot = NonNullable<ReturnType<typeof snapshot>>

async function available(s: Snapshot) {
  try {
    const models = await listProviderModels(s.provider)
    return models.some(m => m.id === s.model && m.tools !== false) &&
      (await modelSupportsTools(s.provider, s.model)).ok
  } catch { return false }
}

export async function proposeModel(owner: string, input: Input, scope: TeamScope) {
  const s = snapshot(owner, input, scope)
  if (!s || !await available(s) || !isDeepStrictEqual(s, snapshot(owner, input, scope))) return null
  const place = s.provider.kind === 'homun-local' ? 'mac' :
    /[:-]cloud$/i.test(s.model) ? 'internet' : providerPlace(s.provider)
  const destination = uiText(place === 'mac' ? UI.memberMac : place === 'rete' ? UI.memberNetwork : UI.memberCloud)
  const amount = new Intl.NumberFormat(uiLanguage(), { maximumSignificantDigits: 15 })
  const cost = s.cost && Number.isFinite(s.cost.input) && Number.isFinite(s.cost.output)
    ? uiText(UI.memberPrice, { input: amount.format(s.cost.input), output: amount.format(s.cost.output) })
    : uiText(UI.memberUnknown)
  const follow = uiText(UI.memberFollow) + ' · '
  const before = s.old ? (s.old.followsMain ? follow : '') + (s.previous?.name ?? s.old.providerId) + ' / ' + s.old.model : '—'
  const after = (s.follow ? follow : '') + s.provider.name + ' / ' + s.model
  const message = ui(UI.memberModel, { recipient: s.recipient, team: s.team, before, after, destination, cost })
  // Keep the permission bound to the exact request, including the provider
  // account and price. Re-read all local state after the last network await.
  const commit = async (agent: string, args: Input, check: () => void) => {
    if (agent !== owner || !isDeepStrictEqual(s, snapshot(agent, args, scope)) || !await available(s)) return false
    const write = () => {
      check()
      if (!isDeepStrictEqual(s, snapshot(agent, args, scope))) return false
      updateAgent(s.id, s.patch)
      return true
    }
    const store = db()
    return store ? deliveryTransaction(store, write) : write()
  }
  return { message, commit }
}

export type ModelCommit = NonNullable<Awaited<ReturnType<typeof proposeModel>>>['commit']
