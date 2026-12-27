import { stubApiMethod } from './render-helper-install'
import { beforeEach, expect, it, vi } from 'vitest'
import type { TranscriptEntry } from '../../../shared/types'

const { useStore } = await import('../store')
const get = useStore.getState
const card: TranscriptEntry = { id: 8, agentId: 'a', kind: 'send-message', role: 'assistant',
  content: 'Where?', createdAt: 1, meta: { message: { type: 'widget', prompt: 'Where?', options: [] } } }
const other = { ...card, id: 9, agentId: 'b' }
const settled = { ...card, meta: { ...card.meta, respondedValue: 'Paris' } }
beforeEach(() => {
  useStore.setState({ activeId: 'a', entries: [card], widgetDrafts: {} })
  stubApiMethod('getEntries', () => [card])
})

it('preserves both drafts on refusal and closes only after explicit acceptance', async () => {
  const send = vi.fn().mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true })
  stubApiMethod('widgetRespond', send)
  get().editWidget(8, { custom: 'Roma', selected: ['a', 'b'] })
  const first = get().widgetRespond('a', 8, ['a', 'b'])
  await get().widgetRespond('a', 8, 'other')
  expect(send).toHaveBeenCalledTimes(1)
  await first
  expect(get().entries).toEqual([card])
  expect(get().widgetDrafts[8]).toMatchObject({ custom: 'Roma', selected: ['a', 'b'], status: 'retry' })
  await get().widgetRespond('a', 8, 'Roma')
  expect(get().entries[0]?.meta?.respondedValue).toBe('Roma')
  expect(get().widgetDrafts[8]).toBeUndefined()
})

it('checks a lost acknowledgement without resending and respects a different chat', async () => {
  const send = vi.fn().mockRejectedValue(Error('offline'))
  stubApiMethod('widgetRespond', send)
  stubApiMethod('getEntries', () => Promise.reject(Error('offline')))
  await get().widgetRespond('a', 8, 'Paris')
  expect(get().widgetDrafts[8]?.status).toBe('unknown')
  await get().widgetRespond('a', 8, 'Paris')
  stubApiMethod('getEntries', () => [settled])
  const checking = get().widgetRespond('a', 8)
  useStore.setState({ activeId: 'b', entries: [other] })
  await checking
  expect(send).toHaveBeenCalledTimes(1)
  expect(get().entries).toEqual([other])
  expect(get().widgetDrafts[8]).toBeUndefined()
})

it('keeps a terminal event even when a late RPC reports success', async () => {
  stubApiMethod('widgetRespond', () => ({ ok: true }))
  const pending = get().widgetRespond('a', 8, 'Rome')
  useStore.setState({ entries: [settled] })
  await pending
  expect(get().entries).toEqual([settled])
})

it('ignores a stale selection after switching A to B to A', async () => {
  let finish!: (entries: TranscriptEntry[]) => void
  const late = new Promise<TranscriptEntry[]>(resolve => { finish = resolve })
  stubApiMethod('getEntries', vi.fn().mockReturnValueOnce(late).mockImplementation(id => id === 'a' ? [settled] : [other]))
  const first = get().select('a')
  await get().select('b')
  await get().select('a')
  finish([card, { ...card, id: 7, content: 'stale' }])
  await first
  expect(get().entries).toEqual([settled])
})

it('recovers the stored answer after a lost response without submitting again', async () => {
  const send = vi.fn().mockRejectedValue(Error('lost'))
  stubApiMethod('widgetRespond', send)
  stubApiMethod('getEntries', () => [settled, other])
  await get().widgetRespond('a', 8, 'Paris')
  expect(send).toHaveBeenCalledTimes(1)
  expect(get().entries).toEqual([settled])
  expect(get().widgetDrafts[8]).toBeUndefined()
})

it('keeps the active transcript while another outbox refresh is still pending', async () => {
  let finish!: (entries: TranscriptEntry[]) => void
  const late = new Promise<TranscriptEntry[]>(resolve => { finish = resolve })
  stubApiMethod('getEntries', vi.fn().mockReturnValueOnce([card]).mockReturnValueOnce(late).mockResolvedValue([other]))
  await get().select('a')
  await get().select('b')
  finish([card])
  await late
  await Promise.resolve()
  expect(get().activeId).toBe('b')
  expect(get().entries).toEqual([other])
})

it('retains the active decision when an old outbox snapshot arrives', async () => {
  let finish!: (entries: TranscriptEntry[]) => void
  const late = new Promise<TranscriptEntry[]>(resolve => { finish = resolve })
  stubApiMethod('getEntries', vi.fn().mockReturnValueOnce([card]).mockReturnValueOnce(late))
  await get().select('a')
  useStore.setState({ entries: [settled] })
  finish([card])
  await late
  await Promise.resolve()
  expect(get().entries).toEqual([settled])
})

it('preserves a dismissal over a declined attempt', async () => {
  const dismissed = { ...card, meta: { ...card.meta, widgetDismissed: true } }
  stubApiMethod('widgetRespond', () => ({ ok: false }))
  stubApiMethod('getEntries', () => [dismissed])
  await get().widgetRespond('a', 8, 'Paris')
  expect(get().entries).toEqual([dismissed])
  expect(get().widgetDrafts[8]).toBeUndefined()
})
