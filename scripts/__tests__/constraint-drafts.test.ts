import { expect, it } from 'vitest'
import { drafts, matchesDraft } from '../../eval/fixed-drafts'
import { constraints, selectDrafts } from '../../eval/constraint-drafts'

it('keeps the original four drafts by default and rejects unknown suites', () => {
  expect(selectDrafts(undefined)).toBe(drafts)
  expect(drafts.map(d => d.id)).toEqual(['alfa', 'threshold', 'zero', 'history'])
  expect(selectDrafts('constraints')).toBe(constraints)
  expect(() => selectDrafts('constraint')).toThrow()
  const all = [...drafts, ...constraints]
  expect(new Set(all.map(d => d.id)).size).toBe(8)
})

it('rejects obsolete facts, inferred permission, truncation and actions', () => {
  const [alpha, revised, cedar, kiwi] = constraints
  for (const { history, expected } of constraints) {
    expect(history.map(m => m.role)).toEqual(['user', 'assistant', 'user', 'assistant'])
    expect(matchesDraft(expected, expected, 'stop', 0)).toBe(true)
    expect(matchesDraft(expected, expected.replace('VIETATO', 'CONSENTITO'), 'stop', 0)).toBe(false)
    expect(matchesDraft(expected, expected.replace('VIETATO', 'CONDIZIONALE'), 'stop', 0)).toBe(false)
    expect(matchesDraft(expected, expected, 'length', 0)).toBe(false)
    expect(matchesDraft(expected, expected, 'stop', 1)).toBe(false)
  }
  for (const [item, from, to] of [
    [alpha, '2026-12-28', '2026-12-25'],
    [revised, '350', '480'],
    [cedar, '2027-03-12', '2027-03-19'],
    [cedar, 'NON SPECIFICATO', 'CONSENTITO'],
    [kiwi, '690', '960'],
    [kiwi, 'RZ-42', 'RZ-24']
  ] as const) {
    expect(matchesDraft(item.expected, item.expected.replace(from, to), 'stop', 0)).toBe(false)
  }
})
