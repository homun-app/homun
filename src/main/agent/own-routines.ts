import { currentMission } from '../store/mission-context'

/** The bot's own routines, one per line: without them it cannot act on one created in another chat. */
export async function ownRoutines(agentId: string): Promise<string> {
  // A team brief gives no access to what a bot does privately.
  if (currentMission() !== undefined) return ''
  const { listRoutines } = await import('../store/db')
  const { describeTrigger } = await import('../../shared/cron-human')
  const own = listRoutines(agentId).filter(r => r.agent_id === agentId)
  if (!own.length) return ''
  const shown = own.slice(0, 20).map(r => `- id ${r.id} "${r.title.replace(/\s+/g, ' ').slice(0, 120)}", ${describeTrigger(r.trigger, r.schedule, 'en')}, ${r.enabled ? 'active' : 'paused'}`)
  return ['Your routines:', ...shown, ...(own.length > 20 ? [`(${own.length - 20} more in Settings)`] : [])].join('\n')
}
