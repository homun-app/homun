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
import type { FallbackRoute, MainModel } from '../shared/types'
import { approvedRoutes, spentOnMission, teamModels, TEAM_OUTPUT_TOKENS, worstCost, wrongProduct } from '../main/agent/team-models'
import { MAX_TEAM_MODELS, sameRoute, staysLocal } from '../shared/team-models'
import { MissionPaused } from '../main/agent/turn-held'
import { ensureLocalTurnProvider, localModelCatalogEntry, localModelInstalledPathOf } from './local-model'

export interface MissionAssignment {
  root: number
  group: number
  message: number
  expires: number
}

/** Total time a specialist has for one assignment. */
export const SPECIALIST_MS = 120_000
const PAUSE_CHECK_MS = 200
// Assignments being answered by this process, so a second runner never doubles a live call.
const answering = new Set<string>()

const PAID_MS = 90_000
/** Every model may use its whole time before the turn itself expires. */
export const ASSIGNMENT_TIMEOUT_MS = SPECIALIST_MS + MAX_TEAM_MODELS * PAID_MS + 60_000
const SYSTEM = 'Answer the assigned question briefly for the team in the language of the assignment. Use only the supplied information. If you decline the whole assignment, return only [[DECLINE]]. For partial answers report what you know and state any missing facts. Do not claim to have used tools or taken actions. Return plain text.'

function localReady(): boolean {
  const local = getProvider('homun-local')
  return local?.kind === 'homun-local' && local.enabled !== false && !!localModelInstalledPathOf()
}

/** The models that may answer for this member, in order: the built-in one, then those the user approved on the bot. */
function rungs(member: string): FallbackRoute[] {
  const agent = getAgent(member)
  if (!agent || agent.deletedAt !== null || agent.archivedAt !== null) return []
  const builtIn = { providerId: 'homun-local', model: localModelCatalogEntry().id }
  const approved = approvedRoutes(member)
  const own = resolveAgentModel(agent, getSetting<MainModel | null>('models.main', null))
  return [...(localReady() && (approved.length || (own && sameRoute(own, builtIn))) ? [builtIn] : []), ...approved]
}

/** Whether this member can take a specialist turn at all. */
export const specialistReady = (member: string): boolean => rungs(member).length > 0

