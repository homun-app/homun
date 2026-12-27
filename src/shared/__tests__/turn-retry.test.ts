import { describe, expect, it } from 'vitest'
import { doneActions, onlyOnce, retryMode } from '../turn-retry'

const row = (id: number, kind: string, meta: Record<string, unknown> | null = null, role = 'system') => ({ id, kind, role, meta }) as never
const open = (id: number, meta: Record<string, unknown> | null = null) => row(id, 'message', meta, 'user')
const call = (id: number, name: string, ref: string) => row(id, 'tool-call', { id: ref, name, arguments: '{"a":1}' }, 'assistant')
const result = (id: number, ref: string, meta = {}) => row(id, 'tool-result', { callId: ref, ...meta })
const failed = row(9, 'notice', { retry: { kind: 'user-message', payload: { text: 'x' } }, retryFrom: 1 })

describe('what a failed turn leaves behind', () => {
  it('tells what was done, never what was refused, failed or only read', () => {
    const turn = [open(1), call(2, 'write-file', 'a'), result(3, 'a'), call(4, 'send_to_agent', 'b'), result(5, 'b', { notRun: true }),
      call(6, 'mcp__crm__send_email', 'c'), result(7, 'c', { error: true }), call(8, 'mcp__crm__list_orders', 'd'), result(10, 'd'),
      call(11, 'composio__trello__TRELLO_CREATE_CARD', 'e'), result(12, 'e'), call(13, 'browser_click', 'f'), result(14, 'f', { submittedFor: 1 }),
      call(15, 'browser_click', 'g'), result(16, 'g'), row(17, 'send-message', { call: { id: 'h', name: 'create_task', arguments: '{}' } }, 'assistant'),
      call(18, 'create_agent', 'i')]
    expect(doneActions(turn, 1).map(a => a.name)).toEqual(['write-file', 'composio__trello__TRELLO_CREATE_CARD', 'browser_click', 'create_task'])
  })

  it('holds back a second time only what would exist twice', () => {
    for (const name of ['send_to_agent', 'create_task', 'mcp__crm__send_email', 'mcp__crm__unknown', 'composio__trello__TRELLO_CREATE_CARD']) expect(onlyOnce(name)).toBe(true)
    for (const name of ['run-command', 'browser_click', 'web_fetch', 'mcp__crm__list_orders', 'composio__trello__TRELLO_GET_BOARD']) expect(onlyOnce(name)).toBe(false)
  })
})

describe('whether a failed turn can go on', () => {
  it('goes on from its last step while nothing newer was asked in the same place', () => {
    expect(retryMode([open(1), failed], failed)).toBe('resume')
    expect(retryMode([open(1), failed, open(12, { taskId: 4 })], failed)).toBe('resume')
  })
  it('after a newer request repeats only a turn that had done nothing, and once', () => {
    expect(retryMode([open(1), failed, open(12)], failed)).toBe('again')
    expect(retryMode([open(1), failed, open(12), open(14, { retryOf: 9 })], failed)).toBeNull()
    expect(retryMode([open(1), call(2, 'write-file', 'a'), failed, open(12)], failed)).toBeNull()
  })
  it('is offered once, and never without its opening', () => {
    expect(retryMode([open(1)], row(9, 'notice', { ...(failed as { meta: object }).meta, retried: true }))).toBeNull()
    expect(retryMode([], failed)).toBeNull()
    expect(retryMode([], row(9, 'notice', { retry: { kind: 'user-message', payload: {} } }))).toBe('again')
  })
})
