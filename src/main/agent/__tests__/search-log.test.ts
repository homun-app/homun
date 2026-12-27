import { describe, expect, it } from 'vitest'
import { SearchLog } from '../search-log'
import { lookupDate } from '../lookup-date'

const HOME = 'https://www.trains.example/it?x=1'
const FORM = '- textbox "Da" [ref=e1]\n- button "CERCA" [ref=e9] [cursor=pointer]'

describe('what each site was asked', () => {
  it('keeps the last form sent to every site, so the answer can say who and when', () => {
    const log = new SearchLog()
    log.sent(HOME, ['Da: Milano', 'Passeggeri: 1 Giovane'])
    log.sent('https://rail.example/it.html', ['Da: Milano', '1 Adulto Passeggeri: 1 Adulto'])
    const note = log.takeNote()
    expect(note).toContain('- trains.example: Da: Milano | Passeggeri: 1 Giovane')
    expect(note).toContain('- rail.example: Da: Milano | 1 Adulto Passeggeri: 1 Adulto')
    // Said once for each search, not at every step
    expect(log.takeNote()).toBe('')
    log.sent(HOME, ['Passeggeri: 2 Adulti'])
    expect(log.takeNote()).toMatch(/2 Adulti\n- rail\.example/)
  })

  it('knows a search filled in and never started', () => {
    const log = new SearchLog()
    log.filled(HOME, FORM)
    expect(log.unfinished()).toEqual(['trains.example'])
    // The same page with another query is still the form
    log.moved(HOME, 'https://www.trains.example/it?x=2')
    expect(log.unfinished()).toEqual(['trains.example'])
    log.moved(HOME, 'https://tickets.trains.example/results')
    expect(log.unfinished()).toEqual([])
  })

  it('does not call unfinished a page without a search, nor a site already searched', () => {
    const log = new SearchLog()
    log.filled(HOME, '- textbox "Nome" [ref=e1]\n- button "Invia" [ref=e2]')
    expect(log.unfinished()).toEqual([])
    log.sent(HOME, ['Da: Milano', 'A: Napoli'])
    log.filled(HOME, FORM)
    expect(log.unfinished()).toEqual([])
  })
})

describe('the weekday of the requested date', () => {
  const day = lookupDate('trovami i treni per il 4 gennaio', Date.UTC(2026, 11, 27), 'Europe/Rome')!
  it('is stated with the date and corrected when an answer gets it wrong', () => {
    expect(day.weekday).toBe('Monday')
    expect(day.fixWeekday('Treni di **domenica 4 gennaio 2027**: ecco.')).toBe('Treni di **lunedì 4 gennaio 2027**: ecco.')
    expect(day.fixWeekday('Domenica, 4 gennaio')).toBe('Lunedì, 4 gennaio')
    expect(day.fixWeekday('Sunday January 4, 2027')).toBe('Monday January 4, 2027')
  })
  it('leaves right days, other dates and other years alone', () => {
    for (const text of ['lunedì 4 gennaio 2027', 'martedì 5 gennaio 2027', 'domenica 4 gennaio 2026', 'ogni domenica. 4 gennaio 2027', 'chiuso domenica'])
      expect(day.fixWeekday(text)).toBe(text)
  })
  it('does not touch the day the person wrote', () => {
    const own = lookupDate('trovami i treni per domenica 4 gennaio', Date.UTC(2026, 11, 27), 'Europe/Rome')!
    expect(own.fixWeekday('domenica 4 gennaio non esiste: è lunedì')).toBe('domenica 4 gennaio non esiste: è lunedì')
  })
})
