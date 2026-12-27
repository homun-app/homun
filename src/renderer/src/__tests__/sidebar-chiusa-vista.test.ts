// Test della vista BC1 + BC2 + BC4 + BC9 + BC10 (fase barra-ordine, tappe 3 e 6):
// - da 'hidden' nessun <aside> e nessun [data-testid^="rail-"] nel DOM;
// - SidebarToggleButton mai disabilitato (neanche sotto 1000 px);
// - fascia in alto con sidebar-toggle, top-new, top-search e pillola unica di riepilogo;
// - SidebarAttentionGroup (BC9/BC10): vuoto → niente; una sola attention-pill con
//   contatori, plurali veri, «99+»; riquadro DropdownMenu con Da approvare solo se > 0,
//   tutte le voci (esclusa la chat aperta) e «Apri la barra» in fondo.
import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { renderHtml, setStoreStateForRender, parseHtml, findAll, textOf } from './render-helper'
import { layoutFor } from '../layout'
import { agentKey, groupKey } from '../sidebar-utils'
import type { Agent, GroupInfo } from '../../../shared/types'

// DropdownMenu passante così il render statico ispeziona sia la pillola sia il riquadro aperto
vi.mock('../components/ui/dropdown-menu', () => {
  const pass = (tag: string) => ({ children, ...rest }: { children?: unknown } & Record<string, unknown>) =>
    createElement('div', { 'data-mock': tag, ...rest }, children as never)
  return {
    DropdownMenu: pass('dropdown'),
    DropdownMenuTrigger: ({ children }: { children?: unknown }) => children as never,
    DropdownMenuContent: pass('dropdown-content'),
    DropdownMenuItem: pass('dropdown-item'),
    DropdownMenuSeparator: pass('dropdown-sep'),
    DropdownMenuSub: pass('dropdown-sub'),
    DropdownMenuSubTrigger: pass('dropdown-sub-trigger'),
    DropdownMenuSubContent: pass('dropdown-sub-content'),
    DropdownMenuRadioGroup: pass('dropdown-radio-group'),
    DropdownMenuRadioItem: pass('dropdown-radio-item')
  }
})

const { Sidebar, SidebarToggleButton, SidebarAttentionGroup, formatAttentionCount, toggleSidebarFor, openSidebarFor } = await import('../components/Sidebar')
const { useStore } = await import('../store')

const APP_SRC = readFileSync(fileURLToPath(new URL('../App.tsx', import.meta.url)), 'utf8')
const SIDEBAR_SRC = readFileSync(fileURLToPath(new URL('../components/Sidebar.tsx', import.meta.url)), 'utf8')

const mkAgent = (id: string, name: string, over: Partial<Agent> = {}): Agent => ({
  id,
  name,
  emoji: '🤖',
  role: 'assistant',
  description: '',
  providerId: null,
  model: null,
  status: 'idle',
  unread: 0,
  createdAt: 1000,
  ...over
} as Agent)

const mkGroup = (id: number, name: string, memberIds: string[], over: Partial<GroupInfo> = {}): GroupInfo => ({
  id,
  name,
  coordinatorId: memberIds[0] ?? '',
  members: memberIds.map((agentId, i) => ({ agentId, role: i === 0 ? 'coordinator' : 'member', joinedAt: 1000 })),
  createdAt: 1000,
  ...over
} as GroupInfo)

const lay = (over: Partial<Parameters<typeof layoutFor>[0]> = {}) =>
  layoutFor({ windowWidth: 1280, sidebarCollapsedByUser: false, sidebarWidthPref: 264, panelOpen: false, panelTab: null, ...over })

