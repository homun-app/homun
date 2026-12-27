// La scelta dei permessi, nella guida e in Impostazioni: tre impostazioni, e ognuna può non salvarsi.
import { describe, expect, it } from 'vitest'
import { saveApprovalsChoice } from '../guide-steps'
import { changeApprovalsMode, changeApprovalsRules, readApprovals } from '../approvals-settings'
import { DEFAULT_AUTO_REVIEW } from '../../../../shared/types'

/** Le impostazioni in memoria; la scrittura numero `rotta` (da 1) fallisce. */
const finte = (partenza: Record<string, unknown>, rotta = 0) => {
  const dati = { ...partenza }
  let n = 0
  return {
    dati,
    get: async (k: string, d: unknown) => dati[k] ?? d,
    set: async (k: string, v: unknown) => { if (++n === rotta) throw new Error('disco'); dati[k] = v },
    scritture: () => n
  }
}
/** Come decide il motore: approvals.mode, e senza autoReview.enabled. */
const agisceDaSolo = (d: Record<string, unknown>): boolean =>
  d['approvals.mode'] === undefined ? (d['autoReview'] as { enabled?: boolean } | undefined)?.enabled === true : d['approvals.mode'] !== 'ask'

/** Quel che la pagina mostra non deve mai essere più prudente di quel che il motore fa. */
describe('la pagina Approvazioni mostra il modo davvero attivo', () => {
  const MODI = ['ask', 'auto', 'never'] as const
  it('salvataggio riuscito: il modo scelto, nessun errore', async () => {
    for (const da of MODI) for (const a of MODI) {
      const s = finte({ 'approvals.mode': da })
      const v = await changeApprovalsMode(a, s)
      expect([v.mode, v.error, s.dati['approvals.mode']], `${da} → ${a}`).toEqual([a, null, a])
    }
  })

  it('salvataggio che fallisce, a qualunque scrittura: l’errore e il modo che vale, mai quello premuto e non attivo', async () => {
    for (const da of MODI) for (const a of MODI) {
      const intera = finte({ 'approvals.mode': da })
      await changeApprovalsMode(a, intera)
      for (let rotta = 1; rotta <= intera.scritture(); rotta++) {
        const s = finte({ 'approvals.mode': da }, rotta)
        const v = await changeApprovalsMode(a, s)
        expect([v.error, v.mode], `${da} → ${a}, scrittura ${rotta}`).toEqual(['save', s.dati['approvals.mode']])
        // dalla seconda scrittura in poi il bot chiede già
        if (rotta > 1) expect(v.mode).toBe('ask')
      }
    }
  })

  it('da «Approva per me» a «Chiedi» con la prima scrittura rotta: si vede ancora «Approva per me»', async () => {
    const v = await changeApprovalsMode('ask', finte({ 'approvals.mode': 'auto' }, 1))
    expect(v).toMatchObject({ mode: 'auto', error: 'save' })
  })

  it('se non si legge non si mostra un modo inventato', async () => {
    const s = { ...finte({}), get: async () => { throw new Error('disco') } }
    expect(await readApprovals(s)).toEqual({ mode: null, cfg: null, error: 'load' })
    expect(await changeApprovalsMode('ask', s)).toEqual({ mode: null, cfg: null, error: 'load' })
  })

  it('una regola che non si salva non compare come salvata', async () => {
    const cfg = { ...DEFAULT_AUTO_REVIEW, enabled: true, blockRules: ['mai pagare'] }
    expect((await changeApprovalsRules(cfg, finte({}))).cfg?.blockRules).toEqual(['mai pagare'])
    expect(await changeApprovalsRules(cfg, finte({}, 1))).toMatchObject({ error: 'save', cfg: { blockRules: [] } })
  })
})

describe('saveApprovalsChoice', () => {
  it('scrive tutte e tre le impostazioni e conserva le regole già scritte', async () => {
    for (const mode of ['ask', 'auto'] as const) {
      const s = finte({ autoReview: { ...DEFAULT_AUTO_REVIEW, blockRules: ['mai pagare'] } })
      await saveApprovalsChoice(mode, s, DEFAULT_AUTO_REVIEW)
      expect(s.dati).toEqual({ 'approvals.mode': mode, 'approvals.modeSet': true, autoReview: { ...DEFAULT_AUTO_REVIEW, blockRules: ['mai pagare'], enabled: mode === 'auto' } })
    }
  })

  it('«Fai quello che ti chiedo» che non si salva, a qualunque scrittura, non lascia il bot libero di agire', async () => {
    for (const partenza of [{}, { 'approvals.mode': 'ask' }]) {
      const intera = finte(partenza)
      await saveApprovalsChoice('auto', intera, DEFAULT_AUTO_REVIEW)
      expect(agisceDaSolo(intera.dati)).toBe(true)
      for (let rotta = 1; rotta <= intera.scritture(); rotta++) {
        const s = finte(partenza, rotta)
        await expect(saveApprovalsChoice('auto', s, DEFAULT_AUTO_REVIEW)).rejects.toThrow('disco')
        expect(agisceDaSolo(s.dati), `scrittura ${rotta}`).toBe(false)
      }
    }
  })

  it('da «Fai» a «Chiedimi prima»: la prima scrittura basta a far chiedere, anche se le altre falliscono', async () => {
    const prima = { 'approvals.mode': 'auto', autoReview: { ...DEFAULT_AUTO_REVIEW, enabled: true } }
    for (const rotta of [2, 3]) {
      const s = finte(prima, rotta)
      await expect(saveApprovalsChoice('ask', s, DEFAULT_AUTO_REVIEW)).rejects.toThrow('disco')
      expect(agisceDaSolo(s.dati), `scrittura ${rotta}`).toBe(false)
    }
  })
})
