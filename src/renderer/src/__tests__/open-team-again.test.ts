// Clicking the team that is already open must not empty its chat: a double click to rename would reload it twice.
import { expect, it, vi } from 'vitest'
import { stubApiMethod } from './render-helper-install'

const { useStore } = await import('../store')
const rows = [{ id: 1, groupId: 7, text: 'ciao' }] as never
const get = useStore.getState
// the engine has not answered yet: what is on screen is what the store kept
stubApiMethod('groupMessages', () => new Promise(() => undefined))

it('keeps the messages of the open team, and still closes the page that covers it', () => {
  for (const page of [{ activityOpen: true }, { openLibraryId: '' }, { pluginOpen: true }, { approvalsOpen: true }]) {
    useStore.setState({ openGroupId: 7, groupMessages: rows, ...page })
    get().openGroup(7)
    get().openGroup(7)
    expect(get().groupMessages).toBe(rows)
    expect([get().activityOpen, get().openLibraryId, get().pluginOpen, get().approvalsOpen]).toEqual([false, null, false, false])
  }
})

it('shows the new messages when they arrive', async () => {
  const fresh = [{ id: 1, groupId: 7, text: 'ciao' }, { id: 2, groupId: 7, text: 'nuovo' }]
  stubApiMethod('groupMessages', () => fresh)
  useStore.setState({ openGroupId: 7, groupMessages: rows })
  get().openGroup(7)
  expect(get().groupMessages).toBe(rows)
  await vi.waitFor(() => expect(get().groupMessages).toEqual(fresh))
})

it('starts another team empty', () => {
  useStore.setState({ openGroupId: 7, groupMessages: rows })
  get().openGroup(8)
  expect(get().groupMessages).toEqual([])
})
