// The icon and color choices still being saved, one queue for each team. It lives outside the pickers:
// two of them can be open on the same team, and changing team closes one while its choice is still on
// its way. Whoever clicks last wins, from wherever they clicked.
import { useCallback, useSyncExternalStore } from 'react'
import type { TeamColor, TeamIcon } from '../../../shared/team-look'

type Look = { icon?: TeamIcon | null; color?: TeamColor | null }
/** What to show over the saved look, and whether the last choice was refused. */
type Saving = { picked: Look; failed: boolean }

const IDLE: Saving = { picked: {}, failed: false }
const saving = new Map<string, Saving>()
const queues = new Map<string, Promise<void>>()
/** The last click on each field. */
const last = new Map<string, Look>()
const listeners = new Set<() => void>()

function set(team: string, next: Saving): void {
  if (!next.failed && Object.keys(next.picked).length === 0) saving.delete(team)
  else saving.set(team, next)
  for (const tell of listeners) tell()
}

/** One save at a time, in the order of the clicks. The choice shows at once, and until the engine has answered. */
export function saveLook(team: string, look: Look, send: (look: Look) => Promise<void>): Promise<void> {
  const fields = Object.keys(look) as Array<keyof Look>
  for (const field of fields) last.set(`${team} ${field}`, look)
  set(team, { picked: { ...saving.get(team)?.picked, ...look }, failed: false })
  const settle = (refused: boolean): void => {
    // a field chosen again meanwhile belongs to the later click, refused or not
    const mine = fields.filter((field) => last.get(`${team} ${field}`) === look)
    const now = saving.get(team) ?? IDLE
    const picked = { ...now.picked }
    for (const field of mine) {
      last.delete(`${team} ${field}`)
      delete picked[field]
    }
    set(team, { picked, failed: now.failed || (refused && mine.length > 0) })
  }
  const turn = (queues.get(team) ?? Promise.resolve())
    .then(() => send(look))
    .then(() => settle(false), () => settle(true))
    .then(() => { if (queues.get(team) === turn) queues.delete(team) })
  queues.set(team, turn)
  return turn
}

export function lookSaving(team: string): Saving {
  return saving.get(team) ?? IDLE
}

export function useLookSaving(team: string): Saving {
  const read = useCallback(() => lookSaving(team), [team])
  return useSyncExternalStore(watchLooks, read, read)
}

function watchLooks(tell: () => void): () => void {
  listeners.add(tell)
  return () => { listeners.delete(tell) }
}
