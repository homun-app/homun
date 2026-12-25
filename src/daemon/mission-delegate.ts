import { assertAttempt } from '../main/store/attempt'
import { drainMissionCall } from '../main/agent/call-usage'
import { deliveryTransaction } from '../main/store/delivery'
import { parseMentions } from '../main/agent/group-turns'
import { db, getAgent, getSetting } from '../main/store/db'
import { addGroupMessage, getGroup, groupMemberIds, getGroupMessage } from '../main/store/groups'
import { currentMission } from '../main/store/mission-context'
import { getProvider } from '../main/agent/providers'
import { llmStream } from '../main/agent/llm'
import { resolveAgentModel } from '../shared/agent-model'
import type { MainModel } from '../shared/types'
import { ensureLocalTurnProvider, localModelCatalogEntry, localModelInstalledPathOf } from './local-model'

export interface MissionAssignment {
  root: number
  group: number
  message: number
  expires: number
}

/** Whether this member can take a specialist turn at all: only the built-in local model answers them. */
export function specialistReady(member: string): boolean {
  const agent = getAgent(member)
  if (!agent || agent.deletedAt !== null || agent.archivedAt !== null) return false
  const route = resolveAgentModel(agent, getSetting<MainModel | null>('models.main', null))
  const local = getProvider('homun-local')
  return route?.providerId === 'homun-local' && route.model === localModelCatalogEntry().id &&
    local?.kind === 'homun-local' && local.enabled !== false && !!localModelInstalledPathOf()
}

// A specialist gets only the coordinator's addressed message. No history,
// memory, tools, fallback routes, follow-up dispatch or implicit file access.
export async function runMissionDelegate(member: string, a: MissionAssignment) {
  const { root, group, message, expires } = a
  if (currentMission() !== root) throw Error('Missing mission scope')
  assertAttempt()
  const store = db()
  const source = getGroupMessage(message)
  const mission = store.prepare('SELECT coordinator FROM team_missions WHERE root=? AND group_id=?').get(root, group)
  if (!mission || member === mission.coordinator || !source || source.group_id !== group || source.root_id !== root ||
    source.author_kind !== 'agent' || source.author_id !== mission.coordinator || source.summary) return
  const reserved = store.prepare(`INSERT OR IGNORE INTO mission_delegations(root,member,message,expires,status)
    VALUES(?,?,?,?,'pending')`).run(root, member, message, expires)
  if (!reserved.changes) return
  const finish = (status: string) => store.prepare("UPDATE mission_delegations SET status=? WHERE root=? AND member=? AND status='pending'")
    .run(status, root, member)
  // A shared post otherwise gives every local model an identical assignment.
  // Refer only to positions already visible in the message, never to private roles.
  let address = ''
  const active = (finishing = false) => {
    assertAttempt()
    const team = getGroup(group)
    const agent = getAgent(member)
    if (!team || team.deleted_at !== null || team.archived_at !== null || team.coordinator_id !== mission.coordinator ||
        !agent || agent.deletedAt !== null || agent.archivedAt !== null || !groupMemberIds(group, root).includes(member) ||
        !store.prepare("SELECT 1 FROM team_missions WHERE root=? AND state IN ('open',?)").get(root, finishing ? 'paused' : 'open')) return false
    const recipients = parseMentions(source.text, groupMemberIds(group, root).map(id => ({ id, name: getAgent(id)?.name ?? id })))
    const replacement = store.prepare('SELECT 1 FROM mission_reassignments WHERE root=? AND message=? AND member=?')
      .get(root, message, member)
    if (!replacement && !recipients.all && !recipients.ids.includes(member)) return false
    if (replacement && (recipients.all || recipients.ids.length > 1)) return false
    const currentAddress = replacement
      ? ' The user reassigned this single request to you. The original addressee is no longer responsible.'
      : !recipients.all && recipients.ids.length > 1
      ? ' You are recipient ' + (recipients.ids.indexOf(member) + 1) + ' of ' + recipients.ids.length +
        ' in order of first distinct @mention. Answer only the part for that recipient.'
      : ''
    if (finishing && currentAddress !== address) return false
    address = currentAddress
    return specialistReady(member)
  }
  try {
    if (Date.now() >= expires) { finish('expired'); return }
    if (!active() || source.text.length > 4000) { finish('denied'); return }
    const model = localModelCatalogEntry().id
    const provider = await ensureLocalTurnProvider(getProvider('homun-local')!)
    if (Date.now() >= expires) { finish('expired'); return }
    if (!active()) { finish('denied'); return }
    const response = await drainMissionCall({
      agentId: member, providerId: provider.id, providerKind: provider.kind, model, source: 'mission-delegate'
    }, llmStream(provider, model, [
      { role: 'system', content: 'Answer the assigned question briefly for the team in the language of the assignment. Use only the supplied information. If you decline the whole assignment, return only [[DECLINE]]. For partial answers report what you know and state any missing facts. Do not claim to have used tools or taken actions. Return plain text.' + address },
      { role: 'user', content: source.text }
    ], [], AbortSignal.timeout(expires - Date.now()), { maxRetries: 0 }))
    const text = response.text.trim()
    if (Date.now() >= expires) { finish('expired'); return }
    if (!active(true)) { finish('denied'); return }
    if (!text || text.length > 4000 || response.toolCalls.length || response.finishReason !== 'stop') {
      finish('failed')
      return
    }
    // A refusal is terminal for this reservation, but provides no evidence.
    // Never infer it from prose, partial answers or quoted markers.
    if (text === '[[DECLINE]]') { finish('declined'); return }
    // A reply is evidence for the coordinator, never another delegation.
    deliveryTransaction(store, () => {
      addGroupMessage({ groupId: group, authorId: member, authorKind: 'agent', authorName: getAgent(member)!.name,
        text, replyTo: message, rootId: root, depth: source.depth + 1, automatic: !!source.automatic })
      finish('delivered')
    })
  } catch {
    finish(Date.now() >= expires ? 'expired' : 'failed')
  }
}
