// U3 (fase prima-release): la barra della PiP è SEMPRE visibile (niente
// comandi sotto l'hover, che su macOS un'area di trascinamento non riceve
// mai): in alto mascotte+nome a sinistra, «Riporta in Homun» e «Chiudi» a
// destra. Solo la barra trascina la finestra; i bottoni sono no-drag e lo
// schermo sotto è no-drag e senza input. «Riporta in Homun» è UN gesto.
import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender } from './render-helper'
import { callsOf } from './render-helper-install'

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

const { PipView } = await import('../components/PipView')
const { useStore } = await import('../store')

const SRC = readFileSync(fileURLToPath(new URL('../components/PipView.tsx', import.meta.url)), 'utf8')

const agent = { id: 'bot-7', name: 'Nori', description: '', providerId: null, model: null, status: 'offline', unread: 0, createdAt: 1 }

function renderPip(): string {
  capture.els.length = 0
  setStoreStateForRender(useStore, { agents: [agent], activeId: 'bot-7' })
  return renderHtml(createElement(PipView, { agentId: 'bot-7' }))
}

const buttonBy = (pred: (e: El) => boolean): El => {
  const btn = capture.els.find((e) => e.type === 'button' && pred(e))
  if (!btn) throw new Error('bottone non trovato')
  return btn
}

describe('U3: la barra della PiP è SEMPRE visibile, solo lei trascina', () => {
  it('nel rendering statico la barra c\'è SENZA hover: «Riporta in Homun», «Chiudi» e il nome del bot', () => {
    const html = renderPip()
    expect(html).toContain('Riporta in Homun')
    expect(html).toContain('Chiudi')
    expect(html).toContain('Nori')
    expect(html).toContain('h-11')
    expect(html).toContain('aria-label="Chiudi la finestra"')
    expect(html).toContain('Il bot non ha il browser aperto')
    // niente comandi nascosti sotto l'hover
    expect(SRC).not.toContain('group-hover')
    expect(SRC).not.toContain('opacity-0')
  })

  it('solo la barra è area di trascinamento: la radice NON è drag, i bottoni sono no-drag', () => {
    renderPip()
    // la radice non ha più il drag (il canvas sotto deve poter vivere no-drag)
    const root = capture.els.find((e) => e.props['data-testid'] === 'pip-view')!
    expect(String((root.props.style as Record<string, unknown>)?.WebkitAppRegion ?? '')).not.toBe('drag')
    // la barra sì
    const bar = capture.els.find(
      (e) => String(e.props['data-testid'] ?? '') === 'pip-bar' && (e.props.style as Record<string, unknown>)?.WebkitAppRegion === 'drag'
    )
    expect(bar, 'la barra è l\'unica area drag').toBeTruthy()
    // i bottoni no-drag
    const back = buttonBy((e) => e.props['data-testid'] === 'pip-bring-back')
    expect((back.props.style as Record<string, unknown>)?.WebkitAppRegion).toBe('no-drag')
  })

  it('«Riporta in Homun» chiama pipFocusMain del bot (UN gesto: il main chiude la PiP e porta Homun davanti)', () => {
    renderPip()
    const back = buttonBy((e) => e.props['data-testid'] === 'pip-bring-back')
    ;(back.props.onClick as () => void)()
    expect(callsOf('pipFocusMain').map((c) => c.args)).toEqual([['bot-7']])
  })

  it('«Chiudi» chiama pipClose', () => {
    renderPip()
    const close = buttonBy((e) => e.props['data-testid'] === 'pip-close')
    ;(close.props.onClick as () => void)()
    expect(callsOf('pipClose').map((c) => c.args)).toEqual([[]])
  })
})

describe('R10: prendere il controllo nello schermo staccato (PipView)', () => {
  it('con browser collegato offre «Prendi il controllo» (o «Ferma e prendi il controllo» se occupato), entrambi no-drag', () => {
    capture.els.length = 0
    setStoreStateForRender(useStore, { agents: [{ ...agent, status: 'idle' }], activeId: 'bot-7' })
    const htmlIdle = renderHtml(createElement(PipView, { agentId: 'bot-7', initial: { browserRunning: true, connected: true, mode: 'view' } }))
    expect(htmlIdle).toContain('aria-label="Prendi il controllo"')
    expect(htmlIdle).toContain('@max-[380px]:hidden')
    expect(htmlIdle).toContain('@max-[380px]:block')
    expect(htmlIdle).toContain('lucide-mouse-pointer-2')
    expect(htmlIdle).toContain('data-view-only="true"')
    const takeBtn = buttonBy((e) => e.props['data-testid'] === 'pip-take-control')
    expect((takeBtn.props.style as Record<string, unknown>)?.WebkitAppRegion).toBe('no-drag')

    capture.els.length = 0
    setStoreStateForRender(useStore, { agents: [{ ...agent, status: 'running' }], activeId: 'bot-7' })
    const htmlBusy = renderHtml(createElement(PipView, { agentId: 'bot-7', initial: { browserRunning: true, connected: true, mode: 'view' } }))
    expect(htmlBusy).toContain('Ferma e prendi il controllo')
  })

  it('in controllo mostra «Ho finito» con bordo e pulsante primari, viewOnly=false e schermo interattivo; «Chiudi» e «Riporta in Homun» rilasciano prima il controllo', async () => {
    capture.els.length = 0
    setStoreStateForRender(useStore, { agents: [{ ...agent, status: 'idle' }], activeId: 'bot-7' })
    const html = renderHtml(createElement(PipView, { agentId: 'bot-7', initial: { browserRunning: true, connected: true, mode: 'control' } }))
    expect(html).toContain('Ho finito')
    expect(html).not.toContain('Prendi il controllo')
    expect(html).toContain('data-view-only="false"')
    const doneBtn = buttonBy((e) => e.props['data-testid'] === 'pip-done')
    expect(doneBtn.props.className).toContain('bg-primary')
    expect(html).toContain('border-primary ring-1 ring-primary')
    expect((doneBtn.props.style as Record<string, unknown>)?.WebkitAppRegion).toBe('no-drag')

    // «Riporta in Homun» durante il controllo rilascia il controllo prima di riportare Homun davanti
    const relBefore = callsOf('screenRelease').length
    const focBefore = callsOf('pipFocusMain').length
    const backBtn = buttonBy((e) => e.props['data-testid'] === 'pip-bring-back')
    ;(backBtn.props.onClick as () => void)()
    await Promise.resolve()
    await Promise.resolve()
    expect(callsOf('screenRelease').slice(relBefore).map((c) => c.args)).toEqual([['bot-7']])
    expect(callsOf('pipFocusMain').slice(focBefore).map((c) => c.args)).toEqual([['bot-7']])

    // «Chiudi» durante il controllo rilascia il controllo prima di chiudere la PiP
    capture.els.length = 0
    renderHtml(createElement(PipView, { agentId: 'bot-7', initial: { browserRunning: true, connected: true, mode: 'control' } }))
    const relBefore2 = callsOf('screenRelease').length
    const closeBefore = callsOf('pipClose').length
    const closeBtn = buttonBy((e) => e.props['data-testid'] === 'pip-close')
    ;(closeBtn.props.onClick as () => void)()
    await Promise.resolve()
    await Promise.resolve()
    expect(callsOf('screenRelease').slice(relBefore2).map((c) => c.args)).toEqual([['bot-7']])
    expect(callsOf('pipClose').slice(closeBefore).map((c) => c.args)).toEqual([[]])
  })
})
