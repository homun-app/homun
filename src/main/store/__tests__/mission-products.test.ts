import { expect, it } from 'vitest'
import { productErrors } from '../mission-quality'

const check = (formula: string) => productErrors(formula + ' «100 ore a 40 euro» [A]', [
  { criterion: 0, citation: 'A', excerpt: '100 ore a 40 euro', document: null }
])

it.each(['100 × 40 = 4 000', '100 × 40 = 4 000', '100 × 40 = 4’000',
  '2 + 100 × 40 = 4002', '100 × 40 = 3000 + 1000', '100 × 40 = 4000,00'])(
  'does not block a draft on an ambiguous partial expression (%s)', formula => {
    expect(check(formula)).toEqual([])
  })

it('still reports a wrong standalone product after a list marker', () => {
  expect(check('- 100 × 40 = 4002')).toMatchObject([{ criterion: 0, status: 'issue', reason: '100 × 40 = 4000' }])
})

const sources = ['100 ore a 40 euro', '100 pezzi a 40 euro'].map((excerpt, criterion) => ({
  criterion, excerpt, citation: criterion ? 'B' : 'A', document: null
}))
const a = '«100 ore a 40 euro» [A]'
const b = '«100 pezzi a 40 euro» [B]'
const good = '100 × 40 = 4000'
const bad = '100 × 40 = 4100'
const flagged = (draft: string, inputs = sources) => productErrors(draft, inputs).map(c => c.criterion)

it('distinguishes identical operands only on independently cited lines', () => {
  expect(flagged(a + ' ' + good + '\n' + b + ' ' + bad)).toEqual([1])
  expect(flagged(bad + ' ' + b + '\r\n' + good + ' ' + a)).toEqual([1])
  expect(flagged(a + ' ' + bad + '\n' + b + ' ' + good)).toEqual([0])
  expect(flagged(a + ' ' + bad + '\n' + b + ' ' + bad)).toEqual([0, 1])
})

it.each([
  a + '\n' + b + ' ' + bad,
  a + ' ' + good + ' ' + b + ' ' + bad,
  a + ' ' + good + '\n' + b + ' ' + bad + '\n' + good,
  a + ' ' + good + '\n' + b + ' ' + bad + '\n' + a,
  a + ' ' + good + '\n' + b + ' ' + good + '\n' + bad
])('retains global findings for ambiguous repeated operands (%s)', draft => {
  expect(flagged(draft)).toEqual([0, 1])
})

it('does not narrow findings with a reused citation label', () => {
  expect(flagged(a + ' ' + good + '\n' + b.replace('[B]', '[A]') + ' ' + bad,
    sources.map(s => ({ ...s, citation: 'A' })))).toEqual([0, 1])
})
