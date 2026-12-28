import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, parseHtml, findAll, textOf, dialogPassThroughMock } from './render-helper'
import { callsOf } from './render-helper-install'

const note = vi.hoisted(() => ({ value: '' }))
vi.mock('react', async (orig) => {
  const react = await orig<typeof import('react')>()
  return { ...react, useState: (v: unknown) => react.useState(v === 'idle' ? 'connected' : v === '' ? note.value : v) }
})
vi.mock('../components/ui/dialog', () => dialogPassThroughMock())
vi.mock('../components/ComputerPanel', () => ({ ComputerPanel: () => null }))
vi.mock('@novnc/novnc', () => ({ default: class FakeRfb {} }))

const capture = vi.hoisted(() => ({ els: [] as Array<{ type: unknown; props: Record<string, unknown> }> }))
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

const { BotScreen } = await import('../components/BotScreen')
const { useStore } = await import('../store')

const agent = () => ({
  id: 'bot-1', name: 'Trello', description: '', providerId: null, model: null, status: 'offline', unread: 0, createdAt: 1
})

function renderScreen(mode: 'view' | 'control', controlFor = 'bot-1'): ReturnType<typeof parseHtml> {
  capture.els.length = 0
  setStoreStateForRender(useStore, {
    agents: [agent()],
    activeId: 'bot-1',
    computerPanel: { open: false, tab: 'screen', mode, controlFor },
    pipAgentId: null
  })
  const html = renderHtml(createElement(BotScreen, { agentId: 'bot-1', inPanel: true }))
  return parseHtml(html)
}

const captured = (testId: string) => capture.els.find((e) => e.props['data-testid'] === testId)

describe('Controllo a tutta finestra', () => {
  it('control asked for another bot opens this one only to look at', () => {
    renderScreen('control', 'bot-2')
    expect(captured('bot-screen-done')).toBeUndefined()
  })

  it('nella testata restano Stacca e Ho finito, in fondo solo la nota', () => {
    const tree = renderScreen('control')
    const head = findAll(tree, (n) => n.tag === 'header')[0]!
    expect(textOf(head)).toContain('Stai usando tu il computer di Trello')
    expect(textOf(head)).toContain('Il bot è fermo. Ciò che scrivi sullo schermo non passa da lui.')
    const done = findAll(head, (n) => n.attrs['data-testid'] === 'bot-screen-done')[0]!
    expect(done.attrs.class).toContain('bg-primary')
    expect(textOf(head)).toMatch(/StaccaHo finito$/)
    expect(textOf(tree)).not.toContain('Prendi il controllo')
    expect(head.attrs.class).toContain('shrink-0')
    const footer = findAll(tree, (n) => n.tag === 'footer')[0]!
    expect(findAll(footer, (n) => n.attrs['aria-label'] === 'Nota per il bot')).toHaveLength(1)
    expect(textOf(footer)).not.toContain('Ho finito')
    const view = findAll(tree, (n) => n.attrs['data-testid'] === 'bot-screen-view')[0]!
    expect(view.parent!.attrs.class).toContain('max-w-275')
    expect(view.parent!.parent!.attrs.class).toContain('min-h-0')
    expect(view.attrs.style).toContain('pointer-events:auto')
  })

  it('in vista lascia prendere il controllo senza mostrare la nota o Ho finito', () => {
    const tree = renderScreen('view')
    expect(textOf(tree)).toContain('Prendi il controllo')
    expect(findAll(tree, (n) => n.tag === 'input' || n.attrs['data-testid'] === 'bot-screen-done')).toHaveLength(0)
  })

  it('Ho finito restituisce il controllo anche senza nota e non lo riprende alla prossima apertura', async () => {
    renderScreen('control')
    ;(captured('bot-screen-done')!.props.onClick as () => void)()
    expect(callsOf('screenRelease').map((c) => c.args)).toEqual([['bot-1', undefined]])
    await Promise.resolve()
    await Promise.resolve()
    expect(useStore.getState().computerPanel.mode).toBe('view')
  })

  it('Ho finito invia solo il testo della nota senza gli spazi esterni', () => {
    note.value = '  Ho fatto accesso.  '
    const tree = renderScreen('control')
    note.value = ''
    expect(findAll(tree, (n) => n.tag === 'input')[0]!.attrs.value).toBe('  Ho fatto accesso.  ')
    const releases = callsOf('screenRelease').length
    ;(captured('bot-screen-done')!.props.onClick as () => void)()
    expect(callsOf('screenRelease').slice(releases).map((c) => c.args)).toEqual([['bot-1', 'Ho fatto accesso.']])
  })

  it('Esc porta il fuoco dal desktop a Ho finito prima che noVNC riceva il tasto', () => {
    renderScreen('control')
    const focus = vi.fn()
    const ref = captured('bot-screen-done')!.props.ref as { current: unknown }
    ref.current = { focus }
    const keydown = captured('bot-screen-view')!.props.onKeyDownCapture as (event: unknown) => void
    const event = { preventDefault: vi.fn(), stopPropagation: vi.fn() }
    keydown({ ...event, key: 'Tab' })
    expect(focus).not.toHaveBeenCalled()
    keydown({ ...event, key: 'Escape' })
    expect(focus).toHaveBeenCalledOnce()
    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(event.stopPropagation).toHaveBeenCalledOnce()
  })

  it('staccare in controllo rilascia prima di aprire la finestra', async () => {
    renderScreen('control')
    const releases = callsOf('screenRelease').length
    const opens = callsOf('pipOpen').length
    ;(captured('bot-screen-detach')!.props.onClick as () => void)()
    expect(callsOf('screenRelease').slice(releases).map((c) => c.args)).toEqual([['bot-1']])
    expect(callsOf('pipOpen')).toHaveLength(opens)
    await Promise.resolve()
    await Promise.resolve()
    expect(callsOf('pipOpen').slice(opens).map((c) => c.args)).toEqual([['bot-1']])
  })
})
