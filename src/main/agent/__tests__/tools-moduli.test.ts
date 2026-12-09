// Lo split di tools.ts per famiglia: ogni modulo di src/main/agent/tools/ deve
// finire nel barrel — le sue definizioni nello spread di toolDefs, i suoi
// gestori nello switch di executeTool. Senza questa guardia un modulo
// dimenticato toglierebbe dei tool al modello senza che nessuno se ne accorga.
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { toolDefs } from '../tools'

const DIR = fileURLToPath(new URL('../tools/', import.meta.url))
const BARREL = readFileSync(fileURLToPath(new URL('../tools.ts', import.meta.url)), 'utf8')
const moduli = readdirSync(DIR).filter((f) => f.endsWith('.ts'))
const testo = (f: string): string => readFileSync(DIR + f, 'utf8')

describe('tools: ogni modulo di famiglia finisce nel barrel', () => {
  it('le definizioni di ogni modulo sono nello spread di toolDefs', () => {
    const attesi = moduli
      .map((f) => ({ f, nome: f.replace(/\.ts$/, '') + 'Defs' }))
      .filter(({ f, nome }) => new RegExp(`^export const ${nome}: ToolDef\\[\\]`, 'm').test(testo(f)))
      .map(({ nome }) => nome)
    expect(attesi.length).toBeGreaterThan(10)
    const mancanti = attesi.filter((n) => !new RegExp(`\\.\\.\\.${n}\\b`).test(BARREL))
    expect(mancanti, 'definizioni non unite in toolDefs').toEqual([])
  })

  it('i gestori di ogni modulo sono chiamati dallo switch di executeTool', () => {
    const attesi = moduli.flatMap((f) => [...testo(f).matchAll(/^export async function (\w+)\(/gm)].map((m) => m[1]))
    expect(attesi.length).toBeGreaterThan(30)
    const mancanti = attesi.filter((n) => !new RegExp(`return ${n}\\(`).test(BARREL))
    expect(mancanti, 'gestori non chiamati da executeTool').toEqual([])
  })

  it('toolDefs non ha nomi doppi', () => {
    const nomi = toolDefs.map((t) => t.name)
    expect(nomi.length).toBe(new Set(nomi).size)
  })
})
