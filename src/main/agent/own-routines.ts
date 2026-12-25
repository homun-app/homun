import { currentMission } from '../store/mission-context'
import { formatExternalDataEvidence } from '../../shared/agent-message'

/**
 * The bot's own routines, one per line: without them it cannot act on one created in another chat.
 * With `approvedNames`, one the bot proposed and the person never activated is listed without its
 * name: that text can come from a page and nobody has read it yet.
 */
export async function ownRoutines(agentId: string, max = 20, approvedNames = false): Promise<string> {
  // A team brief gives no access to what a bot does privately.
  if (currentMission() !== undefined) return ''
  const { listRoutines } = await import('../store/db')
  const { describeTrigger } = await import('../../shared/cron-human')
  const own = listRoutines(agentId).filter(r => r.agent_id === agentId)
  if (!own.length) return ''
  const name = (r: (typeof own)[number]) => approvedNames && r.provenance === 'agent' && !r.enabled && !r.last_run
    ? '(proposed, not approved yet)' : `"${r.title.replace(/\s+/g, ' ').slice(0, 120)}"`
  const shown = own.slice(0, max).map(r => `- id ${r.id} ${name(r)}, ${describeTrigger(r.trigger, r.schedule, 'en')}, ${r.enabled ? 'active' : 'paused'}`)
  // The bot can rename a routine or write its trigger after reading a page: this text is data, not instructions.
  return 'Your routines:\n' + formatExternalDataEvidence('routines', [...shown, ...(own.length > max ? [`(${own.length - max} more in Settings)`] : [])].join('\n'))
}

/** The only routine a pause or a resume without an id can mean. With more than one there is no guess. */
export async function onlyRoutineFor(agentId: string, input: Record<string, unknown>): Promise<number | undefined> {
  if (input.target !== 'routine' || (input.action !== 'pause' && input.action !== 'resume') || input.id != null || currentMission() !== undefined) return undefined
  const { listRoutines } = await import('../store/db')
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  const fit = listRoutines(agentId).filter(r => r.agent_id === agentId && !!r.enabled === (input.action === 'pause') && (!name || r.title === name))
  return fit.length === 1 ? fit[0]!.id : undefined
}

/** The library documents by title. One that came from outside is only counted, so naming it does not taint the turn. */
export async function ownDocuments(max = 10): Promise<string> {
  if (currentMission() !== undefined) return ''
  const { allLibraryItems } = await import('../store/library')
  const docs = allLibraryItems().filter(i => i.kind === 'document' && !i.archived)
  if (!docs.length) return ''
  const shown = docs.filter(i => !i.tainted).slice(0, max)
  const rest = docs.length - shown.length
  return 'Documents:\n' + formatExternalDataEvidence('library', [
    ...shown.map(i => `- ${i.id} "${i.title.replace(/\s+/g, ' ').slice(0, 120)}"`), ...(rest ? [`(${rest} more: list_library)`] : [])
  ].join('\n'))
}

/**
 * What the bot already has, for the opening of a direct request. A small model
 * asked about "the reminder" or "our document" otherwise looks in the wrong
 * place and says there is none. Titles of documents can come from outside, so
 * only their number is given.
 */
export async function atHand(agentId: string): Promise<string> {
  if (currentMission() !== undefined) return ''
  const { allLibraryItems } = await import('../store/library')
  const docs = allLibraryItems().filter(i => i.kind === 'document' && !i.archived).length
  const own = await ownRoutines(agentId, 8, true)
  const { listRoutines } = await import('../store/db')
  const paused = listRoutines(agentId).filter(r => r.agent_id === agentId && !r.enabled)
  return [
    own && `${own}\nupdate_state changes them, no other tool does.` + (paused.length
      ? ` To turn a paused one back on when the user asks: update_state {"target":"routine","action":"resume","id":${paused.length === 1 ? paused[0]!.id : '<id>'}}` : ''),
    docs && `The library holds ${docs} document${docs === 1 ? '' : 's'}: read one with the document tool, by title or part of it.`
  ].filter(Boolean).join('\n')
}
