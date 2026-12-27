// A yes says what it gives: a folder found by a command is not that command, and a form is not closed empty.
import './render-helper-install'
import { beforeEach, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import type { ApprovalsCenterRow, TranscriptEntry } from '../../../shared/types'
import { findAll, parseHtml, renderHtml, setStoreStateForRender, textOf } from './render-helper'
import { callsOf, stubApiMethod } from './render-helper-install'

const seen = vi.hoisted(() => ({ els: [] as Array<{ type: unknown; props: Record<string, unknown> }> }))
vi.mock('react/jsx-dev-runtime', async (orig) => {
  const m = (await orig()) as Record<string, (...a: unknown[]) => unknown>
  return { ...m, jsxDEV: (type: unknown, props: Record<string, unknown>, ...rest: unknown[]) => { seen.els.push({ type, props }); return m.jsxDEV!(type, props, ...rest) } }
})

const { ApprovalsCenter } = await import('../components/ApprovalsCenter')
const { ComposerApproval } = await import('../components/ComposerApproval')
const { useStore } = await import('../store')

const FOLDER = { type: 'folder-ask', purpose: 'cerca', path: '/Users/test/Ordini', name: 'Ordini', shortPath: '~/Ordini', wellKnown: null, tool: 'comando_mac' }
const FORM = { type: 'secure-input', kind: 'secret', name: 'API_KEY', reason: 'Serve la chiave del magazzino.' }

const row = (message: unknown, over: Partial<ApprovalsCenterRow> = {}): ApprovalsCenterRow => ({
  agentId: 'a-bot', agentName: 'Conti', parentId: null, parentName: null, fromSubagent: false,
  botId: 'a-bot', botName: 'Conti', squad: null, approvalId: 'ap-1', entryId: 1, tool: 'comando_mac', phrase: 'Serve la chiave del magazzino.',
  category: 'mac', why: null, when: Date.now(), isDraft: false, preview: null,
  meta: { tool: 'comando_mac', approvalId: 'ap-1', status: 'pending', input: { command: 'ls ~/Ordini' }, message }, ...over
})
const state = (rows: ApprovalsCenterRow[], patch: Record<string, unknown> = {}): void => setStoreStateForRender(useStore, {
  approvalsAll: rows, approvalsSnoozed: {}, approvalsOpen: true, approvalsFocusId: null, groups: [], agents: [], entries: [] as TranscriptEntry[],
  activeId: 'a-bot', openGroupId: null, activityOpen: false, openLibraryId: null, approvalsQueueOpen: false, ...patch
})
const center = (rows: ApprovalsCenterRow[], patch?: Record<string, unknown>) => {
  seen.els.length = 0
  state(rows, patch)
  return parseHtml(renderHtml(createElement(ApprovalsCenter)))
}
const ids = (tree: ReturnType<typeof parseHtml>): string[] => findAll(tree, (n) => n.tag === 'button').map((n) => n.attrs['data-testid'] ?? '')
const click = async (id: string): Promise<void> => {
  (seen.els.find((e) => e.props['data-testid'] === id)!.props.onClick as () => void)()
  await new Promise((done) => setTimeout(done))
}
beforeEach(() => { stubApiMethod('addAgentFolder', () => undefined) })

it('names the folder, not the command that found it, and offers the two real choices', async () => {
  const tree = center([row(FOLDER)])
  const text = textOf(tree)
  expect(text).toContain('Conti vuole cercare in Ordini')
  expect(text).not.toContain('eseguire un comando')
  expect(text).toContain('già eseguito')
  expect(ids(tree)).not.toContain('approval-allow-once')
  await click('folder-ask-once')
  expect(callsOf('resolveApproval').at(-1)!.args).toEqual(['a-bot', 'ap-1', 'allow', 'turn', 'center'])
  await click('folder-ask-link')
  expect(callsOf('addAgentFolder').at(-1)!.args).toEqual(['a-bot', '/Users/test/Ordini'])
  expect(callsOf('resolveApproval').at(-1)!.args).toEqual(['a-bot', 'ap-1', 'allow', 'link', 'center'])
})

it('a folder that could not be linked leaves the request waiting', async () => {
  stubApiMethod('addAgentFolder', () => Promise.reject(new Error('cartella privata')))
  center([row(FOLDER)])
  const before = callsOf('resolveApproval').length
  await click('folder-ask-link')
  expect(callsOf('resolveApproval')).toHaveLength(before)
})

it('a form is opened where it can be filled in, never closed with a yes', () => {
  const tree = center([row(FORM, { tool: 'request_secret' })])
  expect(textOf(tree)).toContain('Conti ti chiede un dato riservato')
  expect(ids(tree)).toContain('approval-open-form')
  expect(ids(tree)).not.toContain('approval-allow-once')
})

it('in the bot’s own chat a folder and a form are asked once, by their card in the messages', () => {
  for (const message of [FOLDER, FORM]) {
    state([row(message)])
    expect(renderHtml(createElement(ComposerApproval, { botId: 'a-bot' }))).toBe('')
    state([row(message, { fromSubagent: true, agentId: 'a-figlio' })])
    expect(renderHtml(createElement(ComposerApproval, { botId: 'a-bot' }))).toContain(message === FOLDER ? 'folder-ask-once' : 'approval-open-form')
  }
})

it('a request put off is still waiting: the page says so and can bring it back', () => {
  const tree = center([row(null, { meta: null })], { approvalsSnoozed: { 'ap-1': Date.now() + 60_000 } })
  expect(textOf(tree)).not.toContain('Niente da approvare')
  expect(textOf(tree)).toContain('1 richiesta rimandata è ancora in attesa.')
  expect(ids(tree)).toContain('approvals-unsnooze')
})