describe('BC1 nella vista: chiusa = nessun <aside> e nessun rail-*', () => {
  it("con layout 'hidden' Sidebar non rende <aside> né alcun testid rail-*", () => {
    const a = mkAgent('m', 'Homun')
    setStoreStateForRender(useStore, {
      windowWidth: 1280,
      sidebarCollapsed: true,
      sidebarDrawerOpen: false,
      newBotDialogOpen: false,
      agents: [a],
      groups: [],
      mainAgentId: 'm'
    })
    const html = renderHtml(createElement(Sidebar, { layout: lay({ sidebarCollapsedByUser: true }) }))
    expect(html).not.toContain('<aside')
    expect(html).not.toContain('data-testid="rail-')
    expect(html).toBe('')
  })

  it("con layout 'full' nessun testid rail-*", () => {
    const a = mkAgent('m', 'Homun')
    setStoreStateForRender(useStore, {
      windowWidth: 1280,
      sidebarCollapsed: false,
      sidebarDrawerOpen: false,
      agents: [a],
      groups: [],
      mainAgentId: 'm'
    })
    const html = renderHtml(createElement(Sidebar, { layout: lay() }))
    expect(html).toContain('<aside')
    expect(html).not.toContain('data-testid="rail-')
  })
})

describe('BC2 nella vista: bottone sempre abilitato e fascia in alto', () => {
  it('SidebarToggleButton mai disabilitato: né a 1280 (hidden) né a 900 (drawer)', () => {
    setStoreStateForRender(useStore, { windowWidth: 900, sidebarCollapsed: false, sidebarDrawerOpen: false })
    const htmlDrawer = renderHtml(createElement(SidebarToggleButton, { layout: lay({ windowWidth: 900 }) }))
    expect(htmlDrawer).toContain('data-testid="sidebar-toggle"')
    expect(htmlDrawer).toContain('Apri la barra (⌘\\)')
    expect(htmlDrawer).not.toContain('disabled')
    expect(htmlDrawer).not.toContain('Allarga la finestra')

    setStoreStateForRender(useStore, { windowWidth: 1280, sidebarCollapsed: true, sidebarDrawerOpen: false })
    const htmlHidden = renderHtml(createElement(SidebarToggleButton, { layout: lay({ sidebarCollapsedByUser: true }) }))
    expect(htmlHidden).toContain('Apri la barra (⌘\\)')
    expect(htmlHidden).not.toContain('disabled')
  })

  it("toggleSidebarFor: in 'drawer' apre/chiude il cassetto senza toccare sidebarCollapsed", () => {
    setStoreStateForRender(useStore, { windowWidth: 900, sidebarCollapsed: false, sidebarDrawerOpen: false })
    const drawerLayout = lay({ windowWidth: 900 })
    toggleSidebarFor(drawerLayout)
    expect(useStore.getState().sidebarDrawerOpen).toBe(true)
    expect(useStore.getState().sidebarCollapsed).toBe(false)
    toggleSidebarFor(drawerLayout)
    expect(useStore.getState().sidebarDrawerOpen).toBe(false)
    expect(useStore.getState().sidebarCollapsed).toBe(false)
  })

  it("openSidebarFor(..., true) apre la finestra «Cerca» e lascia la barra com'è", () => {
    setStoreStateForRender(useStore, { windowWidth: 1280, sidebarCollapsed: true, sidebarSearchOpen: false, sidebarDrawerOpen: false })
    openSidebarFor(lay({ sidebarCollapsedByUser: true }), true)
    expect(useStore.getState().sidebarCollapsed).toBe(true)
    expect(useStore.getState().sidebarDrawerOpen).toBe(false)
    expect(useStore.getState().sidebarSearchOpen).toBe(true)

    setStoreStateForRender(useStore, { windowWidth: 900, sidebarCollapsed: false, sidebarSearchOpen: false, sidebarDrawerOpen: false })
    openSidebarFor(lay({ windowWidth: 900 }), true)
    expect(useStore.getState().sidebarDrawerOpen).toBe(false)
    expect(useStore.getState().sidebarSearchOpen).toBe(true)
  })

  it('App.tsx espone la fascia in alto con sidebar-toggle, top-new, top-search e SidebarAttentionGroup', () => {
    expect(APP_SRC).toContain('data-testid="top-new"')
    expect(APP_SRC).toContain('data-testid="top-search"')
    expect(APP_SRC).toContain('<SidebarToggleButton layout={layout} />')
    expect(APP_SRC).toContain('<SidebarAttentionGroup layout={layout} />')
  })
})

