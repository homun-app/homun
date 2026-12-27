// Fase spazi (S4): GUARDIA della scala da 4 px nei .tsx del renderer.
// Le classi di spazio (p*, m*, gap*, space-*) usano SOLO la scala da 4 px
// (0 1 2 3 4 5 6 8 10 12 16) o un token con nome (--spacing-*). Ogni valore
// fuori scala (0.5, 1.5, 2.5, 3.5, numeri fuori scala, [Npx]) fallisce con
// file e riga, salvo le eccezioni dichiarate in spacing-eccezioni.json
// (al massimo 15, ciascuna con un perché di una riga, tutte vive).
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { leggiSorgenti } from './sorgenti'

export interface EccezioneSpazio {
  file: string
  classe: string
  perché: string
  /** quante volte al più, in quel file: l'eccezione vale per quel punto, non per tutto il file */
  volte?: number
}

const SCALA = new Set(['0', '1', '2', '3', '4', '5', '6', '8', '10', '12', '16'])
const MAX_ECCEZIONI = 15

const ECCEZIONI_PATH = join(dirname(fileURLToPath(import.meta.url)), 'spacing-eccezioni.json')
const SPAZIO_NUM_O_ARBITRARIO =
  /(?<![\w-])-?(?:p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|gap|gap-x|gap-y|space-x|space-y)-(\d+(?:\.\d+)?|\[[^\]\s]+\]?)(?![\w.])/g

export const fuoriScalaNellaRiga = (riga: string): string[] => {
  const out: string[] = []
  for (const m of riga.matchAll(SPAZIO_NUM_O_ARBITRARIO)) {
    const valore = m[1]!
    if (valore.startsWith('[') || !SCALA.has(valore)) out.push(m[0])
  }
  return out
}

const caricaEccezioni = (): EccezioneSpazio[] =>
  JSON.parse(readFileSync(ECCEZIONI_PATH, 'utf8')) as EccezioneSpazio[]

describe('S4: guardia della scala da 4 px negli spazi del renderer', () => {
  const eccezioni = caricaEccezioni()
  const sorgenti = leggiSorgenti('src/renderer/src', ['.tsx'])

  it('spacing-eccezioni.json rispetta il formato e il tetto di 15 voci', () => {
    expect(Array.isArray(eccezioni)).toBe(true)
    expect(eccezioni.length).toBeLessThanOrEqual(MAX_ECCEZIONI)
    for (const e of eccezioni) {
      expect(typeof e.file).toBe('string')
      expect(e.file.length).toBeGreaterThan(0)
      expect(typeof e.classe).toBe('string')
      expect(e.classe.length).toBeGreaterThan(0)
      expect(typeof e.perché).toBe('string')
      expect(e.perché.trim().length).toBeGreaterThan(0)
      expect(e.perché).not.toContain('\n')
    }
  })

  it('nessuna classe di spazio fuori scala nei .tsx del renderer (oltre alle eccezioni)', () => {
    const ammesse = new Set(eccezioni.map((e) => `${e.file}::${e.classe}`))
    const violazioni: string[] = []
    for (const { rel, testo } of sorgenti) {
      const righe = testo.split('\n')
      for (let i = 0; i < righe.length; i++) {
        for (const classe of fuoriScalaNellaRiga(righe[i]!)) {
          if (!ammesse.has(`${rel}::${classe}`)) violazioni.push(`${rel}:${i + 1} ${classe}`)
        }
      }
    }
    expect(violazioni, `${violazioni.length} usi fuori scala`).toEqual([])
  })

  it('ogni eccezione in spacing-eccezioni.json è viva (copre almeno un uso reale)', () => {
    const perFile = new Map(sorgenti.map((s) => [s.rel, s.testo]))
    const morte: string[] = []
    for (const e of eccezioni) {
      const testo = perFile.get(e.file)
      if (!testo) { morte.push(`${e.file}::${e.classe} (file assente)`); continue }
      const presente = testo.split('\n').some((r) => fuoriScalaNellaRiga(r).includes(e.classe))
      if (!presente) morte.push(`${e.file}::${e.classe}`)
    }
    expect(morte).toEqual([])
  })

  it('un’eccezione con «volte» copre quel numero di usi e non uno di più', () => {
    const perFile = new Map(sorgenti.map((s) => [s.rel, s.testo]))
    const contati = eccezioni.filter((e) => e.volte !== undefined).map((e) => ({
      dove: `${e.file}::${e.classe}`, volte: e.volte,
      usi: (perFile.get(e.file) ?? '').split('\n').flatMap(fuoriScalaNellaRiga).filter((c) => c === e.classe).length
    }))
    expect(contati.length).toBeGreaterThan(0)
    for (const { dove, volte, usi } of contati) expect(usi, dove).toBe(volte)
  })

  it('riconosce gli usi fuori scala e lascia passare scala, token e misure', () => {
    expect(fuoriScalaNellaRiga('flex p-0 p-1 px-2 gap-3 m-4 p-5 py-6 mt-8 p-10 p-12 pt-16 mt-section px-row-inset h-7 w-9 size-3')).toEqual([])
    expect(fuoriScalaNellaRiga('gap-1.5 py-0.5 px-2.5 -mt-3.5 gap-7 pt-[60px]')).toEqual([
      'gap-1.5', 'py-0.5', 'px-2.5', '-mt-3.5', 'gap-7', 'pt-[60px]'
    ])
  })
})
