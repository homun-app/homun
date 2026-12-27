import { expect, it } from 'vitest'
import { readCap } from '../team-cap'

it('reads an amount with a comma or a point; zero is an amount', () => {
  for (const [text, cap] of [['0', 0], ['0,35', 0.35], ['0.35', 0.35], [' 1,5 ', 1.5], ['5', 5]] as const) expect(readCap(text, 0.2), text).toEqual({ kind: 'save', cap })
})
it('an empty field, or the same amount, leaves the saved one: never zero, never no limit', () => {
  for (const text of ['', '   ', '0,20', '0.2']) expect(readCap(text, 0.2), text).toEqual({ kind: 'back' })
})
it('refuses negatives, words and more than two decimals', () => {
  for (const text of ['-1', 'due', '0,123', '1.000', '1,5 $', '1e3', ',5', '5,', '1000000']) expect(readCap(text, 0.2), text).toEqual({ kind: 'wrong' })
})
it('asks before saving more than five dollars, not when the amount goes down', () => {
  expect(readCap('5,01', 0.2)).toEqual({ kind: 'confirm', cap: 5.01 })
  expect(readCap('8', 12)).toEqual({ kind: 'save', cap: 8 })
  expect(readCap('20', 12)).toEqual({ kind: 'confirm', cap: 20 })
})
