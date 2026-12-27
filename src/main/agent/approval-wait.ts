// The one place where a bot waits for the person: how long a request stays
// valid, and what must not run out in the meantime.
import { getSetting } from '../store/db'

export type Answer = 'allow' | 'deny' | 'timeout' | 'superseded' | 'cancelled'

export const APPROVAL_WAIT_MS = 30 * 60_000
/** After this long, a yes on a page counts only if the page is still the same. */
export const LATE_ANSWER_MS = 5 * 60_000
/** Timers stop while the Mac sleeps: the clock is read again this often. */
const CLOCK_MS = 15_000

const waits = new Map<string, { total: number; since: number | null }>()

export const waitingForAnswer = (agentId: string): boolean => waits.get(agentId)?.since != null

/** All the time this bot has spent waiting for the person, the current wait included. */
export function answerWaitMs(agentId: string): number {
  const w = waits.get(agentId)
  return w ? w.total + (w.since === null ? 0 : Math.max(0, Date.now() - w.since)) : 0
}

/** No answer in time is a no, and so is a yes that arrives after the time is up. */
export async function waitForAnswer(
  agentId: string,
  approvals: Map<string, (decision: Exclude<Answer, 'timeout'>) => void>,
  approvalId: string,
  validMs = getSetting<number>('permissions.timeoutMs', APPROVAL_WAIT_MS)
): Promise<Answer> {
  const since = Date.now()
  const wait = waits.get(agentId) ?? { total: 0, since: null }
  waits.set(agentId, wait)
  wait.since = since
  const left = (): number => since + validMs - Date.now()
  let timer: NodeJS.Timeout | undefined
  try {
    return await new Promise<Answer>((resolve) => {
      approvals.set(approvalId, (d) => resolve(d === 'allow' && left() <= 0 ? 'timeout' : d))
      const check = (): void => {
        if (left() <= 0) resolve('timeout')
        else timer = setTimeout(check, Math.min(left(), CLOCK_MS))
      }
      check()
    })
  } finally {
    clearTimeout(timer)
    approvals.delete(approvalId)
    wait.total += Math.max(0, Date.now() - since)
    wait.since = null
  }
}
