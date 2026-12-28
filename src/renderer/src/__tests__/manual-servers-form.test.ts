// The card of «Server personalizzato»: when it adds and when it edits. The state is kept between two
// static renders, so that a click really changes what comes next.
import { stubApiMethod } from './render-helper-install'
import { beforeEach, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import type { McpServerInfo } from '../../../shared/types'
import { findAll, parseHtml, renderHtml, setStoreStateForRender, textOf } from './render-helper'

type Props = Record<string, unknown>
const kept = vi.hoisted(() => ({ els: [] as Array<Record<string, unknown>>, state: [] as unknown[], at: 0 }))
vi.mock('react', async (orig) => {
  const react = (await orig()) as typeof import('react')
  // the hooks of the page run before those of what it contains: its nine states are the first ones
  return { ...react, useState: (v: unknown) => {
    const real = react.useState(v)
    const i = kept.at++
    if (i >= 9) return real
    if (!(i in kept.state)) kept.state[i] = real[0]
    return [kept.state[i], (next: unknown) => { kept.state[i] = typeof next === 'function' ? (next as (p: unknown) => unknown)(kept.state[i]) : next }]
  } }
})
vi.mock('react/jsx-dev-runtime', async (orig) => {
  const m = (await orig()) as Record<string, (...a: unknown[]) => unknown>
  return { ...m, jsxDEV: (type: unknown, props: Props, ...rest: unknown[]) => { kept.els.push(props); return m.jsxDEV!(type, props, ...rest) } }
})
const { ManualServers } = await import('../components/plugin/manual-servers')
const { useStore } = await import('../store')

const server = (id: string): McpServerInfo => ({ id, name: id, transport: 'http', url: `http://localhost/${id}`, enabled: true }) as never
let servers: McpServerInfo[]
beforeEach(() => {
  servers = [server('meteo'), server('conti')]
  kept.state = [servers]
  stubApiMethod('mcpList', () => Promise.resolve(servers))
  stubApiMethod('mcpDelete', (id: unknown) => { servers = servers.filter((s) => s.id !== id); return Promise.resolve(servers) })
  setStoreStateForRender(useStore, { agents: [] })
})
const draw = (): string => {
  kept.els.length = 0
  kept.at = 0
  const form = findAll(parseHtml(renderHtml(createElement(ManualServers))), (n) => n.attrs['data-testid'] === 'mcp-server-form')[0]!
  return textOf(form)
}
const press = async (id: string, nth = 0): Promise<void> => {
  await (kept.els.filter((p) => p['data-testid'] === id && p.onClick)[nth]!.onClick as () => unknown)()
}
const nameField = (): Props => kept.els.find((p) => p.placeholder === 'Es. meteo')!

it('keeps saying that it adds while the name of a new server is written', () => {
  draw()
  ;(nameField().onChange as (e: unknown) => void)({ target: { value: 'posta' } })
  expect(draw()).toContain('Aggiungi un server')
  expect(nameField().value).toBe('posta')
})

it('empties the form when the server being edited is deleted, and leaves it alone for another one', async () => {
  draw(); await press('mcp-edit-button')
  expect(draw()).toContain('Modifica meteo')
  await press('mcp-delete-button', 1); draw()
  await press('mcp-delete-confirm')
  expect(draw()).toContain('Modifica meteo')
  await press('mcp-delete-button'); draw()
  await press('mcp-delete-confirm')
  expect(draw()).toContain('Aggiungi un server')
  expect(nameField().value).toBe('')
  expect(servers).toEqual([])
})
