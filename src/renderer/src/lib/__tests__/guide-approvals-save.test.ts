// La scelta dei permessi della guida: tre impostazioni, e ognuna può non salvarsi.
import { describe, expect, it } from 'vitest'
import { saveApprovalsChoice } from '../guide-steps'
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
