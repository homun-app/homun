// Test del layout a tre colonne (BC1, fase barra-ordine tappe 3-4):
// la barra chiusa occupa 0 px ('hidden'), sotto AUTO_HIDE_BELOW è un cassetto
// sovrapposto ('drawer', 0 px), la chat ha un minimo garantito (CHAT_MIN),
// il pannello cede prima della barra (stretto su Computer, poi barra 'hidden'
// temporanea con preferenza intatta, infine overlay sopra la chat).
import { describe, expect, it } from 'vitest'
import {
  layoutFor, sidebarMaxFor,
  CHAT_MIN, PANEL, PANEL_WIDE, PANEL_WIDE_MIN, AUTO_HIDE_BELOW, SIDEBAR_MIN, SIDEBAR_MAX,
  type LayoutResult, type PanelTabId
} from '../layout'

const lay = (windowWidth: number, panelTab: PanelTabId, sidebarWidthPref: number, panelOpen = true): LayoutResult =>
  layoutFor({ windowWidth, sidebarCollapsedByUser: false, sidebarWidthPref, panelOpen, panelTab })

/** La larghezza della chat: tutto lo spazio meno le colonne docked. */
const chatOf = (r: LayoutResult, windowWidth: number): number =>
  windowWidth - r.sidebarWidth - (r.panel === 'docked' ? r.panelWidth : 0)

const WIDTHS = [1440, 1280, 1200, 1100, 1000, 960, 915, 900, 820] as const
const TABS: PanelTabId[] = ['activity', 'library', 'computer']
const PREFS = [256, 420] as const

