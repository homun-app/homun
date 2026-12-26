// The delivery menu: «subito» by default, and what is saved is the choice just
// made (it used to save the previous one, read before the state changed).
import './render-helper-install'
import { expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, parseHtml, findAll, dialogPassThroughMock } from './render-helper'
import { callsOf } from './render-helper-install'
import { DEFAULT_DELIVERY_WINDOW } from '../../../shared/delivery-window'

vi.mock('../components/ui/dialog', () => dialogPassThroughMock())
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
const { Settings } = await import('../components/Settings')
const { useStore } = await import('../store')

it('starts from immediate delivery and saves the choice just made', () => {
  setStoreStateForRender(useStore, { settingsOpen: true, settingsTab: null, uiLanguage: 'system' })
  const tree = parseHtml(renderHtml(createElement(Settings)))
  const menu = findAll(tree, (n) => n.tag === 'select' && n.attrs['aria-label'] === 'Finestra di consegna')[0]!
  expect(menu.children.filter((c) => c.tag === 'option').map((o) => o.text.trim())).toEqual(['subito', 'mattina', 'orario lavorativo'])
  const select = capture.els.find((e) => e.type === 'select' && e.props['aria-label'] === 'Finestra di consegna')!
  expect(select.props.value).toBe('now')
  ;(select.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'working' } })
  expect(callsOf('settingsSet')).toContainEqual({ method: 'settingsSet', args: ['deliveryWindow', { ...DEFAULT_DELIVERY_WINDOW, mode: 'working' }] })
})
