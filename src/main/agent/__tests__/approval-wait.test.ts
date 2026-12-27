import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { APPROVAL_WAIT_MS, answerWaitMs, waitForAnswer, waitingForAnswer, type Answer } from '../approval-wait'

const MIN = 60_000
beforeEach(() => { vi.useFakeTimers({ now: 1_000_000 }) })
afterEach(() => { vi.useRealTimers() })

const ask = (agent: string, ms = APPROVAL_WAIT_MS) => {
  const approvals = new Map<string, (d: Exclude<Answer, 'timeout'>) => void>()
  const answer = waitForAnswer(agent, approvals, 'a1', ms)
  return { approvals, answer }
}

it('takes a yes given after 20 minutes, and no answer after 30 is not a yes', async () => {
  expect(APPROVAL_WAIT_MS).toBe(30 * MIN)
  const late = ask('late')
  await vi.advanceTimersByTimeAsync(20 * MIN)
  late.approvals.get('a1')!('allow')
  expect(await late.answer).toBe('allow')
  const none = ask('none')
  await vi.advanceTimersByTimeAsync(30 * MIN)
  expect(await none.answer).toBe('timeout')
  expect(none.approvals.size).toBe(0)
  expect(vi.getTimerCount()).toBe(0)
})

it('counts the time the Mac slept: a yes after waking up is too late, a no stays a no', async () => {
  const yes = ask('slept')
  const no = ask('slept-no')
  vi.setSystemTime(Date.now() + 8 * 60 * MIN)
  yes.approvals.get('a1')!('allow')
  no.approvals.get('a1')!('deny')
  expect(await yes.answer).toBe('timeout')
  expect(await no.answer).toBe('deny')
})

it('tells how long a bot has been waiting for the person', async () => {
  expect([waitingForAnswer('w'), answerWaitMs('w')]).toEqual([false, 0])
  const first = ask('w')
  await vi.advanceTimersByTimeAsync(3 * MIN)
  expect([waitingForAnswer('w'), answerWaitMs('w')]).toEqual([true, 3 * MIN])
  first.approvals.get('a1')!('allow')
  await first.answer
  await vi.advanceTimersByTimeAsync(10 * MIN)
  expect([waitingForAnswer('w'), answerWaitMs('w')]).toEqual([false, 3 * MIN])
})
