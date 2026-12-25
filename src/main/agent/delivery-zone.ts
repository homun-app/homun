import { isDeepStrictEqual } from 'node:util'
import { localTimeZone } from '../../daemon/tz'
import { UI } from '../../shared/ui-messages'
import { db, getAgent, getSetting, setSetting } from '../store/db'
import { deliveryTransaction } from '../store/delivery'
import { currentMission } from '../store/mission-context'
import { ui, uiText } from '../ui-language'
import { actionBlocked } from './permissions'

type Args = Record<string, unknown>
const key = 'userTimeZone'

function zone(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 100 || !/^(?:UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(value)) return null
  try { return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone }
  catch { return null }
}

function snapshot(owner: string, args: Args) {
  if (args.target !== 'delivery_zone' || args.action !== 'update' || currentMission() !== undefined ||
      Object.keys(args).some(k => !['action', 'target', 'timezone'].includes(k))) return null
  const bot = getAgent(owner)
  if (!bot || bot.parentId || bot.archivedAt != null || bot.deletedAt != null || actionBlocked('update_state', args)) return null
  const previous = getSetting<unknown>(key, '')
  const next = args.timezone === 'local' ? '' : zone(args.timezone)
  if (next === null || next === previous || typeof previous !== 'string') return null
  return { previous, next, requested: args.timezone, local: localTimeZone() }
}

// Only delivery of held messages follows this setting. Never move a schedule.
export function proposeDeliveryZone(owner: string, args: Args) {
  const view = snapshot(owner, args)
  if (!view) return null
  const display = (value: string) => value ? zone(value) ?? '—' : uiText(UI.deliveryLocal, { zone: view.local })
  const message = ui(UI.deliveryZone, { before: display(view.previous), after: display(view.next) })
  let used = false
  const commit = (agent: string, input: Args, check: () => void) => {
    if (used || agent !== owner) return false
    used = true
    const write = () => {
      check()
      if (!isDeepStrictEqual(view, snapshot(agent, input))) return false
      setSetting(key, view.next)
      return getSetting<string | null>(key, null) === view.next
    }
    const store = db()
    return store ? deliveryTransaction(store, write) : write()
  }
  return { message, commit }
}

export type ZoneCommit = NonNullable<ReturnType<typeof proposeDeliveryZone>>['commit']