describe('BC9 + BC10 nella vista: SidebarAttentionGroup (pillola unica e riquadro)', () => {
  it('gruppo vuoto → non disegna niente (nessun attention-* nel DOM)', () => {
    const m = mkAgent('m', 'Homun', { status: 'idle', unread: 4 })
    const b = mkAgent('b1', 'Bollette', { status: 'idle', unread: 2 })
    setStoreStateForRender(useStore, {
      agents: [m, b],
      groups: [],
      mainAgentId: 'm',
      activeId: 'm',
      openGroupId: null,
      approvalsAll: [],
      turnEnds: {},
      lastDeltaAt: {}
    })
    const html = renderHtml(createElement(SidebarAttentionGroup, { layout: lay({ sidebarCollapsedByUser: true }) }))
    expect(html).toBe('')
    expect(html).not.toContain('attention-')
  })

  it('una sola pillola con contatori waiting/working, nessun attention-item/more/approvals nella fascia; riquadro con Da approvare, voci in ordine (esclusa chat aperta) e Apri la barra in fondo', () => {
    const m = mkAgent('m', 'Homun', { status: 'paused-for-approval' })
    const w = mkAgent('b1', 'Bollette', { status: 'paused-for-approval', createdAt: 200 })
    const l = mkAgent('b2', 'Ricerche', { status: 'thinking', createdAt: 300 })
    const tm = mkAgent('tm1', 'Guida', { status: 'thinking' })
    const team = mkGroup(4, 'Weekend', ['tm1'], { lastMessageAt: 400 })
    setStoreStateForRender(useStore, {
      agents: [m, w, l, tm],
      groups: [team],
      mainAgentId: 'm',
      activeId: 'm', // Homun è la chat aperta → escluso!
      openGroupId: null,
      approvalsOpen: false,
      pluginOpen: false,
      activityOpen: false,
      openLibraryId: null,
      approvalsAll: [{ id: 'a1' }, { id: 'a2' }] as never[],
      turnEnds: {},
      lastDeltaAt: {}
    })
    const html = renderHtml(createElement(SidebarAttentionGroup, { layout: lay({ sidebarCollapsedByUser: true }) }))
    const tree = parseHtml(html)

    // Una sola pillola; spariti i vecchi bottoni
    const pills = findAll(tree, (n) => n.attrs['data-testid'] === 'attention-pill')
    expect(pills).toHaveLength(1)
    expect(pills[0]!.attrs['aria-haspopup']).toBe('menu')
    expect(pills[0]!.attrs['aria-expanded']).toBe('false')
    expect(pills[0]!.attrs['aria-label']).toBe('1 ti aspetta, 2 lavorano')
    expect(pills[0]!.attrs.title).toBe('1 ti aspetta, 2 lavorano')
    expect(html).not.toContain('data-testid="attention-item"')
    expect(html).not.toContain('data-testid="attention-more"')
    expect(html).not.toContain('data-testid="attention-approvals"')

    const pillWaiting = findAll(tree, (n) => n.attrs['data-testid'] === 'attention-pill-waiting')
    const pillWorking = findAll(tree, (n) => n.attrs['data-testid'] === 'attention-pill-working')
    expect(pillWaiting).toHaveLength(1)
    expect(textOf(pillWaiting[0]!)).toBe('1')
    expect(pillWorking).toHaveLength(1)
    expect(textOf(pillWorking[0]!)).toBe('2')

    // Riquadro: prima riga Da approvare · 2 richieste, poi le 3 voci in ordine, poi Apri la barra in fondo
    const menu = findAll(tree, (n) => n.attrs['data-testid'] === 'attention-menu')
    expect(menu).toHaveLength(1)
    const approvalsRow = findAll(tree, (n) => n.attrs['data-testid'] === 'attention-menu-approvals')
    expect(approvalsRow).toHaveLength(1)
    expect(textOf(approvalsRow[0]!)).toContain('Da approvare · 2 richieste')

    const menuItems = findAll(tree, (n) => n.attrs['data-testid'] === 'attention-menu-item')
    expect(menuItems.map((n) => [n.attrs['data-voice'], n.attrs['data-state']])).toEqual([
      [agentKey('b1'), 'aspetta-te'],
      [groupKey(4), 'lavora'],
      [agentKey('b2'), 'lavora']
    ])
    expect(textOf(menuItems[0]!)).toContain('Bollette')
    expect(textOf(menuItems[0]!)).toContain('aspetta te')
    expect(textOf(menuItems[1]!)).toContain('Weekend')
    expect(textOf(menuItems[1]!)).toContain('lavora')
    expect(textOf(menuItems[2]!)).toContain('Ricerche')
    expect(textOf(menuItems[2]!)).toContain('lavora')
    expect(html).not.toContain(`data-voice="${agentKey('m')}"`)

    const openRow = findAll(tree, (n) => n.attrs['data-testid'] === 'attention-menu-open-sidebar')
    expect(openRow).toHaveLength(1)
    expect(textOf(openRow[0]!)).toContain('Apri la barra')
    expect(textOf(openRow[0]!)).toContain('⌘\\')
  })

  it('etichette al singolare e al plurale, sparisce la parte a zero, e riga Da approvare solo se approvals > 0', () => {
    const m = mkAgent('m', 'Homun')

    // Solo 1 che aspetta + 1 richiesta → «1 ti aspetta», «Da approvare · 1 richiesta», niente working
    setStoreStateForRender(useStore, {
      agents: [m, mkAgent('w1', 'Bollette', { status: 'paused-for-approval' })],
      groups: [], mainAgentId: 'm', activeId: 'm', openGroupId: null,
      approvalsAll: [{ id: 'a1' }] as never[], turnEnds: {}, lastDeltaAt: {}
    })
    const tree1 = parseHtml(renderHtml(createElement(SidebarAttentionGroup, { layout: lay({ sidebarCollapsedByUser: true }) })))
    expect(findAll(tree1, (n) => n.attrs['data-testid'] === 'attention-pill')[0]!.attrs['aria-label']).toBe('1 ti aspetta')
    expect(findAll(tree1, (n) => n.attrs['data-testid'] === 'attention-pill-working')).toHaveLength(0)
    expect(textOf(findAll(tree1, (n) => n.attrs['data-testid'] === 'attention-menu-approvals')[0]!)).toContain('Da approvare · 1 richiesta')

    // Solo 1 che lavora, 0 richieste → «1 lavora», niente waiting, nessuna riga Da approvare
    setStoreStateForRender(useStore, {
      agents: [m, mkAgent('l1', 'Ricerche', { status: 'thinking' })],
      groups: [], mainAgentId: 'm', activeId: 'm', openGroupId: null,
      approvalsAll: [], turnEnds: {}, lastDeltaAt: {}
    })
    const tree2 = parseHtml(renderHtml(createElement(SidebarAttentionGroup, { layout: lay({ sidebarCollapsedByUser: true }) })))
    expect(findAll(tree2, (n) => n.attrs['data-testid'] === 'attention-pill')[0]!.attrs['aria-label']).toBe('1 lavora')
    expect(findAll(tree2, (n) => n.attrs['data-testid'] === 'attention-pill-waiting')).toHaveLength(0)
    expect(findAll(tree2, (n) => n.attrs['data-testid'] === 'attention-menu-approvals')).toHaveLength(0)

    // 2 aspettano + 3 lavorano → plurale su entrambi
    setStoreStateForRender(useStore, {
      agents: [
        m,
        mkAgent('w1', 'W1', { status: 'paused-for-approval' }),
        mkAgent('w2', 'W2', { status: 'paused-for-approval' }),
        mkAgent('l1', 'L1', { status: 'thinking' }),
        mkAgent('l2', 'L2', { status: 'thinking' }),
        mkAgent('l3', 'L3', { status: 'thinking' })
      ],
      groups: [], mainAgentId: 'm', activeId: 'm', openGroupId: null,
      approvalsAll: [], turnEnds: {}, lastDeltaAt: {}
    })
    const tree3 = parseHtml(renderHtml(createElement(SidebarAttentionGroup, { layout: lay({ sidebarCollapsedByUser: true }) })))
    expect(findAll(tree3, (n) => n.attrs['data-testid'] === 'attention-pill')[0]!.attrs['aria-label']).toBe('2 ti aspettano, 3 lavorano')
  })

  it('numeri sopra 99 mostrano «99+» e 20 voci compaiono tutte nel riquadro senza troncamento', () => {
    expect(formatAttentionCount(99)).toBe('99')
    expect(formatAttentionCount(100)).toBe('99+')
    expect(formatAttentionCount(145)).toBe('99+')

    const m = mkAgent('m', 'Homun')
    const bots = Array.from({ length: 20 }, (_, i) => mkAgent(`b${i + 1}`, `Bot${i + 1}`, { status: 'thinking', createdAt: (i + 1) * 100 }))
    const manyApprovals = Array.from({ length: 105 }, (_, i) => ({ id: `a${i}` }))
    setStoreStateForRender(useStore, {
      agents: [m, ...bots],
      groups: [],
      mainAgentId: 'm',
      activeId: 'm',
      openGroupId: null,
      approvalsAll: manyApprovals as never[],
      turnEnds: {},
      lastDeltaAt: {}
    })
    const tree = parseHtml(renderHtml(createElement(SidebarAttentionGroup, { layout: lay({ sidebarCollapsedByUser: true }) })))
    expect(textOf(findAll(tree, (n) => n.attrs['data-testid'] === 'attention-pill-waiting')[0]!)).toBe('99+')
    expect(textOf(findAll(tree, (n) => n.attrs['data-testid'] === 'attention-pill-working')[0]!)).toBe('20')
    expect(findAll(tree, (n) => n.attrs['data-testid'] === 'attention-menu-item')).toHaveLength(20)
  })

  it('guardia sorgente: maxHeight min(420px, available-height) e chiusura automatica se waiting+working torna a 0', () => {
    expect(SIDEBAR_SRC).toContain("min(420px, var(--radix-dropdown-menu-content-available-height")
    expect(SIDEBAR_SRC).toContain('if (!hasAttention && menuOpen) setMenuOpen(false)')
  })

  it('BC15: il numero di chi lavora nella pillola usa il tono catalogo text-working, mai verde text-primary né style col colore', () => {
    const m = mkAgent('m', 'Homun')
    const w = mkAgent('b1', 'Bollette', { status: 'paused-for-approval' })
    const l = mkAgent('b2', 'Ricerche', { status: 'thinking' })
    setStoreStateForRender(useStore, {
      agents: [m, w, l],
      groups: [],
      mainAgentId: 'm',
      activeId: 'm',
      openGroupId: null,
      approvalsAll: [],
      turnEnds: {},
      lastDeltaAt: {}
    })
    const tree = parseHtml(renderHtml(createElement(SidebarAttentionGroup, { layout: lay({ sidebarCollapsedByUser: true }) })))
    const workingSpan = findAll(tree, (n) => n.attrs['data-testid'] === 'attention-pill-working')[0]!
    const countNode = workingSpan.children.find((c): c is Exclude<typeof c, string> => typeof c !== 'string' && textOf(c) === '1')!
    const workingClasses = (countNode.attrs.class ?? '').split(/\s+/)
    expect(workingClasses).toContain('text-working')
    expect(workingClasses).not.toContain('text-primary')
    expect(countNode.attrs.style ?? '').not.toMatch(/color\s*:/i)
    expect(countNode.attrs.style).toBeUndefined()

    const waitingSpan = findAll(tree, (n) => n.attrs['data-testid'] === 'attention-pill-waiting')[0]!
    const waitingCount = waitingSpan.children.find((c): c is Exclude<typeof c, string> => typeof c !== 'string' && textOf(c) === '1')!
    expect(waitingCount.attrs.class ?? '').toContain('text-waiting')
  })
})

