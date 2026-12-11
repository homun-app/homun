// Test della vista BC1 + BC2 + BC3 (fase barra-ordine, tappa 3):
// - da 'hidden' nessun <aside> e nessun [data-testid^="rail-"] nel DOM;
// - SidebarToggleButton mai disabilitato (neanche sotto 1000 px);
// - fascia in alto con sidebar-toggle, top-new, top-search e gruppo di attenzione;
// - SidebarAttentionGroup: vuoto → niente; scudo Da approvare; fino a 3 voci + «+N»;
//   esclusa la chat aperta adesso.
import './render-helper-install'
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { renderHtml, setStoreStateForRender } from './render-helper'
import { layoutFor } from '../layout'
import { agentKey, groupKey } from '../sidebar-utils'
import { Sidebar, SidebarToggleButton, SidebarAttentionGroup, toggleSidebarFor, openSidebarFor } from '../components/Sidebar'
import { useStore } from '../store'
import type { Agent, GroupInfo } from '../../../shared/types'

const APP_SRC = readFileSync(fileURLToPath(new URL('../App.tsx', import.meta.url)), 'utf8')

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

  it("openSidebarFor(..., true) riapre la barra (o il cassetto) con la ricerca attiva", () => {
    setStoreStateForRender(useStore, { windowWidth: 1280, sidebarCollapsed: true, sidebarSearchOpen: false, sidebarDrawerOpen: false })
    openSidebarFor(lay({ sidebarCollapsedByUser: true }), true)
    expect(useStore.getState().sidebarCollapsed).toBe(false)
    expect(useStore.getState().sidebarSearchOpen).toBe(true)

    setStoreStateForRender(useStore, { windowWidth: 900, sidebarCollapsed: false, sidebarSearchOpen: false, sidebarDrawerOpen: false })
    openSidebarFor(lay({ windowWidth: 900 }), true)
    expect(useStore.getState().sidebarDrawerOpen).toBe(true)
    expect(useStore.getState().sidebarSearchOpen).toBe(true)
  })

  it('App.tsx espone la fascia in alto con sidebar-toggle, top-new, top-search e SidebarAttentionGroup', () => {
    expect(APP_SRC).toContain('data-testid="top-new"')
    expect(APP_SRC).toContain('data-testid="top-search"')
    expect(APP_SRC).toContain('<SidebarToggleButton layout={layout} />')
    expect(APP_SRC).toContain('<SidebarAttentionGroup layout={layout} />')
  })
})

describe('BC3 nella vista: SidebarAttentionGroup', () => {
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

  it('mostra scudo Da approvare, poi aspetta-te e lavora con attention-sign e tooltip, esclusa la chat aperta', () => {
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
    expect(html).toContain('data-testid="attention-approvals"')
    expect(html).toContain('>2<')
    expect(html).not.toContain(`data-voice="${agentKey('m')}"`)
    expect(html).toContain(`data-voice="${agentKey('b1')}"`)
    expect(html).toContain('Bollette — aspetta te')
    expect(html).toContain(`data-voice="${groupKey(4)}"`)
    expect(html).toContain('Weekend — lavora')
    expect(html).toContain(`data-voice="${agentKey('b2')}"`)
    expect(html).toContain('Ricerche — lavora')
    expect(html).toContain('data-testid="attention-sign"')
    expect(html).not.toContain('data-testid="attention-more"')
  })

  it('5 voci → 3 attention-item + attention-more «+2»', () => {
    const m = mkAgent('m', 'Homun')
    const bots = [1, 2, 3, 4, 5].map((i) => mkAgent(`b${i}`, `Bot${i}`, { status: 'thinking', createdAt: i * 100 }))
    setStoreStateForRender(useStore, {
      agents: [m, ...bots],
      groups: [],
      mainAgentId: 'm',
      activeId: 'm',
      openGroupId: null,
      approvalsAll: [],
      turnEnds: {},
      lastDeltaAt: {}
    })
    const html = renderHtml(createElement(SidebarAttentionGroup, { layout: lay({ sidebarCollapsedByUser: true }) }))
    const items = html.match(/data-testid="attention-item"/g) ?? []
    expect(items).toHaveLength(3)
    expect(html).toContain('data-testid="attention-more"')
    expect(html).toContain('+2')
  })
})
