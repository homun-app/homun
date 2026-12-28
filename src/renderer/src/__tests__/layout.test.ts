// Test del layout a tre colonne (BC1, fase barra-ordine tappe 3-4):
// la barra chiusa occupa 0 px ('hidden'), sotto AUTO_HIDE_BELOW è un cassetto
// sovrapposto ('drawer', 0 px), la chat ha un minimo garantito (CHAT_MIN),
// il pannello cede prima della barra (stretto su Computer, poi barra 'hidden'
// temporanea con preferenza intatta, infine overlay sopra la chat).
import { describe, expect, it } from 'vitest'
import {
  layoutFor, sidebarMaxFor,
  panelFor, CHAT_MIN, PANEL_MIN, PANEL_MAX, AUTO_HIDE_BELOW, SIDEBAR_MIN, SIDEBAR_MAX,
  type LayoutResult
} from '../layout'

const lay = (windowWidth: number, sidebarWidthPref: number, panelOpen = true): LayoutResult =>
  layoutFor({ windowWidth, sidebarCollapsedByUser: false, sidebarWidthPref, panelOpen })

/** La larghezza della chat: tutto lo spazio meno le colonne docked. */
const chatOf = (r: LayoutResult, windowWidth: number): number =>
  windowWidth - r.sidebarWidth - (r.panel === 'docked' ? r.panelWidth : 0)

const WIDTHS = [1440, 1280, 1200, 1100, 1000, 960, 915, 900, 820] as const
const PREFS = [256, 420] as const

describe('BC1: invarianti su tutta la matrice delle misure', () => {
  for (const windowWidth of WIDTHS) {
      for (const sidebarWidthPref of PREFS) {
        it(`${windowWidth} · barra ${sidebarWidthPref}`, () => {
          const r = lay(windowWidth, sidebarWidthPref)
          // la chat resta sempre >= CHAT_MIN, oppure il pannello galleggia
          if (r.panel !== 'overlay') expect(chatOf(r, windowWidth)).toBeGreaterThanOrEqual(CHAT_MIN)
          else expect(chatOf(r, windowWidth)).toBe(windowWidth - r.sidebarWidth)
          // la somma delle colonne docked non supera mai la finestra
          expect(r.sidebarWidth + (r.panel === 'docked' ? r.panelWidth : 0)).toBeLessThanOrEqual(windowWidth)
          // sidebarWidth = 0 per 'hidden' e 'drawer', mai > 0 senza 'full'
          if (r.sidebar === 'full') expect(r.sidebarWidth).toBeGreaterThanOrEqual(SIDEBAR_MIN)
          else expect(r.sidebarWidth).toBe(0)
          // sotto AUTO_HIDE_BELOW la barra è sempre 'drawer'
          if (windowWidth < AUTO_HIDE_BELOW) expect(r.sidebar).toBe('drawer')
          else if (r.panel !== 'docked') expect(r.sidebar).toBe('full')
        })
      }
  }
})

describe('the column beside the chat', () => {
  const at = (windowWidth: number, sidebarWidthPref: number): string => {
    const r = lay(windowWidth, sidebarWidthPref)
    return `${r.sidebar} ${r.sidebarWidth}, ${r.panel} ${r.panelWidth}`
  }
  it('takes 36% of the window, never less than 380 nor more than 640', () => {
    expect([1000, 1440, 1600, 2400].map(panelFor)).toEqual([PANEL_MIN, 518, 576, PANEL_MAX])
  })
  it('gives way before the sidebar, then the sidebar hides, then it lies over the chat', () => {
    expect(at(1440, 256)).toBe('full 256, docked 518')
    expect(at(1440, 420)).toBe('full 420, docked 500')
    expect(at(1280, 256)).toBe('full 256, docked 461')
    expect(at(1280, 420)).toBe('hidden 0, docked 461')
    expect(at(1000, 256)).toBe('hidden 0, docked 380')
    expect(at(960, 256)).toBe('drawer 0, docked 380')
    expect(at(820, 256)).toBe('drawer 0, overlay 380')
  })
  it('enlarged, it takes the place of the chat but never of the sidebar', () => {
    const input = { windowWidth: 1440, sidebarCollapsedByUser: false, sidebarWidthPref: 256, panelOpen: true, panelWide: true }
    expect(layoutFor(input)).toEqual({ sidebar: 'full', sidebarWidth: 256, panel: 'docked', panelWidth: 1440 - 256 })
    expect(layoutFor({ ...input, windowWidth: 820 }).panel).toBe('overlay')
  })
})