describe('BC4: il cassetto (finestra sotto 1000 px)', () => {
  it('cassetto chiuso: nessun <aside> né aria-modal', () => {
    const m = mkAgent('m', 'Homun')
    setStoreStateForRender(useStore, {
      windowWidth: 900,
      sidebarCollapsed: false,
      sidebarDrawerOpen: false,
      sidebarWidth: 264,
      agents: [m],
      groups: [],
      mainAgentId: 'm'
    })
    const html = renderHtml(createElement(Sidebar, { layout: lay({ windowWidth: 900 }) }))
    expect(html).toBe('')
    expect(html).not.toContain('aria-modal')
  })

  it('cassetto aperto: role="dialog", aria-modal="true", velo, larghezza min(pref, windowWidth - 48), niente bordo trascinabile', () => {
    const m = mkAgent('m', 'Homun')
    setStoreStateForRender(useStore, {
      windowWidth: 900,
      sidebarCollapsed: false,
      sidebarDrawerOpen: true,
      sidebarWidth: 264,
      agents: [m],
      groups: [],
      mainAgentId: 'm'
    })
    const html = renderHtml(createElement(Sidebar, { layout: lay({ windowWidth: 900 }) }))
    expect(html).toContain('role="dialog"')
    expect(html).toContain('aria-modal="true"')
    expect(html).toContain('data-testid="sidebar-drawer"')
    expect(html).toContain('data-testid="sidebar-drawer-backdrop"')
    expect(html).toContain('width:264px')
    expect(html).not.toContain('cursor-col-resize')

    // larghezza limitata a windowWidth - 48 quando la preferita è più larga
    setStoreStateForRender(useStore, {
      windowWidth: 320,
      sidebarCollapsed: false,
      sidebarDrawerOpen: true,
      sidebarWidth: 420,
      agents: [m],
      groups: [],
      mainAgentId: 'm'
    })
    const narrowHtml = renderHtml(createElement(Sidebar, { layout: lay({ windowWidth: 320, sidebarWidthPref: 420 }) }))
    expect(narrowHtml).toContain(`width:${320 - 48}px`)
  })

  it('si chiude da solo quando scegli conversazione, squadra, Plugin, Da approvare, Attività, Libreria o Impostazioni', () => {
    const actions: Array<[string, () => void]> = [
      ['select', () => { void useStore.getState().select('b1').catch(() => undefined) }],
      ['openGroup', () => useStore.getState().openGroup(1)],
      ['openPlugin', () => useStore.getState().openPlugin()],
      ['setApprovalsOpen', () => useStore.getState().setApprovalsOpen(true)],
      ['setActivityOpen', () => useStore.getState().setActivityOpen(true)],
      ['openLibrary', () => useStore.getState().openLibrary('')],
      ['setSettingsOpen', () => useStore.getState().setSettingsOpen(true)]
    ]
    for (const [name, run] of actions) {
      setStoreStateForRender(useStore, { windowWidth: 900, sidebarDrawerOpen: true })
      run()
      expect(useStore.getState().sidebarDrawerOpen, name).toBe(false)
    }
  })

  it('se il pannello destro è in overlay e si apre il cassetto, il pannello si chiude (mai due fogli insieme)', () => {
    // 820 px + activity → panel === 'overlay'
    setStoreStateForRender(useStore, {
      windowWidth: 820,
      sidebarCollapsed: false,
      sidebarDrawerOpen: false,
      rightPanel: true,
      panelTab: 'activity',
      openGroupId: null
    })
    useStore.getState().setSidebarDrawerOpen(true)
    expect(useStore.getState().sidebarDrawerOpen).toBe(true)
    expect(useStore.getState().rightPanel).toBe(false)

    // e viceversa: se il cassetto è aperto e si apre il pannello in overlay, il cassetto si chiude
    useStore.getState().setRightPanel(true)
    expect(useStore.getState().rightPanel).toBe(true)
    expect(useStore.getState().sidebarDrawerOpen).toBe(false)
  })
})