describe('BC1: invarianti su tutta la matrice delle misure', () => {
  for (const windowWidth of WIDTHS) {
    for (const panelTab of TABS) {
      for (const sidebarWidthPref of PREFS) {
        it(`${windowWidth} · ${panelTab} · barra ${sidebarWidthPref}`, () => {
          const r = lay(windowWidth, panelTab, sidebarWidthPref)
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
  }
})

describe('BC1: le tre forme della barra e il pannello destro', () => {
  it('820: drawer (0 px) + overlay (820 - 340 = 480 < 520)', () => {
    expect(lay(820, 'activity', 420)).toEqual({ sidebar: 'drawer', sidebarWidth: 0, panel: 'overlay', panelWidth: PANEL })
    expect(lay(820, 'activity', 256)).toEqual({ sidebar: 'drawer', sidebarWidth: 0, panel: 'overlay', panelWidth: PANEL })
    expect(lay(820, 'computer', 420)).toEqual({ sidebar: 'drawer', sidebarWidth: 0, panel: 'overlay', panelWidth: PANEL_WIDE })
    expect(lay(820, 'computer', 256)).toEqual({ sidebar: 'drawer', sidebarWidth: 0, panel: 'overlay', panelWidth: PANEL_WIDE })
  })
  it('900: drawer (0 px) + activity docked 340 (900 - 340 = 560 >= 520), computer overlay (900 - 420 = 480 < 520)', () => {
    expect(lay(900, 'activity', 256)).toEqual({ sidebar: 'drawer', sidebarWidth: 0, panel: 'docked', panelWidth: PANEL })
    expect(lay(900, 'activity', 420)).toEqual({ sidebar: 'drawer', sidebarWidth: 0, panel: 'docked', panelWidth: PANEL })
    expect(lay(900, 'computer', 256)).toEqual({ sidebar: 'drawer', sidebarWidth: 0, panel: 'overlay', panelWidth: PANEL_WIDE })
    expect(lay(900, 'computer', 420)).toEqual({ sidebar: 'drawer', sidebarWidth: 0, panel: 'overlay', panelWidth: PANEL_WIDE })
  })
  it('960: drawer (0 px) + activity docked 340, computer docked stretto 440 (chat 520)', () => {
    expect(lay(960, 'activity', 256)).toEqual({ sidebar: 'drawer', sidebarWidth: 0, panel: 'docked', panelWidth: PANEL })
    expect(lay(960, 'computer', 256)).toEqual({ sidebar: 'drawer', sidebarWidth: 0, panel: 'docked', panelWidth: 440 })
    expect(chatOf(lay(960, 'computer', 256), 960)).toBe(CHAT_MIN)
  })
  it('1000: barra hidden temporanea (0 px) + activity docked 340, computer docked stretto 480 (chat 520)', () => {
    expect(lay(1000, 'activity', 420)).toEqual({ sidebar: 'hidden', sidebarWidth: 0, panel: 'docked', panelWidth: PANEL })
    expect(lay(1000, 'activity', 256)).toEqual({ sidebar: 'hidden', sidebarWidth: 0, panel: 'docked', panelWidth: PANEL })
    expect(lay(1000, 'computer', 420)).toEqual({ sidebar: 'hidden', sidebarWidth: 0, panel: 'docked', panelWidth: 480 })
    expect(lay(1000, 'computer', 256)).toEqual({ sidebar: 'hidden', sidebarWidth: 0, panel: 'docked', panelWidth: 480 })
  })
  it('1100: barra hidden temporanea (0 px) + Computer docked 560 (chat 540 >= 520)', () => {
    expect(lay(1100, 'computer', 420)).toEqual({ sidebar: 'hidden', sidebarWidth: 0, panel: 'docked', panelWidth: PANEL_WIDE })
    expect(lay(1100, 'computer', 256)).toEqual({ sidebar: 'hidden', sidebarWidth: 0, panel: 'docked', panelWidth: PANEL_WIDE })
    expect(lay(1100, 'activity', 420)).toEqual({ sidebar: 'hidden', sidebarWidth: 0, panel: 'docked', panelWidth: PANEL })
    expect(lay(1100, 'activity', 256)).toEqual({ sidebar: 'hidden', sidebarWidth: 0, panel: 'docked', panelWidth: PANEL })
  })
  it('1200: barra 256 resta full; barra 420 → hidden temporanea + docked', () => {
    expect(lay(1200, 'activity', 256)).toEqual({ sidebar: 'full', sidebarWidth: 256, panel: 'docked', panelWidth: PANEL })
    expect(lay(1200, 'activity', 420)).toEqual({ sidebar: 'hidden', sidebarWidth: 0, panel: 'docked', panelWidth: PANEL })
    expect(lay(1200, 'computer', 256)).toEqual({ sidebar: 'full', sidebarWidth: 256, panel: 'docked', panelWidth: 424 })
    expect(lay(1200, 'computer', 420)).toEqual({ sidebar: 'hidden', sidebarWidth: 0, panel: 'docked', panelWidth: PANEL_WIDE })
  })
  it('1280: barra 256 piena (Computer 504, chat 520); barra 420 piena su activity, hidden temporanea su Computer', () => {
    expect(lay(1280, 'computer', 256)).toEqual({ sidebar: 'full', sidebarWidth: 256, panel: 'docked', panelWidth: 504 })
    expect(lay(1280, 'activity', 420)).toEqual({ sidebar: 'full', sidebarWidth: 420, panel: 'docked', panelWidth: PANEL })
    expect(lay(1280, 'computer', 420)).toEqual({ sidebar: 'hidden', sidebarWidth: 0, panel: 'docked', panelWidth: PANEL_WIDE })
  })
  it('1440: barra piena ovunque, pannello alla sua larghezza o stretto su Computer', () => {
    expect(lay(1440, 'activity', 420)).toEqual({ sidebar: 'full', sidebarWidth: 420, panel: 'docked', panelWidth: PANEL })
    expect(lay(1440, 'activity', 256)).toEqual({ sidebar: 'full', sidebarWidth: 256, panel: 'docked', panelWidth: PANEL })
    expect(lay(1440, 'computer', 256)).toEqual({ sidebar: 'full', sidebarWidth: 256, panel: 'docked', panelWidth: PANEL_WIDE })
    expect(lay(1440, 'computer', 420).panelWidth).toBe(500)
  })
  it('il pannello docked non scende mai sotto PANEL_WIDE_MIN', () => {
    for (const w of WIDTHS) {
      for (const pref of PREFS) {
        const r = lay(w, 'computer', pref)
        if (r.panel === 'docked') expect(r.panelWidth).toBeGreaterThanOrEqual(PANEL_WIDE_MIN)
      }
    }
  })
})

describe('BC1 regole di priorità: drawer, hidden utente, hidden temporanea, preferenza intatta', () => {
  it('regola 1: sotto AUTO_HIDE_BELOW (1000) è sempre drawer (0 px), anche se l\'utente ha chiuso la barra', () => {
    expect(AUTO_HIDE_BELOW).toBe(1000)
    expect(lay(999, 'activity', 256, false)).toEqual({ sidebar: 'drawer', sidebarWidth: 0, panel: 'hidden', panelWidth: 0 })
    const collapsedNarrow = layoutFor({ windowWidth: 900, sidebarCollapsedByUser: true, sidebarWidthPref: 256, panelOpen: false, panelTab: null })
    expect(collapsedNarrow).toEqual({ sidebar: 'drawer', sidebarWidth: 0, panel: 'hidden', panelWidth: 0 })
  })
  it('regola 2: a >= 1000 se l\'utente l\'ha chiusa è hidden (0 px)', () => {
    const r = layoutFor({ windowWidth: 1440, sidebarCollapsedByUser: true, sidebarWidthPref: 256, panelOpen: true, panelTab: 'activity' })
    expect(r).toEqual({ sidebar: 'hidden', sidebarWidth: 0, panel: 'docked', panelWidth: PANEL })
    const rClosed = layoutFor({ windowWidth: 1280, sidebarCollapsedByUser: true, sidebarWidthPref: 300, panelOpen: false, panelTab: null })
    expect(rClosed).toEqual({ sidebar: 'hidden', sidebarWidth: 0, panel: 'hidden', panelWidth: 0 })
  })
  it('regola 3: a >= 1000 con barra aperta e pannello chiuso è full', () => {
    expect(lay(1000, 'activity', 256, false)).toEqual({ sidebar: 'full', sidebarWidth: 256, panel: 'hidden', panelWidth: 0 })
    expect(lay(1280, 'activity', 256, false)).toEqual({ sidebar: 'full', sidebarWidth: 256, panel: 'hidden', panelWidth: 0 })
  })
  it('la barra hidden temporanea e il drawer NON toccano la preferenza (funzione pura)', () => {
    const input = { windowWidth: 1100, sidebarCollapsedByUser: false, sidebarWidthPref: 420, panelOpen: true, panelTab: 'computer' as PanelTabId }
    expect(layoutFor(input).sidebar).toBe('hidden')
    expect(input).toEqual({ windowWidth: 1100, sidebarCollapsedByUser: false, sidebarWidthPref: 420, panelOpen: true, panelTab: 'computer' })
    expect(lay(1440, 'activity', 420).sidebar).toBe('full')
    const narrowInput = { windowWidth: 900, sidebarCollapsedByUser: false, sidebarWidthPref: 300, panelOpen: false, panelTab: null }
    expect(layoutFor(narrowInput).sidebar).toBe('drawer')
    expect(narrowInput.sidebarCollapsedByUser).toBe(false)
  })
  it('la scheda della squadra non è wide: pannello 340 come Attività', () => {
    const r = lay(1280, 'members', 256)
    expect(r.panelWidth).toBe(PANEL)
    expect(r.panel).toBe('docked')
  })
  it('overlay mai più largo di finestra - barra - 24', () => {
    const r = lay(500, 'computer', 420)
    expect(r.panel).toBe('overlay')
    expect(r.panelWidth).toBe(500 - 24)
  })
})

describe('Q1 regola 3: il massimo del trascinamento della barra', () => {
  it('finestra larga: resta 420', () => {
    expect(sidebarMaxFor(1440, true, 'activity')).toBe(SIDEBAR_MAX)
    expect(sidebarMaxFor(1440, false, 'activity')).toBe(SIDEBAR_MAX)
  })
  it('il pannello Computer docked si prende il suo minimo: 1200 → 260', () => {
    expect(sidebarMaxFor(1200, true, 'computer')).toBe(1200 - CHAT_MIN - PANEL_WIDE_MIN)
  })
  it('pannello normale docked: 1280 → 420 (340 + 520 + 420 = 1280)', () => {
    expect(sidebarMaxFor(1280, true, 'activity')).toBe(SIDEBAR_MAX)
  })
  it('se il pannello galleggia comunque, vale solo barra + CHAT_MIN', () => {
    expect(sidebarMaxFor(1100, true, 'computer')).toBe(SIDEBAR_MAX)
  })
  it('al minimo della finestra (900) la barra non può rubare spazio alla chat', () => {
    expect(sidebarMaxFor(900, true, 'activity')).toBe(900 - CHAT_MIN)
    expect(sidebarMaxFor(900, false, 'activity')).toBe(900 - CHAT_MIN)
  })
  it('non scende mai sotto SIDEBAR_MIN', () => {
    expect(sidebarMaxFor(1000, true, 'computer')).toBeGreaterThanOrEqual(SIDEBAR_MIN)
  })
  it('trascinando fino al massimo, barra + docked + CHAT_MIN non superano la finestra', () => {
    for (const w of WIDTHS) {
      for (const tab of TABS) {
        const max = sidebarMaxFor(w, true, tab)
        const r = layoutFor({ windowWidth: w, sidebarCollapsedByUser: false, sidebarWidthPref: max, panelOpen: true, panelTab: tab })
        expect(r.sidebarWidth + (r.panel === 'docked' ? r.panelWidth : 0) + CHAT_MIN).toBeLessThanOrEqual(w)
      }
    }
  })
})
