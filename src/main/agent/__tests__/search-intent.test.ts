import { expect, it } from 'vitest'
import { direction, wrongField, reversedResults, pendingAction } from '../search-intent'

it('matches multi-word locations against labels and results', () => {
  const goal = direction('da Reggio Emilia a Milano intorno alle 8 del mattino')!
  expect(goal).toEqual({from:'reggio emilia',to:'milano'})
  expect(wrongField(goal,'Parti da (città o stazione)','Milano Centrale')).toBe(true)
  expect(wrongField(goal,'Arriva a','Reggio Emilia')).toBe(true)
  expect(wrongField(goal,'Parti da','Reggio Emilia')).toBe(false)
  expect(wrongField(goal,'Note','Milano')).toBe(false)
  expect(reversedResults(goal,'- caption [ref=e8]: da Milano Centrale a Reggio Emilia')).toBe(true)
  expect(reversedResults(goal,'- row "08:14 Reggio Emilia Milano"')).toBe(false)
  expect(reversedResults(goal,'- row "08:14 Milano Reggio Emilia"')).toBe(true)
  expect(direction('from New York to Boston at 9')).toEqual({from:'new york',to:'boston'})
})
it('distinguishes follow-through from a completed action or a question', () => {
  for (const s of ['Lo seleziono.', 'Apro la pagina.', "I'll check availability."]) expect(pendingAction(s)).toBe(true)
  for (const s of ['Selezione completata.', 'Procedo?', 'Ho controllato.', 'Non posso continuare.']) expect(pendingAction(s)).toBe(false)
})
