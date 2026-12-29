// A yes goes to the request you were reading: what arrives never takes its place, and the second half of a
// double click never answers the one that comes next.
import { afterEach, expect, it, vi } from 'vitest'
import type { ApprovalsCenterRow } from '../../../shared/types'
import { byUrgency, openRequest } from '../lib/approvals-center'
import { isStrayClick, requestsMoved } from '../lib/request-clicks'

const row = (approvalId: string, why: ApprovalsCenterRow['why'], when: number): ApprovalsCenterRow => ({ approvalId, why, when }) as ApprovalsCenterRow
afterEach(() => { vi.restoreAllMocks() })

it('keeps the request you are reading open when a more urgent one arrives', () => {
  const reading = row('letta', null as never, 2), urgent = row('fissa', 'fisso', 1)
  const waiting = byUrgency([reading, urgent])
  expect(waiting[0]).toBe(urgent)
  expect(openRequest(waiting, null, null)).toBe(urgent)
  expect(openRequest(waiting, null, 'letta')).toBe(reading)
  // the one you pick wins; once the open one is answered, the most urgent takes its place
  expect(openRequest(waiting, 'fissa', 'letta')).toBe(urgent)
  expect(openRequest([urgent], 'letta', 'letta')).toBe(urgent)
})

it('drops the clicks of the pointer for a moment after the requests moved, never those of the keyboard', () => {
  let now = 10_000
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  requestsMoved()
  now += 300
  expect(isStrayClick(1)).toBe(true)
  expect(isStrayClick(2)).toBe(true)
  expect(isStrayClick(0)).toBe(false)
  now += 500
  expect(isStrayClick(1)).toBe(false)
})
