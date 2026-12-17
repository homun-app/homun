import { expect, it } from 'vitest'
import { requestedMinutes, timeExcerpt } from '../time-results'

it('separates the time from the date and surfaces late rows on long pages', () => {
  const wanted = requestedMinutes('intorno alle 8 del mattino per il 10 gennaio')
  expect(wanted).toBe(480)
  expect(requestedMinutes('around 8:15 pm')).toBe(1215)
  expect(requestedMinutes('il 10 gennaio')).toBeUndefined()
  expect(requestedMinutes('alle 28:70')).toBeUndefined()
  const page = '05:09 - 10:21\n' + 'unrelated content\n'.repeat(2000) + '- row "08:25 - 13:15" [ref=e234]\n- cell: 71.00 EUR'
  const excerpt = timeExcerpt(page, wanted!)
  expect(excerpt).toContain('08:25')
  expect(excerpt).toContain('71.00 EUR')
  expect(excerpt).not.toContain('05:09')
})
