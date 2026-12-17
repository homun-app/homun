import type { TranscriptEntry } from '../../shared/types'
import { widgetPayload, responseDisplayText } from './widgets'

// Context and authority are separate. A widget can carry a reference to
// existing owner words, never supply a replacement instruction or grant.
export type RequestContext = { id: number; text: string; sameRequest: boolean }
const sameSignup = /^(?:(?:no[, .:–-]+)?(?:nuova iscrizione|nuova registrazione|nuovo account|new registration|new account|sign up)|generane (?:tu )?una|genera (?:tu )?(?:la |una )?password(?: in cassaforte)?|generate (?:one|a password))$/i

export function linkedRequest(entries: TranscriptEntry[], turnId: number, replyTo: number, agent: string, now: number): RequestContext | undefined {
  const idx = entries.findIndex(e => e.id === turnId)
  const reply = entries[idx]
  if (!reply || reply.agentId !== agent || reply.meta?.respondedTo !== replyTo || reply.role !== 'user') return
  const i = entries.findIndex(e => e.id === replyTo)
  const card = entries[i]
  if (!card || i >= idx || card.agentId !== agent || card.meta?.widgetDismissed) return
  const widget = widgetPayload(card)
  const choice = card.meta?.respondedValue
  if (!widget || typeof choice !== 'string' || responseDisplayText(widget, choice) !== reply.content) return
  const between = entries.slice(i + 1, idx)
  if (between.length !== 1 || between.some(e => e.kind !== 'event' || e.meta?.turnEnd !== 'AWAITING_USER')) return
  const root = entries.find(e => e.id === card.meta?.requestRoot)
  if (!root || root.id >= card.id || root.agentId !== agent || root.kind !== 'message' || root.role !== 'user' ||
      root.meta?.initiator || root.meta?.fromAgentId || root.meta?.respondedTo != null ||
      now < root.createdAt || now - root.createdAt > 30 * 60_000) return
  if ([card,reply].some(e=>e.meta?.taskId !== root.meta?.taskId || e.meta?.missionRoot !== root.meta?.missionRoot)) return
  if (entries.some(e=>e.id>root.id && e.id<card.id && e.agentId===agent && e.role==='user' &&
      e.kind==='message' && e.meta?.taskId===root.meta?.taskId && e.meta?.missionRoot===root.meta?.missionRoot &&
      !e.meta?.initiator && !e.meta?.fromAgentId && e.meta?.revisionOf!==root.id)) return
  return {
    id: root.id, text: root.content,
    sameRequest: !card.meta?.revision && card.meta?.continueSignup === true && sameSignup.test(reply.content.trim())
  }
}
