// What a person writes in «Spesa massima per lavoro», read without guessing.
import { validTeamCap } from '../../../shared/team-models'

/** Above this many dollars for one job the amount is saved only after a confirmation. */
export const CONFIRM_ABOVE = 5

/**
 * - back: nothing was written, or the same amount: the saved one stays. An empty field is never «zero» nor «no limit»;
 * - wrong: not an amount, negative, or finer than a cent;
 * - confirm: more than what was saved, and above CONFIRM_ABOVE;
 * - save: the rest. Zero is an amount: it asks before every paid call.
 */
export function readCap(text: string, saved: number): { kind: 'back' } | { kind: 'wrong' } | { kind: 'save' | 'confirm'; cap: number } {
  const written = text.trim()
  if (!written) return { kind: 'back' }
  if (!/^\d+([.,]\d{1,2})?$/.test(written)) return { kind: 'wrong' }
  const cap = Number(written.replace(',', '.'))
  if (!validTeamCap(cap)) return { kind: 'wrong' }
  if (cap === saved) return { kind: 'back' }
  return { kind: cap > CONFIRM_ABOVE && cap > saved ? 'confirm' : 'save', cap }
}
