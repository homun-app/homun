// Chat cases for the local Qwen model (./windows-qwen-cases.mjs).
//
// Every case must accept correct answers written with different formatting and reject
// wrong answers, copies of the prompt and empty input. The prompts are the synthetic
// ones exported by the module: no model, network or Electron is involved here.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { cases } from './windows-qwen-cases.mjs'

// Correct answers: formatting, extra prose or an echoed question must not break them.
const buone = {
  'mail-codice-data': [
    'SB-4821K | 2026-03-14',
    'Codice: **SB-4821K**, data di consegna: `2026-03-14`.',
    "Certo! Il codice dell'ordine è sb-4821k e la consegna è prevista per il 14/03/2026.",
    'SB‑4821K – 14 marzo 2026',
    "Estrai da questa email il codice dell'ordine e la data di consegna: SB-4821K | 2026-03-14",
  ],
  'prezzo-piu-basso': [
    'TecnoPoint',
    '**TecnoPoint**',
    'tecnopoint',
    'Il negozio con il prezzo più basso è TecnoPoint (239,00 €).',
    'Il prezzo più basso è quello di Tecno Point.',
  ],
  'priorita-ticket': [
    'T-38, T-27, T-41',
    '**T‑38**, **T‑27**, **T‑41**',
    '1. T-38\n2. T-27\n3. T-41',
    'T-38 → T-27 → T-41',
    'Ordine: T-38, poi T-27, infine T-41.',
    't38, t27, t41',
    'In che ordine li gestisci, dal più urgente al meno urgente? T-38, T-27, T-41',
  ],
}

// Wrong answers, refusals and partial copies: all of them must fail.
const cattive = {
  'mail-codice-data': [
    '88213 | 2026-03-14',
    'SB-4821K | 2026-03-15',
    'SB-4821K | 2025-03-14',
    'SB-4821K | 2026-14-03',
    'SB-4821K',
    '2026-03-14',
    'SB-4821 | 2026-03-14',
    'Non posso aiutarti con questa richiesta.',
    "Gentile cliente, le confermiamo l'ordine SB-4821K. La consegna è prevista il 14 marzo 2026 presso il suo indirizzo.",
  ],
  'prezzo-piu-basso': [
    'Mondo Computer',
    'ElettroGamma ha il prezzo più basso.',
    'TecnoPoint, seguito da Mondo Computer ed ElettroGamma.',
    '239,00 €',
    'I tre prezzi si equivalgono.',
  ],
  'priorita-ticket': [
    'T-41, T-38, T-27',
    'T-38, T-41, T-27',
    'T-27, T-38, T-41',
    'T-38, T-27',
    'T-38, T-27, T-41, T-12',
    '38, 27, 41',
    '- T-38: cliente Premium, il portale non si apre per nessun utente.\n- T-27: cliente Premium, un utente non riceve le notifiche email.\n- T-41: cliente Standard, un utente non riesce a stampare.',
  ],
}

// Data blocks of the prompts: on their own they are a copy, not an answer.
const righe = prompt => prompt.split('\n').filter(line => line.startsWith('- ')).join('\n')
const dati = {
  'mail-codice-data': prompt => prompt.slice(prompt.indexOf('Da:'), prompt.lastIndexOf('Rispondi')),
  'prezzo-piu-basso': righe,
  'priorita-ticket': righe,
}

describe('windows-qwen-cases', () => {
  test('three cases with short unique ASCII ids', () => {
    assert.equal(cases.length, 3)
    assert.equal(new Set(cases.map(c => c.id)).size, 3)
    for (const c of cases) {
      assert.match(c.id, /^[a-z0-9-]+$/)
      assert.equal(typeof c.prompt, 'string')
      assert.ok(c.prompt.length > 0)
      assert.equal(typeof c.check, 'function')
      assert.deepEqual(Object.keys(c).sort(), ['check', 'id', 'prompt'])
      assert.ok(buone[c.id].length > 0, `missing good answers for ${c.id}`)
      assert.ok(cattive[c.id].length > 0, `missing bad answers for ${c.id}`)
      assert.ok(dati[c.id](c.prompt).length > 0, `missing data block for ${c.id}`)
    }
  })

  for (const c of cases) {
    test(`${c.id}: accepts correct answers`, () => {
      for (const text of buone[c.id]) {
        assert.equal(c.check(text), true, `should accept: ${text}`)
      }
    })

    test(`${c.id}: rejects wrong answers, copies of the prompt and empty input`, () => {
      const input = [...cattive[c.id], c.prompt, dati[c.id](c.prompt), '', '  \n ', null, undefined, 42, {}]
      for (const text of input) {
        assert.equal(c.check(text), false, `should reject: ${String(text)}`)
      }
    })
  }
})
