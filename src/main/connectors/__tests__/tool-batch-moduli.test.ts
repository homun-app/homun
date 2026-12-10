// Lo split di tool-batch.ts per famiglia: ogni modulo di src/main/connectors/tool-batch/
// deve essere raggiunto dal barrel o da un altro modulo, il barrel deve restare di soli
// ri-export e i suoi nomi devono essere definiti. Senza questa guardia un modulo
// dimenticato toglierebbe dei nomi a chi importa da ./tool-batch.
// (labels non compare nel barrel di proposito: i suoi due nomi pubblici li usa solo
// gates e il censimento degli export inutilizzati li segnala come ri-export morti.)
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as toolBatch from '../tool-batch'

const DIR = fileURLToPath(new URL('../tool-batch/', import.meta.url))
const BARREL = readFileSync(fileURLToPath(new URL('../tool-batch.ts', import.meta.url)), 'utf8')
const moduli = readdirSync(DIR).filter((f) => f.endsWith('.ts'))
const testi = new Map(moduli.map((f) => [f.replace(/\.ts$/, ''), readFileSync(DIR + f, 'utf8')]))

describe('tool-batch: i moduli di famiglia e il barrel', () => {
  it('nessun modulo orfano: ognuno è importato dal barrel o da un altro modulo', () => {
    expect(moduli.length).toBeGreaterThan(5)
    const orfani = [...testi.keys()].filter((m) =>
      !BARREL.includes(`'./tool-batch/${m}'`) &&
      ![...testi].some(([altro, testo]) => altro !== m && testo.includes(`'./${m}'`)))
    expect(orfani, 'moduli che nessuno importa').toEqual([])
  })

  it('il barrel è solo ri-export: nessun import, nessuna dichiarazione', () => {
    expect(BARREL).not.toMatch(/^import /m)
    expect(BARREL).not.toMatch(/^export (async )?(function|const|let|class|interface|enum) /m)
    expect(BARREL).not.toMatch(/^export type \w+ =/m)
  })

  it('i nomi del barrel sono tutti definiti (niente undefined a runtime)', () => {
    for (const [nome, valore] of Object.entries(toolBatch)) expect(valore, nome).toBeDefined()
  })
})
