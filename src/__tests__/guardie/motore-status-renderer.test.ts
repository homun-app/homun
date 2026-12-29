// Fase avviso-motore (AM3): GUARDIA — nel renderer lo stato del computer del
// bot si legge SOLO dal motore (api.boxEngineStatus, la RPC
// box:engine-status). boxDockerStatus e boxDockerRetry guardano Docker da
// solo: con due motori (BX1, 12/11) chi le chiama dice «serve Docker
// Desktop» anche quando il box gira col motore di Apple — il difetto del
// 10/12, nel pannello del bot. Le due RPC restano nel daemon (in questa fase
// non si tolgono), ma nessun file di src/renderer/ le chiama più.
import { describe, it, expect } from 'vitest'
import { leggiSorgenti } from './sorgenti'

const file = leggiSorgenti('src/renderer', ['.ts', '.tsx'], { escludi: ['locales/'] })

/** Il codice senza i commenti: il perché di una regola si può scrivere, anche nominando ciò che è vietato. */
const senzaCommenti = (testo: string): string =>
  testo
    .split('\n')
    .filter((r) => {
      const t = r.trim()
      return !t.startsWith('//') && !t.startsWith('*') && !/^\{\/\*.*\*\/\}$/.test(t)
    })
    .join('\n')

describe('nel renderer lo stato del computer del bot si legge solo dal motore (box:engine-status)', () => {
  it('nessun file in src/renderer/ chiama boxDockerStatus o boxDockerRetry', () => {
    const violazioni: string[] = []
    for (const { rel, testo } of file) {
      const codice = senzaCommenti(testo)
      for (const nome of ['boxDockerStatus', 'boxDockerRetry']) {
        if (new RegExp(`\\b${nome}\\b`).test(codice)) violazioni.push(`${rel}: ${nome}`)
      }
    }
    expect(violazioni, 'Docker da solo non è lo stato del computer del bot: si legge api.boxEngineStatus() (lib/computer-notice.ts)').toEqual([])
  })

  it('il pannello del bot legge api.boxEngineStatus() e l’avviso lo decide computerNotice (pura, in lib/)', () => {
    const pannello = file.find((f) => f.rel === 'src/renderer/src/components/ComputerPanel.tsx')?.testo ?? ''
    expect(pannello).toContain('api.boxEngineStatus()')
    expect(pannello).toContain('computerNotice(engine, boxSetup?.phase ?? null, running)')
  })
})
