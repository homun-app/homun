// A setting that holds a list or a table is changed by reading it, touching one entry and writing it back.
// Two changes close together would both start from the same reading, and the second would undo the first.
import { api } from '../store'

const queues = new Map<string, Promise<unknown>>()

/** One change after the other for each setting, each on what the one before left. Resolves to what was written. */
export function changeSetting<T>(key: string, fallback: T, change: (now: T) => T): Promise<T> {
  const mine = (queues.get(key) ?? Promise.resolve()).catch(() => undefined).then(async () => {
    const next = change(await api.settingsGet<T>(key, fallback))
    await api.settingsSet(key, next)
    return next
  })
  queues.set(key, mine)
  return mine
}

/** The bots whose notifications are off. */
export const MUTED = 'notifications.disabledAgents'

export const muteBot = (id: string, off: boolean): Promise<string[]> =>
  changeSetting<string[]>(MUTED, [], (all) => off ? [...new Set([...all, id])] : all.filter((x) => x !== id))
