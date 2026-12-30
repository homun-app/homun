import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, parseHtml, findAll, textOf, dialogPassThroughMock, type HtmlNode } from './render-helper'
import type { TranscriptEntry } from '../../../shared/types'

vi.mock('../components/ui/dialog', () => dialogPassThroughMock())

const { SubagentCard } = await import('../components/SubagentCard')
const { useStore } = await import('../store')

const subEntry: TranscriptEntry = {
  id: 7,
  agentId: 'bot-padre',
  kind: 'send-message',
  role: 'assistant',
  content: '',
  meta: { message: { type: 'subagent', subagentId: 'sub-1', title: 'Riepiloga i preventivi 2026' } },
  createdAt: 900
} as never

/** la entry di approvazione PENDENTE del figlio (come subagents:list la porta) */
const childApproval: TranscriptEntry = {
  id: 42,
  agentId: 'sub-1',
  kind: 'approval',
  role: 'system',
  content: 'Devo elencare i file della cartella Preventivi',
  meta: { approvalId: 'appr-b1', tool: 'run-command', status: 'pending', input: { command: 'ls Preventivi' } },
  createdAt: 950
} as never

const subOf = (over: Record<string, unknown>) => ({
  id: 'sub-1',
  parentId: 'bot-padre',
  parentTaskId: null,
  batchId: 'b1',
  title: 'Riepiloga i preventivi 2026',
  status: 'running' as const,
  summary: null,
  reportPath: null,
  createdAt: 800,
  startedAt: 850,
  finishedAt: null,
  deadlineAt: 9e15,
  agentStatus: 'running' as const,
  steps: 3,
  pendingApprovals: [] as TranscriptEntry[],
  ...over
})

const render = (over: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): HtmlNode => {
  setStoreStateForRender(useStore as never, { activeId: 'bot-padre', entries: [subEntry], subagents: [subOf(over)], ...extra })
  return parseHtml(renderHtml(createElement(SubagentCard, { entry: subEntry })))
}

const cls = (n: HtmlNode): string[] => (n.attrs.class ?? '').split(/\s+/).filter(Boolean)
const conId = (root: HtmlNode, id: string): HtmlNode | undefined => findAll(root, (n) => n.attrs['data-testid'] === id)[0]
describe('a job in the chat is one line that leads to it', () => {
  it('at work: its name, how it stands and for how long, and no buttons of its own', () => {
    const t = render()
    const link = conId(t, 'card-aiutante')!
    expect(textOf(link)).toContain('Riepiloga i preventivi 2026')
    expect(textOf(conId(link, 'card-aiutante-stato')!)).toBe('al lavoro')
    expect(conId(link, 'card-aiutante-segno')).toBeTruthy()
    expect(conId(link, 'aiutante-tempo')).toBeTruthy()
    expect(findAll(link, (n) => n.tag === 'button')).toHaveLength(1)
    expect(findAll(link, (n) => n.attrs.role === 'tooltip')).toHaveLength(0)
    expect(conId(t, 'aiutante-card-figlio')).toBeUndefined()
  })

  it('each state has its word and its sign', () => {
    const cases: Array<[Record<string, unknown>, string, string]> = [
      [{}, 'al lavoro', 'running'],
      [{ agentStatus: 'paused-for-approval' }, 'aspetta te', 'waiting'],
      [{ status: 'done', agentStatus: 'idle', finishedAt: 900 }, 'finito', 'done'],
      [{ status: 'failed', agentStatus: 'idle' }, 'fallito', 'failed'],
      [{ status: 'queued', startedAt: null, agentStatus: 'offline' }, 'in coda', 'queued'],
      [{ status: 'stopped-loop', agentStatus: 'idle' }, 'interrotto', 'failed']
    ]
    for (const [over, word, sign] of cases) {
      const link = conId(render(over), 'card-aiutante')!
      expect(textOf(conId(link, 'card-aiutante-stato')!), word).toBe(word)
      expect(findAll(link, (n) => n.attrs['data-sign'] === sign), word).toHaveLength(1)
    }
  })

  it('under the pointer: the steps it said it would take, with the one going on', () => {
    const more = findAll(render({ plan: { steps: ['Cerco i treni', 'Confronto i prezzi', 'Scrivo il documento'], done: 1 } }), (n) => n.attrs.role === 'tooltip')[0]!
    expect(findAll(more, (n) => n.attrs['data-sign'] !== undefined && n.tag === 'div').map((n) => n.attrs['data-sign'])).toEqual(['done', 'running', 'next'])
  })

  it('waiting for you: asked once, above the text field or, when it is not there, under its line', () => {
    const asks = { agentStatus: 'paused-for-approval', pendingApprovals: [childApproval] }
    const queued = { approvalId: childApproval.meta!.approvalId, agentId: 'sub-1', botId: 'bot-padre', botName: 'Padre', phrase: 'x', category: 'sito-interattivo', when: 950, fromSubagent: true }
    const there = render(asks, { approvalsAll: [queued], approvalsSnoozed: {}, openGroupId: null })
    expect(textOf(conId(there, 'card-aiutante-stato')!)).toBe('aspetta te')
    expect(conId(there, 'aiutante-card-figlio')).toBeUndefined()
    const later = render(asks, { approvalsAll: [], approvalsSnoozed: {}, openGroupId: null })
    const card = conId(later, 'aiutante-card-figlio')!
    expect(textOf(card)).toContain('L’aiutante «Riepiloga i preventivi 2026» chiede:')
    expect(findAll(card, (n) => n.tag === 'button').map(textOf)).toEqual(expect.arrayContaining(['Consenti', 'Rifiuta']))
  })
})

describe('stopping the answer in the chat', () => {
  it('says which jobs go on, only after a Stop of yours and only while they do', async () => {
    const { StillGoing } = await import('../components/Chat')
    const row = (meta: Record<string, unknown>): TranscriptEntry => ({ ...subEntry, id: 9, kind: 'event', role: 'system', meta })
    const shown = (meta: Record<string, unknown>, ...subs: Array<Record<string, unknown>>): string => {
      setStoreStateForRender(useStore as never, { activeId: 'bot-padre', subagents: subs.map(subOf) })
      return textOf(parseHtml(renderHtml(createElement(StillGoing, { agentId: 'bot-padre', entries: [subEntry, row(meta)] }))))
    }
    const stop = { turnEnd: 'STOPPED', stopReason: 'interrupt', stoppedByUser: true }
    expect(shown(stop, {})).toContain('Un lavoro va avanti')
    expect(shown(stop, {}, { id: 'sub-2', status: 'queued' }, { id: 'sub-3', status: 'done' })).toContain('2 lavori vanno avanti')
    expect(shown(stop, { status: 'done' })).toBe('')
    expect(shown({ turnEnd: 'FINISHED' }, {})).toBe('')
  })
})
