import { expect, it, vi } from 'vitest'
import { deliverDirect, newDirectDraft } from '../lib/direct-delivery'

const page = { id: 'list', version: 3 }
const docs = [{ name: 'one.txt', text: 'private content', size: 15 }, { name: 'two.png', image: 'AA==', size: 1 }]
const offline = async (): Promise<never> => { throw Error('offline') }

function setup() {
  const values = new Map<string, string>()
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key)
  }
  const draft = newDirectDraft('a', storage)
  draft.getState().edit('Check orders')
  return { draft, values, storage }
}

it.each([true, false])('keeps refused drafts (documents=%s) and clears on acceptance', async files => {
  const { draft, values } = setup()
  if (files) draft.getState().replaceFiles(docs)
  const send = vi.fn().mockResolvedValueOnce(undefined).mockResolvedValueOnce(45)
  const submit = () => deliverDirect(draft, undefined, send, offline)
  const pending = submit()
  expect(await submit()).toBe('busy')
  expect(await pending).toBe('refused')
  expect(draft.getState()).toMatchObject({ text: 'Check orders', files: files ? docs : [], busy: false })
  expect([...values.values()]).toEqual(['Check orders'])
  expect(await submit()).toBe('accepted')
  expect(send).toHaveBeenCalledTimes(2)
  expect(draft.getState()).toMatchObject({ text: '', files: [] })
  expect(values.size).toBe(0)
})

it('recovers the nonce of an uncertain plain draft after remount without storing documents', async () => {
  const { draft, storage, values } = setup()
  const send = vi.fn(offline)
  expect(await deliverDirect(draft, undefined, send, offline)).toBe('unknown')
  const retry = vi.fn().mockResolvedValue(32)
  expect(await deliverDirect(newDirectDraft('a', storage), undefined, retry, offline)).toBe('accepted')
  expect(retry.mock.calls[0]).toEqual(send.mock.calls[0])
  expect(values.size).toBe(0)
})

it('leaves newer edits and another bot alone while the first answer arrives', async () => {
  const { draft, storage } = setup()
  let done!: (job: number) => void
  const pending = deliverDirect(draft, page, () => new Promise(resolve => { done = resolve }), offline)
  const other = newDirectDraft('b', storage)
  other.getState().edit('Different chat')
  draft.getState().edit('New question')
  done(53)
  expect(await pending).toBe('accepted')
  expect(draft.getState().text).toBe('New question')
  expect(other.getState().text).toBe('Different chat')
  expect(newDirectDraft('a', storage).getState().text).toBe('New question')
})

it.each([undefined, { id: 'list', version: 4 }])('checks a lost receipt before sending in a changed context %j', async next => {
  const { draft, values } = setup()
  draft.getState().replaceFiles(docs)
  const send = vi.fn().mockRejectedValue(Error('lost'))
  expect(await deliverDirect(draft, page, send, offline)).toBe('unknown')
  expect([...values.values()]).toEqual(['Check orders'])
  expect(await deliverDirect(draft, next, send, async () => 99)).toBe('accepted')
  expect(send).toHaveBeenCalledTimes(1)
  expect(draft.getState()).toMatchObject({ text: '', files: [] })
})

it('only reuses the same nonce for the unchanged payload', async () => {
  const { draft } = setup()
  const send = vi.fn().mockRejectedValue(Error('lost'))
  const submit = () => deliverDirect(draft, page, send, offline)
  await submit()
  await submit()
  draft.getState().edit('Other')
  await submit()
  draft.getState().replaceFiles(docs)
  await submit()
  const ids = send.mock.calls.map(call => call[2])
  expect(ids[1]).toBe(ids[0])
  expect(new Set(ids).size).toBe(3)
})

it('retains the nonce when a disconnected send has no receipt yet', async () => {
  const { draft } = setup()
  const send = vi.fn().mockRejectedValueOnce(Error('lost')).mockResolvedValueOnce(45)
  const submit = () => deliverDirect(draft, undefined, send, async () => null)
  expect(await submit()).toBe('unknown')
  expect(await submit()).toBe('accepted')
  expect(send.mock.calls[0]).toEqual(send.mock.calls[1])
})

it('requires a new explicit send if a page changed and no receipt is found', async () => {
  const { draft } = setup()
  const send = vi.fn().mockRejectedValueOnce(Error('lost')).mockResolvedValueOnce(45)
  expect(await deliverDirect(draft, page, send, offline)).toBe('unknown')
  expect(await deliverDirect(draft, undefined, send, async () => null)).toBe('refused')
  expect(send).toHaveBeenCalledTimes(1)
  expect(draft.getState().text).toBe('Check orders')
  expect(await deliverDirect(draft, undefined, send, offline)).toBe('accepted')
  expect(send.mock.calls[1]?.[2]).not.toBe(send.mock.calls[0]?.[2])
})
