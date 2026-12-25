import { afterAll, beforeAll, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'
import { db, setDataDir } from '../../store/db'
import { worstCost, wrongProduct } from '../team-models'

const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-team-models-'))
beforeAll(() => setDataDir(dir))
afterAll(() => { db().close(); rmSync(dir, { recursive: true, force: true }) })

it('is free only when the model really runs on the user network', () => {
  const ollama = { id: 'o', name: 'O', kind: 'ollama' as const, baseUrl: 'http://127.0.0.1:1', apiKey: '', enabled: true }
  expect(worstCost(ollama, 'gemma:4b', 100)).toBe(0)
  expect(worstCost(ollama, 'gemma:cloud', 100)).toBeNull()
  expect(worstCost({ ...ollama, kind: 'openai-compatible', baseUrl: 'https://cloud.example/v1' }, 'x', 100)).toBeNull()
})


it.each([
  ['500 × 3,20 € = 1.600,00 €', false], ['500 x 3.20 = 1,600.00', false], ['500 × 3,20 € = 1.500,00 €', true],
  ['200 pezzi × 4 € = 800 €', false], ['200 * 4 = 900', true], ['3 × 1.250 = 3.750', false], ['3 × 0,333 = 1,00', false],
  ['10 + 2 × 3 = 16', false], ['2 × 3 × 4 = 24', false], ['nessun conto', false], ['12 x 30 cm', false]
])('%s', (text, wrong) => { expect(wrongProduct(text)).toBe(wrong) })
