// U2 (fase prima-release) + BC2/BC4/BC5 (fase barra-ordine): il bottone della
// barra di sinistra è SEMPRE abilitato accanto ai semafori — PanelLeftClose da
// aperta (o cassetto aperto), PanelLeftOpen da chiusa (o cassetto chiuso),
// tooltip con ⌘\. Sotto AUTO_HIDE_BELOW apre il cassetto (senza toccare
// sidebarCollapsed) e non c'è più «Allarga la finestra per aprire la barra».
// Il bordo trascinabile c'è solo nella barra larga ('full'), mai da chiusa né
// nel cassetto.
import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender } from './render-helper'
import { parsePo } from './po-helper'

type El = { type: unknown; props: Record<string, unknown> }
const capture = vi.hoisted(() => ({ els: [] as El[] }))
vi.mock('react/jsx-dev-runtime', async (orig) => {
  const m = (await orig()) as Record<string, (...a: unknown[]) => unknown>
  return {
    ...m,
    jsxDEV: (type: unknown, props: Record<string, unknown>, ...rest: unknown[]) => {
      capture.els.push({ type, props })
      return m.jsxDEV!(type, props, ...rest)
    }
  }
})

const { Sidebar, SidebarToggleButton } = await import('../components/Sidebar')
const { useStore } = await import('../store')
const { layoutFor } = await import('../layout')

const SIDEBAR = fileURLToPath(new URL('../components/Sidebar.tsx', import.meta.url))

const agent = { id: 'bot-1', name: 'Trello', description: '', providerId: null, model: null, status: 'offline', unread: 0, createdAt: 1 }

const layoutOf = (over: Partial<Parameters<typeof layoutFor>[0]> = {}) =>
  layoutFor({ windowWidth: 1280, sidebarCollapsedByUser: false, sidebarWidthPref: 264, panelOpen: false, panelTab: null, ...over })

function toggleButton(label: string): El {
  const btn = capture.els.find(
    (e) => e.type === 'button' && e.props['data-testid'] === 'sidebar-toggle' && String(e.props['aria-label'] ?? '').startsWith(label)
  )
  if (!btn) throw new Error(`bottone sidebar-toggle «${label}…» non trovato`)
  return btn
}

describe('U2 + BC2: il bottone della barra, sempre visibile e sempre abilitato', () => {
  it('da APERTA (full): PanelLeftClose, «Chiudi la barra (⌘\\)», aria-expanded vero — il clic chiude', () => {
    capture.els.length = 0
    setStoreStateForRender(useStore, { windowWidth: 1280, sidebarCollapsed: false, sidebarDrawerOpen: false, sidebarWidth: 264, agents: [agent] })
    const html = renderHtml(createElement(SidebarToggleButton, { layout: layoutOf() }))
    expect(html).toContain('Chiudi la barra (⌘\\)')
    expect(html).toContain('aria-expanded="true"')
    ;(toggleButton('Chiudi la barra').props.onClick as () => void)()
    expect(useStore.getState().sidebarCollapsed).toBe(true)
  })

  it('da CHIUSA (hidden): PanelLeftOpen, «Apri la barra (⌘\\)» — il clic riapre', () => {
    capture.els.length = 0
    setStoreStateForRender(useStore, { windowWidth: 1280, sidebarCollapsed: true, sidebarDrawerOpen: false, sidebarWidth: 264, agents: [agent] })
    renderHtml(createElement(SidebarToggleButton, { layout: layoutOf({ sidebarCollapsedByUser: true }) }))
    const btn = toggleButton('Apri la barra')
    expect(btn.props['aria-expanded']).toBe(false)
    expect(btn.props.disabled).toBeUndefined()
    ;(btn.props.onClick as () => void)()
    expect(useStore.getState().sidebarCollapsed).toBe(false)
  })

  it('sotto AUTO_HIDE_BELOW (drawer): sempre abilitato, apre il cassetto senza toccare sidebarCollapsed', () => {
    capture.els.length = 0
    setStoreStateForRender(useStore, { windowWidth: 900, sidebarCollapsed: false, sidebarDrawerOpen: false, sidebarWidth: 264, agents: [agent] })
    const html = renderHtml(createElement(SidebarToggleButton, { layout: layoutOf({ windowWidth: 900 }) }))
    expect(html).toContain('Apri la barra (⌘\\)')
    expect(html).not.toContain('Allarga la finestra')
    const btn = toggleButton('Apri la barra')
    expect(btn.props.disabled).toBeUndefined()
    ;(btn.props.onClick as () => void)()
    expect(useStore.getState().sidebarDrawerOpen).toBe(true)
    expect(useStore.getState().sidebarCollapsed).toBe(false)
  })

  it('il bordo trascinabile c\'è in full, NON da chiusa (hidden) e NON nel cassetto (drawer)', () => {
    setStoreStateForRender(useStore, { windowWidth: 1280, sidebarCollapsed: false, sidebarDrawerOpen: false, sidebarWidth: 264, agents: [agent], groups: [] })
    expect(renderHtml(createElement(Sidebar, { layout: layoutOf() }))).toContain('cursor-col-resize')
    setStoreStateForRender(useStore, { windowWidth: 1280, sidebarCollapsed: true, sidebarDrawerOpen: false, sidebarWidth: 264, agents: [agent], groups: [] })
    expect(renderHtml(createElement(Sidebar, { layout: layoutOf({ sidebarCollapsedByUser: true }) }))).not.toContain('cursor-col-resize')
    setStoreStateForRender(useStore, { windowWidth: 900, sidebarCollapsed: false, sidebarDrawerOpen: true, sidebarWidth: 264, agents: [agent], groups: [] })
    expect(renderHtml(createElement(Sidebar, { layout: layoutOf({ windowWidth: 900 }) }))).not.toContain('cursor-col-resize')
  })
})

describe('U2 + BC5: «Allarga la barra» e «Allarga la finestra per aprire la barra» sono sparite', () => {
  it('nessuna delle due voci resta nel sorgente né nei cataloghi it/en', () => {
    const src = readFileSync(SIDEBAR, 'utf8')
    for (const old of ['Allarga la barra', 'Allarga la finestra per aprire la barra']) {
      expect(src).not.toContain(old)
      for (const locale of ['it', 'en'] as const) {
        expect(parsePo(locale).has(old), `${locale}: ${old}`).toBe(false)
      }
    }
  })
})
