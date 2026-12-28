// La schermata di avvio mostra l'icona di Homun (variante B), non più
// l'emoji segnaposto 🧚 che l'utente vedeva dopo ogni aggiornamento.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const APP = readFileSync(fileURLToPath(new URL('../App.tsx', import.meta.url)), 'utf8')
const BOT = readFileSync(fileURLToPath(new URL('../bot/Bot.tsx', import.meta.url)), 'utf8')
const ICON = readFileSync(fileURLToPath(new URL('../../../../build/icon.svg', import.meta.url)), 'utf8')

describe('BootSplash: il marchio di Homun', () => {
  it('niente emoji segnaposto nella schermata di avvio', () => {
    const splash = APP.slice(APP.indexOf('function BootSplash'))
    expect(splash.slice(0, splash.indexOf('\n}\n'))).not.toContain('🧚')
  })
  it('la faccia del bot principale, nel verde di build/icon.svg (mockup del 27 dicembre)', () => {
    expect(ICON).toContain('#157A6E')
    const shape = /'h-creature': '([^']+)'/.exec(BOT)?.[1]
    expect(shape).toBeTruthy()
    expect(APP).toContain(`<path d="${shape}" fill="#157A6E" />`)
  })
})
