// A card names, answers and opens for the bot that wrote it, also when the
// open chat is another one.
import './render-helper-install'
import { expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender } from './render-helper'
import { callsOf, stubApiMethod } from './render-helper-install'
import type { TranscriptEntry } from '../../../shared/types'

const capture = vi.hoisted(() => ({ els: [] as Array<{ type: unknown; props: Record<string, unknown> }> }))
vi.mock('react/jsx-dev-runtime', async (orig) => {
  const m = (await orig()) as Record<string, (...a: unknown[]) => unknown>
  return { ...m, jsxDEV: (type: unknown, props: Record<string, unknown>, ...rest: unknown[]) => {
    capture.els.push({ type, props })
    return m.jsxDEV!(type, props, ...rest)
  } }
})
const { useStore } = await import('../store')
const { ApprovalCard } = await import('../components/ApprovalCard')
const { TakeoverCard } = await import('../components/TakeoverCard')
const { SecureInputCard } = await import('../components/LibraryCards')

const bot = (id: string, name: string) => ({ id, name, status: 'idle', unread: 0, createdAt: 1 })
const entry = (agentId: string, meta: Record<string, unknown>, kind = 'send-message'): TranscriptEntry =>
  ({ id: 5, agentId, kind, role: 'system', content: '', createdAt: 1, meta }) as TranscriptEntry
const approval = (agentId: string) => entry(agentId, { approvalId: 'x', tool: 'run-command', status: 'pending', input: { command: 'ls' } }, 'approval')
const openChatHasOne = [{ agentId: 'a', botId: 'a', approvalId: 'y', entryId: 1, tool: 'run-command', when: Date.now(), meta: {} }]
const show = (card: unknown, e: TranscriptEntry, queue: unknown[] = openChatHasOne, conversations: Record<string, never[]> = {}) => {
  capture.els.length = 0
  setStoreStateForRender(useStore, { activeId: 'a', agents: [bot('a', 'Anna'), bot('b', 'Bruno')], approvalsAll: queue, approvalsSnoozed: {}, conversations })
  return renderHtml(createElement(card as never, { entry: e }))
}

it('a permission of another bot stays whole, that of the open chat points to the field', () => {
  expect(show(ApprovalCard, approval('b'))).not.toContain('approval-compact-row')
  const attached = [...openChatHasOne, { ...openChatHasOne[0], approvalId: 'x' }]
  expect(show(ApprovalCard, approval('a'), attached)).toContain('approval-compact-row')
  expect(show(ApprovalCard, approval('helper'), attached)).toContain('approval-compact-row')
  // one the field does not hold is decided on its own card
  expect(show(ApprovalCard, approval('a'))).not.toContain('approval-compact-row')
})

it('a permission of another bot\'s helper does not point to the field of the open chat', () => {
  const queue = [...openChatHasOne, { ...openChatHasOne[0], agentId: 'helper', botId: 'b', approvalId: 'x' }]
  expect(show(ApprovalCard, approval('helper'), queue)).not.toContain('approval-compact-row')
})

it('the screen that opens is the one of the bot that asked', async () => {
  stubApiMethod('getEntries', () => [])
  stubApiMethod('listSubagents', () => [])
  for (const id of ['b', 'a']) {
    show(TakeoverCard, entry(id, { message: { type: 'takeover-request', reason: 'login' } }))
    useStore.setState({ activeId: 'a', computerPanel: { open: false, tab: 'activity', mode: 'view' } as never })
    const press = capture.els.find((e) => typeof e.props.onClick === 'function')!.props.onClick as () => void
    press()
    await vi.waitFor(() => expect(useStore.getState().computerPanel.open).toBe(true))
    expect([useStore.getState().activeId, useStore.getState().computerPanel.tab, useStore.getState().computerPanel.mode]).toEqual([id, 'screen', 'control'])
  }
})

it('a request of a bot that is gone opens nobody else\'s screen', () => {
  show(TakeoverCard, entry('gone', { message: { type: 'takeover-request', reason: 'login' } }), openChatHasOne, { gone: [] })
  const press = capture.els.find((e) => typeof e.props.onClick === 'function')!
  expect(press.props.disabled).toBe(true)
})

it('a request for the screen names the bot that needs it', () => {
  const html = show(TakeoverCard, entry('b', { message: { type: 'takeover-request', reason: 'login' } }))
  expect(html).toContain('Bruno')
  expect(html).not.toContain('Anna')
})

it('credentials are answered to the bot that asked, helpers included', async () => {
  for (const id of ['b', 'helper']) {
    show(SecureInputCard, entry(id, { approvalId: 'v', status: 'pending', message: { type: 'secure-input', kind: 'secret', name: 'TOKEN', reason: 'r' } }))
    // the field is empty here, so the button is off: its handler is what names the bot
    const save = capture.els.find((e) => e.props.disabled === true && typeof e.props.onClick === 'function')
    ;(save!.props.onClick as () => void)()
  }
  expect(callsOf('secureInputSubmit').map((c) => c.args.slice(0, 2))).toEqual([['b', 'v'], ['helper', 'v']])
})
