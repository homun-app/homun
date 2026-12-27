// The same rows as the chat, for a bot that is not the open one: its text, its
// live answer, its work. Nothing of the open chat may slip in.
import './render-helper-install'
import { expect, it } from 'vitest'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender } from './render-helper'
import type { TranscriptEntry } from '../../../shared/types'

const { useStore } = await import('../store')
const { ConversationRows } = await import('../components/Chat')

const bot = (id: string, name: string, status: string) => ({ id, name, description: '', providerId: null, model: null, status, unread: 0, createdAt: 1 })
const row = (agentId: string, id: number, content: string): TranscriptEntry =>
  ({ id, agentId, kind: 'send-message', role: 'assistant', content, createdAt: id, meta: { message: { type: 'text' } } }) as TranscriptEntry
const show = (agentId: string, live: boolean) => {
  const rows = { a: [row('a', 1, 'words of Anna')], b: [row('b', 2, 'words of Bruno')] }
  setStoreStateForRender(useStore, {
    activeId: 'a', openGroupId: null, agents: [bot('a', 'Anna', 'running'), bot('b', 'Bruno', 'running')],
    entries: rows.a, conversations: { b: rows.b },
    activity: { a: { tool: 'web_fetch', target: 'https://anna.example/x' }, b: { tool: 'web_fetch', target: 'https://bruno.example/x' } },
    liveReply: live ? { a: { entryId: 8, text: 'Anna is saying' }, b: { entryId: 9, text: 'Bruno is saying' } } : {}
  })
  return renderHtml(createElement(ConversationRows, { agentId, entries: rows[agentId as 'a' | 'b'], showReasoning: false, debugSteps: false }))
}

it('two conversations drawn together never mix words, live answers or work', () => {
  for (const [id, own, other] of [['b', 'Bruno', 'Anna'], ['a', 'Anna', 'Bruno']] as const) {
    const live = show(id, true), working = show(id, false)
    expect(live).toContain(`words of ${own}`)
    expect(live).toContain(`${own} is saying`)
    expect(working).toContain(`${own.toLowerCase()}.example`)
    expect(live + working).not.toContain(other)
    expect(working).not.toContain(`${other.toLowerCase()}.example`)
  }
})
