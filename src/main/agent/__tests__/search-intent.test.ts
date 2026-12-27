import { expect, it } from 'vitest'
import { direction, wrongField, reversedResults, pendingAction, searchLanded, isSearchBox } from '../search-intent'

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

it('does not read an errand or a period as a journey', () => {
  for (const text of [
    'Preparami un documento sul viaggio. Deve essere pronto da mandare a mia sorella.', 'Una lettera da inviare a Luca entro domani',
    'un contratto da far firmare a Verdi', 'il preventivo da mandargli a gennaio', 'Vendite da gennaio a marzo', 'aperto da lunedì a venerdì',
    'the report from Monday to Friday', 'sales from January to March', 'Forward it from Anna to my sister'
  ]) expect(direction(text), text).toBeUndefined()
  expect(direction('Treno da Castellammare a Napoli alle 8')).toEqual({from:'castellammare',to:'napoli'})
  expect(direction('Un biglietto da mandare a Luca, treno da Roma a Milano domani')).toEqual({from:'roma',to:'milano'})
})
it('distinguishes follow-through from a completed action or a question', () => {
  for (const s of ['Lo seleziono.', 'Apro la pagina.', "I'll check availability."]) expect(pendingAction(s)).toBe(true)
  for (const s of ['Selezione completata.', 'Procedo?', 'Ho controllato.', 'Non posso continuare.']) expect(pendingAction(s)).toBe(false)
})

it('recognizes a search from the page it landed on, never a form that sends data', () => {
  const from = 'https://shop.example/', box = { role: 'textbox', name: 'Cerca' }
  expect(searchLanded(box, 'Olympus OM-1', from, 'https://shop.example/cerca?q=Olympus+OM-1')).toBe(true)
  expect(searchLanded({ role: 'searchbox', name: '' }, 'Olympus OM-1', from, 'https://shop.example/r?testo=olympus%20om-1')).toBe(true)
  expect(searchLanded({ role: 'textbox', name: '' }, 'desk', from, 'https://shop.example/r?q=desk')).toBe(true)
  // The address must change and carry exactly what was typed.
  expect(searchLanded(box, 'desk', from, from)).toBe(false)
  expect(searchLanded(box, 'desk', 'https://shop.example/r?q=desk', 'https://shop.example/r?q=desk')).toBe(false)
  expect(searchLanded(box, 'desk', from, 'https://shop.example/thanks')).toBe(false)
  expect(searchLanded(box, 'desk', from, 'https://shop.example/r?q=chair')).toBe(false)
  expect(searchLanded(box, 'desk', from, 'https://other.example/r?q=desk')).toBe(false)
  expect(searchLanded(box, ' ', from, 'https://shop.example/r?q=')).toBe(false)
  // Other forms can use the address too: they stay locked.
  for (const name of ['Trova un consulente: lascia un messaggio', 'How did you find us?', 'Cerca lavoro con noi', 'Query for support'])
    expect(searchLanded({ role: 'textbox', name }, 'desk', from, 'https://shop.example/send?q=desk')).toBe(false)
  expect(searchLanded(box, 'desk', from, 'https://shop.example/send?message=desk')).toBe(false)
  expect(searchLanded({ role: 'searchbox', name: 'Cerca' }, 'a@b.example', from, 'https://shop.example/r?q=a@b.example')).toBe(false)
  for (const name of ['Search products', 'Cerca nel sito', 'Cerca prodotti...', 'Ricerca'])
    expect(searchLanded({ role: 'textbox', name }, 'desk', from, 'https://shop.example/r?s=desk')).toBe(true)
  expect(searchLanded({ role: 'textbox', name: 'Email' }, 'a@b.example', from, 'https://shop.example/join?email=a@b.example')).toBe(false)
  expect(searchLanded({ role: 'textbox', name: 'Email' }, 'a@b.example', from, 'https://shop.example/join?q=a@b.example')).toBe(false)
})

it('takes for a search box only a field that says so whole, and never an address typed in it', () => {
  for (const f of [{ role: 'textbox', name: 'Cerca' }, { role: 'combobox', name: 'Search products' }, { role: 'searchbox', name: '' }]) expect(isSearchBox(f, 'desk')).toBe(true)
  for (const f of [null, { role: 'textbox', name: '' }, { role: 'textbox', name: 'Messaggio' }, { role: 'textbox', name: 'Cerca lavoro con noi' }, { role: 'button', name: 'Cerca' }]) expect(isSearchBox(f, 'desk')).toBe(false)
  for (const text of ['', ' ', 'a@b.example']) expect(isSearchBox({ role: 'searchbox', name: 'Cerca' }, text)).toBe(false)
})
