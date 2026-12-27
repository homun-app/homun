// The Screen tab tells the real reason when the bots' network is down, and
// offers the repair only when the person has something to decide.
import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, parseHtml, findAll, textOf, dialogPassThroughMock } from './render-helper'
import { callsOf } from './render-helper-install'
import type { BoxNetworkIssue } from '../../../shared/types'

vi.mock('../components/ui/dialog', () => dialogPassThroughMock())
vi.mock('../components/ComputerPanel', () => ({ ComputerPanel: () => null }))
vi.mock('@novnc/novnc', () => ({ default: class FakeRfb {} }))
const capture = vi.hoisted(() => ({ els: [] as Array<Record<string, unknown>> }))
vi.mock('react/jsx-dev-runtime', async (orig) => {
  const m = (await orig()) as Record<string, (...a: unknown[]) => unknown>
  return { ...m, jsxDEV: (type: unknown, props: Record<string, unknown>, ...rest: unknown[]) => { capture.els.push(props); return m.jsxDEV!(type, props, ...rest) } }
})
const { BotScreen } = await import('../components/BotScreen')
const { useStore } = await import('../store')

function screen(network?: BoxNetworkIssue) {
  capture.els.length = 0
  setStoreStateForRender(useStore, {
    agents: [{ id: 'bot-1', name: 'Trello', description: '', providerId: null, model: null, status: 'offline', unread: 0, createdAt: 1 }],
    computerPanel: { open: false, tab: 'screen', mode: 'view' }, pipAgentId: null,
    boxRuntime: { state: 'running', since: 1, ...(network ? { network } : {}) }
  })
  const tree = parseHtml(renderHtml(createElement(BotScreen, { agentId: 'bot-1', inPanel: true })))
  return { text: textOf(tree), button: findAll(tree, n => n.attrs['data-testid'] === 'box-network-repair')[0] }
}
const press = () => (capture.els.find(p => p['data-testid'] === 'box-network-repair')!.onClick as () => void)()

describe('Screen tab with the bots\' network down', () => {
  it('waiting and repairing say so, with no button and no «nessuno schermo»', () => {
    for (const kind of ['waiting', 'repairing'] as const) {
      const s = screen({ kind })
      expect(s.text).toContain('La rete dei bot è caduta')
      expect(s.text).not.toContain('Il bot non ha uno schermo aperto')
      expect(s.button).toBeFalsy()
    }
    expect(screen().text).toContain('Il bot non ha uno schermo aperto')
  })

  it('«Ripristina» retries; with other containers it names them and passes that consent', () => {
    expect(textOf(screen({ kind: 'failed' }).button!)).toBe('Ripristina')
    press()
    const s = screen({ kind: 'consent', others: ['postgres', 'redis'] })
    expect(s.text).toContain('postgres, redis')
    expect(textOf(s.button!)).toBe('Ferma e ripristina')
    press()
    expect(callsOf('boxNetworkRepair').map(c => c.args)).toEqual([[undefined], [['postgres', 'redis']]])
  })
})