describe('BC1 regole di priorità: drawer, hidden utente, hidden temporanea, preferenza intatta', () => {
  it('regola 1: sotto AUTO_HIDE_BELOW (1000) è sempre drawer (0 px), anche se l\'utente ha chiuso la barra', () => {
    expect(AUTO_HIDE_BELOW).toBe(1000)
    expect(lay(999, 256, false)).toEqual({ sidebar: 'drawer', sidebarWidth: 0, panel: 'hidden', panelWidth: 0 })
    const collapsedNarrow = layoutFor({ windowWidth: 900, sidebarCollapsedByUser: true, sidebarWidthPref: 256, panelOpen: false })
    expect(collapsedNarrow).toEqual({ sidebar: 'drawer', sidebarWidth: 0, panel: 'hidden', panelWidth: 0 })
  })
  it('regola 2: a >= 1000 se l\'utente l\'ha chiusa è hidden (0 px)', () => {
    const r = layoutFor({ windowWidth: 1440, sidebarCollapsedByUser: true, sidebarWidthPref: 256, panelOpen: true })
    expect(r).toEqual({ sidebar: 'hidden', sidebarWidth: 0, panel: 'docked', panelWidth: panelFor(1440) })
    const rClosed = layoutFor({ windowWidth: 1280, sidebarCollapsedByUser: true, sidebarWidthPref: 300, panelOpen: false })
    expect(rClosed).toEqual({ sidebar: 'hidden', sidebarWidth: 0, panel: 'hidden', panelWidth: 0 })
  })
  it('regola 3: a >= 1000 con barra aperta e pannello chiuso è full', () => {
    expect(lay(1000, 256, false)).toEqual({ sidebar: 'full', sidebarWidth: 256, panel: 'hidden', panelWidth: 0 })
    expect(lay(1280, 256, false)).toEqual({ sidebar: 'full', sidebarWidth: 256, panel: 'hidden', panelWidth: 0 })
  })
  it('la barra hidden temporanea e il drawer NON toccano la preferenza (funzione pura)', () => {
    const input = { windowWidth: 1100, sidebarCollapsedByUser: false, sidebarWidthPref: 420, panelOpen: true }
    expect(layoutFor(input).sidebar).toBe('hidden')
    expect(input).toEqual({ windowWidth: 1100, sidebarCollapsedByUser: false, sidebarWidthPref: 420, panelOpen: true })
    expect(lay(1440, 420).sidebar).toBe('full')
    const narrowInput = { windowWidth: 900, sidebarCollapsedByUser: false, sidebarWidthPref: 300, panelOpen: false }
    expect(layoutFor(narrowInput).sidebar).toBe('drawer')
    expect(narrowInput.sidebarCollapsedByUser).toBe(false)
  })
  it('overlay mai più largo di finestra - barra - 24', () => {
    const r = lay(400, 420)
    expect(r.panel).toBe('overlay')
    expect(r.panelWidth).toBe(400 - 24)
  })
})

describe('Q1 regola 3: il massimo del trascinamento della barra', () => {
  it('finestra larga: resta 420', () => {
    expect(sidebarMaxFor(1440, true)).toBe(SIDEBAR_MAX)
    expect(sidebarMaxFor(1440, false)).toBe(SIDEBAR_MAX)
  })
  it('beside the chat the column keeps its least width', () => {
    expect(sidebarMaxFor(1200, true)).toBe(1200 - CHAT_MIN - PANEL_MIN)
    expect(sidebarMaxFor(1320, true)).toBe(SIDEBAR_MAX)
  })
  it('se il pannello galleggia comunque, vale solo barra + CHAT_MIN', () => {
    expect(sidebarMaxFor(1100, true)).toBe(SIDEBAR_MAX)
  })
  it('al minimo della finestra (900) la barra non può rubare spazio alla chat', () => {
    expect(sidebarMaxFor(900, true)).toBe(900 - CHAT_MIN)
    expect(sidebarMaxFor(900, false)).toBe(900 - CHAT_MIN)
  })
  it('non scende mai sotto SIDEBAR_MIN', () => {
    expect(sidebarMaxFor(1000, true)).toBeGreaterThanOrEqual(SIDEBAR_MIN)
  })
  it('trascinando fino al massimo, barra + docked + CHAT_MIN non superano la finestra', () => {
    for (const w of WIDTHS) {
      const max = sidebarMaxFor(w, true)
      const r = layoutFor({ windowWidth: w, sidebarCollapsedByUser: false, sidebarWidthPref: max, panelOpen: true })
      expect(r.sidebarWidth + (r.panel === 'docked' ? r.panelWidth : 0) + CHAT_MIN).toBeLessThanOrEqual(w)
    }
  })
})
