import { callsOf, stubApiMethod } from './render-helper-install'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { parseHtml, renderHtml, setStoreStateForRender, textOf } from './render-helper'
import type { MemoryNoteInfo } from '../../../shared/types'
import type { MemoryInitial } from '../components/MemoryPanel'

const capture = vi.hoisted(() => ({ els: [] as Array<Record<string, unknown>> }))
vi.mock('react/jsx-dev-runtime', async (orig) => {
  const m = (await orig()) as Record<string, (...a: unknown[]) => unknown>
  return { ...m, jsxDEV: (type: unknown, props: Record<string, unknown>, ...rest: unknown[]) => { capture.els.push(props); return m.jsxDEV!(type, props, ...rest) } }
})
const { MemoryPanel } = await import('../components/MemoryPanel')
const { useStore } = await import('../store')

const note = (o: Partial<MemoryNoteInfo> = {}): MemoryNoteInfo => ({
  id: 'n1', shortId: 'n1', owner: 'bot', agentId: 'b', entryId: 1, body: 'Rossi consegna in 3 giorni', tier: 'core', confidence: 'stated', status: 'active',
  source: 'homun:chat/b/1', validFrom: null, validTo: null, createdAt: '2020-01-02T10:00:00Z', updatedAt: '2020-01-02T10:00:00Z', version: 1, ...o
})
const show = (initial: MemoryInitial): string => {
  capture.els.length = 0
  setStoreStateForRender(useStore, { memoryProgress: null, memoryFocusId: null })
  return textOf(parseHtml(renderHtml(createElement(MemoryPanel, { agentId: 'b', onClose: () => undefined, initial }))))
}
/** The button with these words, pressed. */
const press = (id: string): void => {
  const has = (c: unknown): boolean => Array.isArray(c) ? c.some(has) : c === id || (!!c && typeof c === 'object' && 'props' in c && ((c as { props: { id?: string; message?: string; children?: unknown } }).props.message === id || has((c as { props: { children?: unknown } }).props.children)))
  ;(capture.els.find((p) => typeof p.onClick === 'function' && has(p.children))!.onClick as () => void)()
}

describe('the memory of a bot', () => {
  beforeEach(() => {
    stubApiMethod('memorySave', () => Promise.resolve(note()))
    stubApiMethod('memoryNote', () => Promise.resolve({ state: 'active', note: note(), history: [] }))
  })

  it('saves a changed note under its own id, and leaves how the bot uses it', () => {
    show({ notes: [note()], editing: { id: 'n1', tier: 'core', body: 'Rossi consegna in 5 giorni' } })
    ;(capture.els.find((p) => p['data-testid'] === 'memory-save')!.onClick as () => void)()
    expect(callsOf('memorySave').at(-1)?.args).toEqual(['b', { id: 'n1', tier: 'core', body: 'Rossi consegna in 5 giorni' }])
  })

  it('reads the whole note before changing a result of the search, which is only an extract', () => {
    const before = callsOf('memoryNote').length
    show({ query: 'rossi', hits: [{ id: 'n1', shortId: 'n1', owner: 'bot', body: 'Rossi consegna…', tier: 'core', score: 1, support: null, updatedAt: '2020-01-02T10:00:00Z' }] })
    press('Modifica')
    expect(callsOf('memoryNote').slice(before).map((c) => c.args)).toEqual([['b', 'n1']])
  })

  it('says who a note comes from and for whom it is, and what to do in each state', () => {
    expect(show({ notes: [note({ owner: 'user' })] })).toMatch(/Detto da te, vale per tutti i bot.*Modifica.*Elimina/)
    expect(show({ notes: [note({ status: 'quarantined', confidence: 'external' })], status: 'quarantined' })).toMatch(/finché non lo confermi.*Da un contenuto esterno.*Conferma.*Scarta/)
    expect(show({ notes: [note({ status: 'deleted' })], status: 'deleted' })).toMatch(/Ripristina.*Dimentica per sempre/)
  })

  it('opens in Settings on the bot in view, on one note when a chat asks for it', () => {
    useStore.setState({ activeId: 'b', settingsOpen: false, settingsTab: null })
    useStore.getState().openMemoryNote('q9')
    expect(useStore.getState()).toMatchObject({ settingsOpen: true, settingsTab: 'memoria:b', memoryFocusId: 'q9' })
    useStore.getState().setSettingsOpen(false)
    expect(useStore.getState()).toMatchObject({ settingsOpen: false, memoryFocusId: null })
  })
})
