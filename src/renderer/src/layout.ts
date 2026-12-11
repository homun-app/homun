// Fase 16b — correzioni 2 (Q1) + fase barra-ordine (BC1): il layout a tre
// colonne come FUNZIONE PURA.
// (Lo spazio dei semafori di macOS — K4, fase rilascio — da fase design (DS3)
// sta in shared/window-frame.ts: SIDEBAR_HEAD_PAD, la stessa costante del main.)
// Lo schema delle app desktop (ChatGPT, Claude desktop, Linear): la colonna
// centrale non scende mai sotto CHAT_MIN; da chiusa la barra occupa 0 px
// ('hidden'), sotto AUTO_HIDE_BELOW diventa cassetto sovrapposto ('drawer',
// 0 px) senza sovrascrivere la preferenza dell'utente. Prima cede il pannello
// (stretto su Computer fino a PANEL_WIDE_MIN), poi la barra cede in 'hidden'
// temporanea, infine il pannello galleggia in overlay sopra la chat.
export const CHAT_MIN = 520
export const PANEL = 340
export const PANEL_WIDE = 560
export const PANEL_WIDE_MIN = 420
export const AUTO_HIDE_BELOW = 1000
/** Limiti del trascinamento della barra (come oggi: 220–420). */
export const SIDEBAR_MIN = 220
export const SIDEBAR_MAX = 420

/**
 * La scheda del pannello destro. Fase pagine (G3): il pannello ha due schede,
 * Attività e Libreria; Computer si apre dalla card di Attività (e resta larga
 * 560 px); «members» = squadra.
 */
export type PanelTabId = 'activity' | 'library' | 'computer' | 'members'

export interface LayoutInput {
  windowWidth: number
  /** l'utente ha chiuso la barra (⌘\ o trascinamento sotto i 200 px) */
  sidebarCollapsedByUser: boolean
  /** la larghezza scelta trascinando il bordo (220–420) */
  sidebarWidthPref: number
  panelOpen: boolean
  panelTab: PanelTabId | null
}

export interface LayoutResult {
  sidebar: 'full' | 'hidden' | 'drawer'
  sidebarWidth: number
  panel: 'docked' | 'overlay' | 'hidden'
  panelWidth: number
}

/**
 * Le regole, in ordine (BC1, fase barra-ordine):
 * 1) Finestra sotto AUTO_HIDE_BELOW: 'drawer' (0 px; il cassetto si apre sopra
 *    la chat finché l'utente non lo chiude; la preferenza NON si tocca).
 * 2) Altrimenti, se l'utente ha chiuso la barra: 'hidden' (0 px).
 * 3) Altrimenti: 'full' (larghezza tra SIDEBAR_MIN e SIDEBAR_MAX).
 * Con pannello aperto, per tenerlo docked senza scendere sotto CHAT_MIN:
 * prima con la barra com'è (alla sua larghezza o stretto su Computer fino a
 * PANEL_WIDE_MIN), poi con la barra in 'hidden' TEMPORANEA (0 px, preferenza
 * intatta), infine in overlay sopra la chat.
 */
export function layoutFor({ windowWidth, sidebarCollapsedByUser, sidebarWidthPref, panelOpen, panelTab }: LayoutInput): LayoutResult {
  const sidebarByPref: LayoutResult['sidebar'] =
    windowWidth < AUTO_HIDE_BELOW ? 'drawer' : sidebarCollapsedByUser ? 'hidden' : 'full'
  const baseSidebarWidth = sidebarByPref === 'full' ? Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, sidebarWidthPref)) : 0
  if (!panelOpen) return { sidebar: sidebarByPref, sidebarWidth: baseSidebarWidth, panel: 'hidden', panelWidth: 0 }
  const wanted = panelTab === 'computer' ? PANEL_WIDE : PANEL
  /** Il pannello docked con QUESTA larghezza di barra: la sua larghezza, o null. */
  const dockedWidth = (sidebarWidth: number): number | null => {
    if (windowWidth - sidebarWidth - wanted >= CHAT_MIN) return wanted
    if (panelTab === 'computer' && windowWidth - sidebarWidth - PANEL_WIDE_MIN >= CHAT_MIN) {
      return Math.max(PANEL_WIDE_MIN, Math.min(wanted, windowWidth - sidebarWidth - CHAT_MIN))
    }
    return null
  }
  const withBase = dockedWidth(baseSidebarWidth)
  if (withBase !== null) return { sidebar: sidebarByPref, sidebarWidth: baseSidebarWidth, panel: 'docked', panelWidth: withBase }
  // barra in 'hidden' TEMPORANEA (solo se la preferenza la voleva piena): il
  // pannello resta accanto alla chat invece di coprirla
  if (sidebarByPref === 'full') {
    const withHidden = dockedWidth(0)
    if (withHidden !== null) return { sidebar: 'hidden', sidebarWidth: 0, panel: 'docked', panelWidth: withHidden }
  }
  return { sidebar: sidebarByPref, sidebarWidth: baseSidebarWidth, panel: 'overlay', panelWidth: Math.max(0, Math.min(wanted, windowWidth - baseSidebarWidth - 24)) }
}

/**
 * Q1 regola 3: il massimo a cui l'utente può trascinare la barra, perché non
 * succeda MAI che barra + pannello docked + CHAT_MIN superino la finestra. Il
 * pannello docked conta per il minimo a cui può stringersi restando al fianco
 * della chat (PANEL_WIDE_MIN su Computer, PANEL altrove); se non può stare
 * docked nemmeno con la barra al minimo, galleggia e vale solo barra + CHAT_MIN.
 */
export function sidebarMaxFor(windowWidth: number, panelOpen: boolean, panelTab: PanelTabId | null): number {
  const dockedMin = !panelOpen ? 0 : panelTab === 'computer' ? PANEL_WIDE_MIN : PANEL
  const canDock = windowWidth - SIDEBAR_MIN - dockedMin >= CHAT_MIN
  const cap = windowWidth - CHAT_MIN - (canDock ? dockedMin : 0)
  return Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, cap))
}
