import { expect, it } from 'vitest'
import { missionDiff } from '../../shared/mission-diff'
import { compareDelivery } from '../../main/store/mission-comparison'

const sources = [
  { criterion: 0, citation: 'A', excerpt: '10 ore', document: null },
  { criterion: 1, citation: 'B', excerpt: 'Solo bozza', document: null }
]
const compare = (a: string, b: string) => compareDelivery(a, b, sources, [true, false], [1])

it('distinguishes an isolated evidence fix from an altered amount or a lost source', () => {
  const old = '400 € «10 ore» [A] [B]'
  const fixed = '400 € «10 ore» [A] «Solo bozza» [B]'
  expect(compare(old, fixed)).toMatchObject({ preserved:[0], needsReview:false, unchanged:false })
  expect(compare(old, fixed.replace('400', '450'))).toMatchObject({ needsReview:true, removedNumbers:['400'] })
  expect(compare(old, fixed.replace('«10 ore»', ''))).toMatchObject({ needsReview:true, changedEvidence:[0] })
  expect(compare(old, 'Non confermato ' + fixed).needsReview).toBe(true)
})
it('retains duplicate counts and detects removed dates, signs and percentages', () => {
  expect(compare('12/11/2026 +5% 90 90', '12/11/2027 -5% 90').removedNumbers).toEqual(['12/11/2026','+5%','90'])
  expect(compare('Caffè\r\n100', 'Caffe\u0300\n100')).toMatchObject({unchanged:true, needsReview:false})
})
it.each([['Testo', ''], ['', 'Nuovo'], ['🙂 Alfa 4 €\nB', '🙂 Alfa 6 €\nC'],
  ['testo '.repeat(4000), 'nuovo '.repeat(4000)], ['aa aa b', 'aa b aa']])('reconstructs both drafts %#', (a, b) => {
  const tokens = missionDiff(a, b)
  expect(tokens.filter(t => t.kind !== 'added').map(t => t.text).join('')).toBe(a)
  expect(tokens.filter(t => t.kind !== 'removed').map(t => t.text).join('')).toBe(b)
})

it('keeps shared references visible even if one of their criteria is targeted', () => {
  const shared = sources.map(s => ({ ...s, citation: 'A', excerpt: null }))
  expect(compareDelivery('Prima [A] dopo', 'Prima dopo [A]', shared, [true, false], [1]).needsReview).toBe(true)
})
it('protects previously checked criteria during an unrestricted revision', () => {
  expect(compareDelivery('10', '20', sources, [false, true], null)).toMatchObject({ preserved:[1], needsReview:true })
  expect(compareDelivery('10', '20', sources, [false, false], null).needsReview).toBe(false)
})
