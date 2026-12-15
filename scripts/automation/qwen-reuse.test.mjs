import test from 'node:test'
import assert from 'node:assert/strict'
import { measureReuse } from './qwen-reuse.mjs'

/** Una riga di llm-trace.jsonl com'è scritta da llm-pi.ts (solo numeri, mai contenuto). */
function line(input, cacheRead, over = {}) {
  return {
    at: '2026-12-15T10:00:00.000Z',
    model: 'qwen3.5-4b',
    finishReason: 'tool_use',
    contentLength: 0,
    reasoningLength: 180,
    toolCalls: 1,
    usage: { input, output: 64, cacheRead, cacheWrite: 0 },
    turnId: 'turno-1',
    callIndex: 0,
    firstTokenMs: 91_000,
    totalMs: 93_500,
    toolsCount: 14,
    toolsBytes: 19_000,
    systemBytes: 9_500,
    messagesBytes: 310,
    thinkingSent: null,
    sessionHash: 'a1b2c3d4',
    ...over,
  }
}

/** Turno sintetico: prima chiamata fredda (tutto il prefisso da prefillare), le
 * due successive riusano il KV e pagano solo l'append (5133 → 143, 165). */
const TURN = [line(5133, 0), line(143, 5199), line(165, 5372)]

function deepFreeze(value) {
  for (const v of Object.values(value)) if (v && typeof v === 'object') deepFreeze(v)
  return Object.freeze(value)
}

test('turno sintetico: aggrega input e cacheRead delle tre chiamate', () => {
  const m = measureReuse(TURN)
  assert.deepStrictEqual(m, { fresh: 5441, cached: 10571, ratio: 10571 / 16012, calls: 3, skipped: 0 })
  assert.ok(m.ratio > 0 && m.ratio < 1)
})

test('solo i passi caldi (slice(1)): il riuso è quasi totale', () => {
  const m = measureReuse(TURN.slice(1))
  assert.deepStrictEqual(m, { fresh: 308, cached: 10571, ratio: 10571 / 10879, calls: 2, skipped: 0 })
})

test('una sola chiamata fredda: riuso misurato a zero, non null', () => {
  assert.deepStrictEqual(measureReuse([line(5133, 0)]), { fresh: 5133, cached: 0, ratio: 0, calls: 1, skipped: 0 })
})

test('usage.input è già al netto della cache: fresh = input, anche con cacheRead > input', () => {
  assert.deepStrictEqual(measureReuse([line(143, 5199)]), { fresh: 143, cached: 5199, ratio: 5199 / 5342, calls: 1, skipped: 0 })
})

test('output e cacheWrite non entrano nel conto', () => {
  const withExtras = line(143, 5199, { usage: { input: 143, output: 999_999, cacheRead: 5199, cacheWrite: 999_999 } })
  assert.deepStrictEqual(measureReuse([withExtras]), measureReuse([line(143, 5199)]))
})

test('nessuna riga: non misurabile', () => {
  assert.deepStrictEqual(measureReuse([]), { fresh: 0, cached: 0, ratio: null, calls: 0, skipped: 0 })
})

test('cacheRead assente o null non è zero: la riga non si misura', () => {
  for (const missing of [undefined, null]) {
    const m = measureReuse([line(5133, missing), line(143, missing)])
    assert.deepStrictEqual(m, { fresh: 0, cached: 0, ratio: null, calls: 0, skipped: 2 })
  }
})

test('righe misurabili e no: il ratio copre solo le misurabili, skipped lo dice', () => {
  const m = measureReuse([line(5133, 0), line(143, undefined), line(165, 5372)])
  assert.deepStrictEqual(m, { fresh: 5298, cached: 5372, ratio: 5372 / 10670, calls: 2, skipped: 1 })
})

test('usage assente o non numerica: scartata, mai indovinata', () => {
  const bad = [
    line(5133, 0, { usage: null }),
    line(5133, 0, { usage: { input: 143 } }),
    line('143', 5199),
    line(143, '5199'),
    line(-1, 5199),
    line(143, -5199),
    line(NaN, 5199),
    line(143, Infinity),
    line(143, 5199, { usage: { input: null, cacheRead: 5199 } }),
    null,
    42,
    'x',
  ]
  assert.deepStrictEqual(measureReuse(bad), { fresh: 0, cached: 0, ratio: null, calls: 0, skipped: bad.length })
})

test('nessuna deduzione dai tempi: cambiano firstTokenMs e totalMs e nulla cambia', () => {
  const slow = [line(5133, 0, { firstTokenMs: 91_000, totalMs: 93_500 }), line(143, 5199, { firstTokenMs: 2_500, totalMs: 4_000 })]
  const fast = [line(5133, 0, { firstTokenMs: 3, totalMs: 5 }), line(143, 5199, { firstTokenMs: null, totalMs: null })]
  const none = [line(5133, 0, { firstTokenMs: undefined, totalMs: undefined }), line(143, 5199, { firstTokenMs: undefined, totalMs: undefined })]
  assert.deepStrictEqual(measureReuse(fast), measureReuse(slow))
  assert.deepStrictEqual(measureReuse(none), measureReuse(slow))
})

test('una chiamata istantanea senza cacheRead dichiarato resta non misurabile', () => {
  assert.deepStrictEqual(measureReuse([line(143, undefined, { firstTokenMs: 1, totalMs: 2 })]), {
    fresh: 0, cached: 0, ratio: null, calls: 0, skipped: 1,
  })
})

test('nessun dato sensibile in uscita: solo numeri, mai id o testo della traccia', () => {
  const secret = { turnId: 'turno-segreto-7', sessionHash: 'hash-segreto', model: 'modello-segreto' }
  const m = measureReuse([line(5133, 0, secret), line(143, 5199, secret)])
  assert.deepStrictEqual(Object.keys(m).sort(), ['cached', 'calls', 'fresh', 'ratio', 'skipped'])
  for (const v of Object.values(m)) assert.ok(v === null || typeof v === 'number')
  assert.ok(!JSON.stringify(m).includes('segreto'))
})

test('non tocca le righe ricevute', () => {
  assert.deepStrictEqual(measureReuse(deepFreeze(JSON.parse(JSON.stringify(TURN)))), measureReuse(TURN))
})

test('righe lette dal file e parse: stesso risultato', () => {
  const parsed = TURN.map((l) => JSON.stringify(l)).join('\n').trim().split('\n').map((l) => JSON.parse(l))
  assert.deepStrictEqual(measureReuse(parsed), measureReuse(TURN))
})

test('input non array: errore chiaro, non un null silenzioso', () => {
  assert.throws(() => measureReuse(undefined), TypeError)
  assert.throws(() => measureReuse(null), TypeError)
  assert.throws(() => measureReuse(TURN[0]), TypeError)
})
