// F3 (fase fondamenta): GUARDIA — nessuna MISURA CRUDA nelle classi del
// renderer: altezze, posizioni e larghezze con px arbitrario nelle classi
// (h-[52px], min-h-[44px], top-[13px]…) fuori dalle eccezioni. Il DESIGN.md
// (F4) e i token di styles.css decidono le misure; una misura scritta a mano
// nelle classi sfugge a design-guard, che vieta le spaziature e le larghezze
// w-[..px] ma non le ALTEZZE e le posizioni: qui si chiude quel buco.
// La guida aveva quattro eccezioni: con la nuova grafica usa i pezzi e i token
// come le altre pagine, e l'elenco è vuoto.
import { describe, it, expect } from 'vitest'
import { leggiSorgenti } from './sorgenti'

const file = leggiSorgenti('src/renderer/src', ['.tsx'], { escludi: ['__tests__'] })

/** Le misure crude: un valore px dentro una classe di dimensione/posizione. */
const CRUDO = /\b(?:h|min-h|max-h|w|max-w|min-w|size|top|bottom|left|right|inset|basis)-\[\d+(?:\.\d+)?px\]/g

/** Le eccezioni, ognuna col motivo: file che oggi portano misure volute. */
const ECCEZIONI: ReadonlyArray<{ file: string; perché: string }> = [
]

describe('nessuna misura cruda (px arbitrario) nelle classi del renderer', () => {
  it('nessun h-[..px], min-h-[..px], top-[..px]… fuori dalle eccezioni', () => {
    const violazioni: string[] = []
    for (const { rel, testo } of file) {
      if (ECCEZIONI.some((e) => e.file === rel)) continue
      for (const m of testo.matchAll(CRUDO)) violazioni.push(`${rel}: ${m[0]}`)
    }
    expect(violazioni).toEqual([])
  })
})
