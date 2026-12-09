// Lo split di install.ts per famiglia: ogni modulo di src/main/connectors/install/
// deve avere i suoi nomi pubblici riesportati dal barrel. Senza questa guardia
// un modulo dimenticato toglierebbe dei nomi a chi importa da ./install.
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as install from '../install'

const DIR = fileURLToPath(new URL('../install/', import.meta.url))
const BARREL = readFileSync(fileURLToPath(new URL('../install.ts', import.meta.url)), 'utf8')
const moduli = readdirSync(DIR).filter((f) => f.endsWith('.ts'))

describe('install: ogni modulo di famiglia è riesportato dal barrel', () => {
  it('ogni modulo compare in almeno una riga di ri-export', () => {
    expect(moduli.length).toBeGreaterThan(5)
    const dimenticati = moduli.filter((f) => !BARREL.includes(`'./install/${f.replace(/\.ts$/, '')}'`))
    expect(dimenticati, 'moduli fuori dal barrel').toEqual([])
  })

  it('il barrel è solo ri-export: nessun import, nessuna dichiarazione', () => {
    expect(BARREL).not.toMatch(/^import /m)
    expect(BARREL).not.toMatch(/^export (async )?(function|const|let|class|interface|enum) /m)
    expect(BARREL).not.toMatch(/^export type \w+ =/m)
  })

  it('i nomi del barrel sono tutti definiti (niente undefined a runtime)', () => {
    for (const [nome, valore] of Object.entries(install)) expect(valore, nome).toBeDefined()
  })
})
