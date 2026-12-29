// Opening the Computer tab lands on the screen and never turns on the browser of a bot that is off.
// The effects of the REAL component are run by hand: static rendering does not run them.
import './render-helper-install'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, dialogPassThroughMock } from './render-helper'
import { callsOf, fakeApiCalls, stubApiMethod } from './render-helper-install'

vi.mock('../components/ui/dialog', () => dialogPassThroughMock())
vi.mock('../components/ComputerPanel', () => ({ ComputerPanel: () => null }))
vi.mock('@novnc/novnc', () => ({ default: class FakeRfb { addEventListener() {} disconnect() { visibility.closed++ } } }))
const seen = vi.hoisted(() => ({ els: [] as Array<Record<string, unknown>>, effects: [] as Array<() => unknown> }))
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), useEffect: (run: () => unknown) => { seen.effects.push(run) } }))
vi.mock('react/jsx-dev-runtime', async (orig) => {
  const m = (await orig()) as Record<string, (...a: unknown[]) => unknown>
  return { ...m, jsxDEV: (type: unknown, props: Record<string, unknown>, ...rest: unknown[]) => { seen.els.push(props); return m.jsxDEV!(type, props, ...rest) } }
})
const { BotScreen } = await import('../components/BotScreen')
const { useStore } = await import('../store')

type Listener = (e: unknown) => void
let listeners: Listener[] = []
let running = false
let visibility: { state: string; listen: (() => void) | null; closed: number }
const settle = () => new Promise((r) => setTimeout(r, 0))
const say = async (browser: 'running' | 'stopped') => {
  running = browser === 'running'
  for (const l of listeners) l({ type: 'screen', agentId: 'bot-1', status: { browser, control: false, takeoverPending: null } })
  await settle()
}
const asked = () => callsOf('screenOpen').map((c) => c.args)

async function mount(controlFor?: string) {
  seen.els.length = 0; seen.effects.length = 0
  setStoreStateForRender(useStore, {
    agents: [{ id: 'bot-1', name: 'Trello', description: '', providerId: null, model: null, status: 'offline', unread: 0, createdAt: 1 }],
    activeId: 'bot-1', computerPanel: { open: true, tab: 'screen', mode: controlFor ? 'control' : 'view', controlFor }, pipAgentId: null,
    boxRuntime: { state: 'running', since: 1 }
  })
  renderHtml(createElement(BotScreen, { agentId: 'bot-1' }))
  const place = seen.els.find((p) => p['data-testid'] === 'bot-screen-view')!
  ;(place.ref as (el: unknown) => void)({ appendChild: () => undefined })
  for (const run of seen.effects) run()
  await settle()
}

beforeEach(() => {
  listeners = []; running = false
  fakeApiCalls.length = 0
  visibility = { state: 'visible', listen: null, closed: 0 }
  vi.stubGlobal('document', { get visibilityState() { return visibility.state }, addEventListener: (_e: string, l: () => void) => { visibility.listen = l }, removeEventListener: () => undefined, createElement: () => ({ isConnected: true, className: '', querySelector: () => null }) })
  stubApiMethod('onEvent', (l) => { listeners.push(l as Listener); return () => undefined })
  stubApiMethod('screenStatus', () => Promise.resolve({ browser: running ? 'running' : 'stopped', control: false, takeoverPending: null }))
  stubApiMethod('screenOpen', (_id, _mode, opts) => Promise.resolve(running || !(opts as { noLaunch?: boolean } | undefined)?.noLaunch ? { url: 'ws://x' } : null))
})
afterEach(() => { vi.unstubAllGlobals() })

describe('Looking at the screen of a bot that is off', () => {
  it('only looks: nothing is turned on, not even when the page hears that the browser stopped', async () => {
    await mount()
    await say('stopped')
    expect(asked()).toEqual([['bot-1', 'view', { noLaunch: true }]])
  })

  it('the screen comes by itself when the bot opens its browser, once', async () => {
    await mount()
    await say('running')
    await say('running')
    expect(asked()).toEqual([['bot-1', 'view', { noLaunch: true }], ['bot-1', 'view', { noLaunch: true }]])
  })

  it('«Apri» and a request to take control do turn it on', async () => {
    await mount()
    const button = seen.els.find((p) => typeof p.onClick === 'function' && !p['data-testid'] && !p.testId)!
    ;(button.onClick as () => void)()
    await settle()
    expect(asked().at(-1)).toEqual(['bot-1', 'view'])
    fakeApiCalls.length = 0
    await mount('bot-1')
    expect(asked()).toEqual([['bot-1', 'control']])
  })
})

describe('A hidden window', () => {
  const turn = async (state: 'hidden' | 'visible') => { visibility.state = state; visibility.listen!(); await settle() }

  it('lets go of the screen, and takes it back without turning the browser on', async () => {
    running = true
    await mount()
    await settle()
    await turn('hidden')
    expect(visibility.closed).toBe(1)
    await say('stopped')
    await say('running')
    expect(asked()).toHaveLength(1)
    await turn('visible')
    expect(asked()).toEqual([['bot-1', 'view', { noLaunch: true }], ['bot-1', 'view', { noLaunch: true }]])
  })

  it('does not take the screen away from who asked for control', async () => {
    await mount('bot-1')
    await settle()
    await turn('hidden')
    await turn('visible')
    expect(visibility.closed).toBe(0)
    expect(asked()).toEqual([['bot-1', 'control']])
  })
})

it('the Computer tab of a bot starts from the screen, then remembers the page you chose', () => {
  useStore.setState({ activeId: 'bot-new', openGroupId: null, computerTabByAgent: {} })
  useStore.getState().setComputerPanel(true)
  expect(useStore.getState().computerPanel.tab).toBe('screen')
  useStore.getState().setComputerPanel(true, 'files')
  useStore.getState().setComputerPanel(false)
  useStore.getState().setComputerPanel(true)
  expect(useStore.getState().computerPanel.tab).toBe('files')
})
