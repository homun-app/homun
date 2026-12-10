// Lo split di docker-argv.ts per famiglia: ogni modulo di src/main/sandbox/docker-argv/
// deve avere i suoi nomi pubblici riesportati dal barrel. Senza questa guardia un
// modulo dimenticato toglierebbe dei nomi a chi importa da ./docker-argv.
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as dockerArgv from '../docker-argv'

const DIR = fileURLToPath(new URL('../docker-argv/', import.meta.url))
const BARREL = readFileSync(fileURLToPath(new URL('../docker-argv.ts', import.meta.url)), 'utf8')
const moduli = readdirSync(DIR).filter((f) => f.endsWith('.ts'))

describe('docker-argv: ogni modulo di famiglia è riesportato dal barrel', () => {
  it('ogni modulo compare in almeno una riga di ri-export', () => {
    expect(moduli.length).toBeGreaterThan(5)
    const dimenticati = moduli.filter((f) => !BARREL.includes(`'./docker-argv/${f.replace(/\.ts$/, '')}'`))
    expect(dimenticati, 'moduli fuori dal barrel').toEqual([])
  })

  it('il barrel è solo ri-export: nessun import, nessuna dichiarazione', () => {
    expect(BARREL).not.toMatch(/^import /m)
    expect(BARREL).not.toMatch(/^export (async )?(function|const|let|class|interface|enum) /m)
    expect(BARREL).not.toMatch(/^export type \w+ =/m)
  })

  it('i nomi del barrel sono tutti definiti (niente undefined a runtime)', () => {
    for (const [nome, valore] of Object.entries(dockerArgv)) expect(valore, nome).toBeDefined()
  })
})