// A specialist gets only the coordinator's addressed message. No history,
// memory, tools, fallback routes, follow-up dispatch or implicit file access.
export async function runMissionDelegate(member: string, a: MissionAssignment) {
  const { root, group, message } = a
  let { expires } = a
  if (currentMission() !== root) throw Error('Missing mission scope')
  assertAttempt()
  const store = db()
  const source = getGroupMessage(message)
  const mission = store.prepare('SELECT coordinator FROM team_missions WHERE root=? AND group_id=?').get(root, group)
  if (!mission || member === mission.coordinator || !source || source.group_id !== group || source.root_id !== root ||
    source.author_kind !== 'agent' || source.author_id !== mission.coordinator || source.summary) return
  const reserved = store.prepare(`INSERT OR IGNORE INTO mission_delegations(root,member,message,expires,status)
    VALUES(?,?,?,?,'pending')`).run(root, member, message, expires)
  const key = root + ':' + member
  if (!reserved.changes) {
    // Still pending with nobody answering: a crash or a pause cut the call off. The local model
    // has no cost and no side effects, and the reply commits with its status, so asking again is safe.
    const held = store.prepare('SELECT status, message FROM mission_delegations WHERE root=? AND member=?').get(root, member)
    if (held?.status !== 'pending' || held.message !== message || answering.has(key)) return
    expires = Date.now() + SPECIALIST_MS
    store.prepare('UPDATE mission_delegations SET expires=? WHERE root=? AND member=?').run(expires, root, member)
  }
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
  const paused = () => !!store.prepare("SELECT 1 FROM team_missions WHERE root=? AND state='paused'").get(root)
  const stop = new AbortController()
  // The bot was archived or removed: nobody will read the answer, so stop paying for it.
  const gone = new AbortController()
  const watch = setInterval(() => {
    if (paused()) stop.abort(new MissionPaused())
    const agent = getAgent(member)
    if (!agent || agent.deletedAt !== null || agent.archivedAt !== null || !groupMemberIds(group, root).includes(member)) gone.abort()
  }, PAUSE_CHECK_MS)
  watch.unref()
  answering.add(key)
  type Failure = 'unavailable' | 'failed' | 'expired' | 'check'
  const answer = (r: FallbackRoute) => store.prepare('SELECT status FROM mission_escalations WHERE root=? AND member=? AND provider=? AND model=?')
    .get(root, member, r.providerId, r.model)?.status
  const mark = (r: FallbackRoute, status: string, reason: Failure, estimate: number | null) => store.prepare(`INSERT INTO mission_escalations
    (root,member,provider,model,reason,estimate,status,at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(root,member,provider,model)
    DO UPDATE SET reason=excluded.reason, estimate=excluded.estimate, status=excluded.status`)
    .run(root, member, r.providerId, r.model, reason, estimate, status, Date.now())
  let failure: Failure = 'unavailable'
  try {
    if (paused()) throw new MissionPaused()
    if (!active() || source.text.length > 4000) { finish('denied'); return }
    const ladder = rungs(member)
    // An answered question or a call cut off by a restart: the models before it have already failed.
    const last = store.prepare('SELECT provider, model, reason FROM mission_escalations WHERE root=? AND member=? ORDER BY at DESC, rowid DESC LIMIT 1')
      .get(root, member) as { provider: string; model: string; reason: Failure } | undefined
    if (last) failure = last.reason
    const at = last ? ladder.findIndex(r => r.providerId === last.provider && r.model === last.model) : 0
    // Waiting in the queue is not the local model's fault: never climb to a paid one because of it.
    if (!last && ladder.length > 1 && ladder[0]!.providerId === 'homun-local') {
      expires = Date.now() + SPECIALIST_MS
      store.prepare("UPDATE mission_delegations SET expires=? WHERE root=? AND member=? AND status='pending'").run(expires, root, member)
    }
    for (const route of at >= 0 ? ladder.slice(at) : ladder.filter(r => r.providerId !== 'homun-local')) {
      const builtIn = route.providerId === 'homun-local'
      if (paused()) throw new MissionPaused()
      if (!active()) { finish('denied'); return }
      if (!builtIn) {
        const provider = getProvider(route.providerId)
        const before = answer(route)
        if (!provider || before === 'denied' || !approvedRoutes(member).some(r => sameRoute(r, route))) continue
        const estimate = worstCost(provider, route.model, source.text.length + SYSTEM.length)
        const spent = spentOnMission(store, root, member), { cap } = teamModels(member)
        // A remote model listed as free still receives the text: only the user's own network skips the limit.
        const within = staysLocal(provider, route.model) || (cap > 0 && estimate !== null && spent !== null && spent + estimate <= cap)
        if (before !== 'approved' && !within) {
          mark(route, 'asked', failure, estimate)
          throw new MissionPaused()
        }
        mark(route, 'used', failure, estimate)
        expires = Date.now() + PAID_MS
        store.prepare("UPDATE mission_delegations SET expires=? WHERE root=? AND member=? AND status='pending'").run(expires, root, member)
      } else if (Date.now() >= expires) { failure = 'expired'; continue }
      try {
        const provider = builtIn ? await ensureLocalTurnProvider(getProvider('homun-local')!) : getProvider(route.providerId)!
        if (paused()) throw new MissionPaused()
        if (Date.now() >= expires) { failure = 'expired'; continue }
        if (!active()) { finish('denied'); return }
        const response = await drainMissionCall({
          agentId: member, providerId: provider.id, providerKind: provider.kind, model: route.model, source: 'mission-delegate'
        }, llmStream(provider, route.model, [
          { role: 'system', content: SYSTEM + address },
          { role: 'user', content: source.text }
        ], [], AbortSignal.any([stop.signal, gone.signal, AbortSignal.timeout(expires - Date.now())]),
        { maxRetries: 0, direct: true, ...(builtIn ? {} : { limits: { maxTokens: TEAM_OUTPUT_TOKENS } }) }))
        const text = response.text.trim()
        if (Date.now() >= expires) { failure = 'expired'; continue }
        if (!active(true)) { finish('denied'); return }
        if (!text || text.length > 4000 || response.toolCalls.length || response.finishReason !== 'stop') { failure = 'failed'; continue }
        // A refusal is terminal for this reservation, but provides no evidence.
        // Never infer it from prose, partial answers or quoted markers.
        if (text === '[[DECLINE]]') { finish('declined'); return }
        // With nobody left to ask, the coordinator still gets the answer and checks it, as always.
        if (route !== ladder.at(-1) && wrongProduct(text)) { failure = 'check'; continue }
        // A reply is evidence for the coordinator, never another delegation.
        deliveryTransaction(store, () => {
          addGroupMessage({ groupId: group, authorId: member, authorKind: 'agent', authorName: getAgent(member)!.name,
            text, replyTo: message, rootId: root, depth: source.depth + 1, automatic: !!source.automatic })
          finish('delivered')
        })
        return
      } catch (e) {
        if (e instanceof MissionPaused || stop.signal.aborted) throw new MissionPaused()
        if (gone.signal.aborted) { finish('denied'); return }
        failure = Date.now() >= expires ? 'expired' : 'failed'
      }
    }
    finish(failure === 'expired' ? 'expired' : 'failed')
  } catch (e) {
    if (e instanceof MissionPaused || stop.signal.aborted) throw new MissionPaused()
    finish('failed')
  } finally {
    clearInterval(watch)
    answering.delete(key)
  }
}
