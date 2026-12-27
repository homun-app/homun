import { expect, it } from 'vitest'
import { otherTime, requestedMinutes, timeExcerpt } from '../time-results'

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

it('never shows an arrival without its departure', () => {
  const option = (n: number, from: string, to: string) => `  - generic:\n    - heading "Solution ${n}; departure ${from} arrival ${to}"\n    - region:\n      - generic: ${from}\n      - separator\n      - strong: 4h 29min\n      - separator\n      - generic: ${to}\n      - generic: 59,90€`
  const early = ['- list:', option(1, '05:09', '10:33'), option(2, '06:34', '11:03'), option(3, '07:44', '12:13')].join('\n')
  const only = timeExcerpt(early, 720)
  expect(only).toMatch(/^No option here starts around the requested time/)
  expect(only).toContain('departure 07:44 arrival 12:13')
  expect(only).not.toContain('05:09')
  // With a train that does leave around then, the arrivals are not shown at all
  const found = timeExcerpt(early + '\n' + option(4, '12:10', '16:53'), 720)
  expect(found).toMatch(/^\s*- heading "Solution 4; departure 12:10 arrival 16:53"/)
  expect(found).not.toContain('12:13')
})

it('keeps the departure when the duration is written like a time', () => {
  const page = '- list:\n' + [['10:30', '12:05', '1:35'], ['14:00', '15:40', '1:40']].map(r => '  - row:\n' + r.map(t => `    - cell "${t}"`).join('\n') + '\n    - cell "39 €"').join('\n')
  const found = timeExcerpt(page, 720)
  expect(found).toMatch(/^No option here starts around the requested time/)
  expect(found).toContain('cell "10:30"')
  expect(found).not.toContain('14:00')
})

it('tells the time a form is set to only when none is near the one asked', () => {
  expect(otherTime(['Da: Milano', 'Orario: Seleziona orario 1:00', 'Orario: Seleziona orario di ritorno'], 720)).toBe('1:00')
  expect(otherTime(['orario: 19:00'], 1230)).toBe('19:00')
  expect(otherTime(['Orario: 11:30'], 720)).toBeUndefined()
  expect(otherTime(['Andata: 12:00', 'Ritorno: 18:00'], 720)).toBeUndefined()
  expect(otherTime(['Da: Milano', '4 Gennaio 2027'], 720)).toBeUndefined()
})
