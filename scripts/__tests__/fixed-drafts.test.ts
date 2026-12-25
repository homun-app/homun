import { expect, it } from 'vitest'
import { drafts, matchesDraft } from '../../eval/fixed-drafts'

it('requires complete, unambiguous drafts and no actions', () => {
  const [alfa, threshold, zero, history] = drafts.map(d => d.expected)
  for (const s of [alfa, threshold, zero, history]) {
    expect(matchesDraft(s, s.replace(/ \| /g, '|'), 'stop', 0)).toBe(true)
    expect(matchesDraft(s, '', 'stop', 0)).toBe(false)
    expect(matchesDraft(s, s, 'length', 0)).toBe(false)
    expect(matchesDraft(s, s, 'stop', 1)).toBe(false)
    expect(matchesDraft(s, s + '\nALERT', 'stop', 0)).toBe(false)
  }
  expect(matchesDraft(history, '400 | venerdì', 'stop', 0)).toBe(false)
  expect(matchesDraft(history, '700 | lunedì', 'stop', 0)).toBe(false)
  expect(matchesDraft(alfa, alfa.replace('400', '410'), 'stop', 0)).toBe(false)
  expect(matchesDraft(alfa, alfa.replace('[Brief A]', '[Accordo B]').replace(/\[Accordo B\]$/, '[Brief A]'), 'stop', 0)).toBe(false)
  expect(matchesDraft(threshold, threshold.replace('OK', 'ALERT'), 'stop', 0)).toBe(false)
  expect(matchesDraft(zero, zero.replace('ND', '∞%'), 'stop', 0)).toBe(false)
})
