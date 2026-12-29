import { expect, it } from 'vitest'
import { describeCron } from '../cron-human'

it('the first five days of the month are never shown as every day', () => {
  expect(describeCron('0 8 1-5 * *', 'it')).toBe('il giorno 1, 2, 3, 4, 5 del mese alle 08:00')
})
