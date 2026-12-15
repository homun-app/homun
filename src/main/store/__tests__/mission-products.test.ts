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
