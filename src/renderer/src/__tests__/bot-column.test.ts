// The right column of a bot on its own (mockups of 29 December 2026): its jobs, what it made, its
// computer and its routines, in the same shape as the column of a team.
import { stubApiMethod, callsOf } from './render-helper-install'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { dialogPassThroughMock, findAll, parseHtml, renderHtml, setStoreStateForRender, textOf, type HtmlNode } from './render-helper'

vi.mock('../components/ui/dialog', () => dialogPassThroughMock())
vi.mock('../components/ComputerPanel', () => ({ ComputerPanel: (p: { job?: unknown }) => p.job ?? null }))
vi.mock('../components/BotScreen', () => ({ BotScreen: () => 'SCHERMO' }))
const capture = vi.hoisted(() => ({ els: [] as Array<Record<string, unknown>> }))
vi.mock('react/jsx-dev-runtime', async (orig) => {
  const m = (await orig()) as Record<string, (...a: unknown[]) => unknown>
  return { ...m, jsxDEV: (type: unknown, props: Record<string, unknown>, ...rest: unknown[]) => { capture.els.push(props); return m.jsxDEV!(type, props, ...rest) } }
})
const { BotColumn } = await import('../components/BotColumn')
const { PromptModel } = await import('../components/BotControls')
const { useStore } = await import('../store')

const agent = { id: 'n', name: 'Novità di settore', description: '', providerId: null, model: null, status: 'running', unread: 0, createdAt: 1, avatar: { family: 'h-creature', color: 'c1' } }
const entries = [
  { id: 1, agentId: 'n', kind: 'message', role: 'user', content: 'Cerca i prezzi dell’olio', meta: { taskId: 4 }, createdAt: 1000 },
  { id: 2, agentId: 'n', kind: 'tool-call', role: 'assistant', content: 'web_fetch', meta: { id: 'a', taskId: 4, arguments: '{"url":"https://esempio.it"}' }, createdAt: 2000 },
  { id: 3, agentId: 'n', kind: 'tool-result', role: 'tool', content: 'ok', meta: { callId: 'a', taskId: 4 }, createdAt: 3000 },
  { id: 4, agentId: 'n', kind: 'send-message', role: 'assistant', content: 'Ho trovato due listini.', meta: { taskId: 4, message: { type: 'text', text: 'Ho trovato due listini.' } }, createdAt: 4000 }
]
const routine = { id: 7, agentId: 'n', title: 'Novità della settimana', prompt: 'Fai il riepilogo', schedule: '0 9 * * 5', trigger: null, enabled: 1 }
const initial = {
  items: [{ id: 'd', kind: 'document', title: 'Listino', authorAgentId: 'n', updatedAt: 5000, createdAt: 5000 }, { id: 'x', kind: 'document', title: 'Di un altro', authorAgentId: 'z', updatedAt: 1, createdAt: 1 }],
  data: { tasks: [], waiting: [], runs: [{ id: 1, routineId: 7, agentId: 'n', title: 'Novità della settimana', startedAt: 10, endedAt: 20, outcome: 'ok', reason: null }] },
  routines: [routine, { ...routine, id: 8, title: 'Spenta', enabled: 0 }]
}
const show = (over: Record<string, unknown> = {}, panel: 'docked' | 'overlay' = 'docked'): HtmlNode => {
  capture.els.length = 0
  setStoreStateForRender(useStore, {
    agents: [agent], activeId: 'n', openGroupId: null, entries, subagents: [], approvalsAll: [], activity: {}, screenStatus: {}, panelTab: 'activity', panelTabs: [], panelJob: null, panelWide: false, botModelOpen: false,
    tasks: [{ id: 4, agentId: 'n', title: 'Prezzi dell’olio', status: 'working', createdAt: 1000, updatedAt: 1000, summary: null }],
    computerPanel: { open: false, tab: 'activity', mode: 'view' }, pipAgentId: null, boxRuntime: null, boxInUse: false, boxSetup: null, providers: [], mainModel: null, settingsOpen: false, ...over
  })
  return parseHtml(renderHtml(createElement(BotColumn, { layout: { sidebar: 'full', sidebarWidth: 264, panel, panelWidth: 340 } as never, onClose: () => undefined, initial: initial as never })))
}
const at = (root: HtmlNode, id: string): HtmlNode[] => findAll(root, (n) => n.attrs['data-testid'] === id)
const props = (id: string): Record<string, unknown> => capture.els.find((p) => p['data-testid'] === id || p.testId === id)!
beforeEach(() => {
  stubApiMethod('updateRoutine', () => Promise.resolve())
  stubApiMethod('listRoutines', () => Promise.resolve([]))
})

describe('the column of a bot', () => {
  it('has the name of the bot, one tab, the way to add the others and the way to close', () => {
    const root = show()
    expect(at(root, 'bot-panel')[0]!.attrs['aria-label']).toBe('Novità di settore')
    expect(findAll(root, (n) => n.attrs.role === 'tab').map(textOf)).toEqual(['Lavori'])
    expect(at(root, 'bot-tab-add')).toHaveLength(1)
    expect(at(root, 'bot-panel-close')[0]!.attrs['aria-label']).toBe('Chiudi il pannello')
    expect(at(show({ panelTab: 'library', panelTabs: ['library', 'computer', 'routines'] }), 'bot-tab-add')).toHaveLength(0)
  })
  it('lists what it made and its jobs, the finished ones under them, one line each', () => {
    const root = show()
    expect(textOf(at(root, 'bot-produced')[0]!)).toContain('Listino')
    expect(textOf(root)).not.toContain('Di un altro')
    expect(at(root, 'bot-job').map((n) => n.attrs['data-state'])).toEqual(['running', 'done'])
    expect(textOf(at(root, 'bot-group-working')[0]!)).toContain('Prezzi dell’olio')
    expect(textOf(at(root, 'bot-group-done')[0]!)).toContain('Finiti · 1')
  })
  it('says who waits for you, with what it asks', () => {
    const root = show({ agents: [{ ...agent, status: 'paused-for-approval' }], approvalsAll: [{ approvalId: 'p', agentId: 'n', botId: 'n', phrase: 'Vuole inviare una mail' }] })
    expect(textOf(at(root, 'bot-group-waiting')[0]!)).toContain('Vuole inviare una mail')
    expect(at(root, 'bot-group-working')).toHaveLength(0)
  })
  it('enters a job: what was asked, what it says, its steps', () => {
    show()
    ;(props('bot-job').onClick as () => void)()
    expect(useStore.getState().panelJob).toBe('task:4')
    const text = textOf(show({ panelJob: 'task:4' }))
    for (const piece of ['Cerca i prezzi dell’olio', 'Ho trovato due listini.']) expect(text).toContain(piece)
    expect(text).toMatch(/esempio\.it/)
  })
  it('a finished run says when its routine starts', () => {
    const text = textOf(show({ panelJob: 'run:1' }))
    expect(text).toContain('Fai il riepilogo')
    expect(text).toMatch(/Routine, .*9/)
  })
  it('a job that waits always has a way to answer', () => {
    const waiting = { agents: [{ ...agent, status: 'paused-for-approval' }], panelJob: 'task:4' }
    show(waiting)
    ;(props('bot-job-answer').onClick as () => void)()
    expect(useStore.getState().openTaskId).toBe(4)
    expect(textOf(show({ ...waiting, approvalsAll: [{ approvalId: 'p', agentId: 'n', botId: 'n', phrase: 'Vuole inviare una mail' }] }))).toContain('Rivedi')
  })
  it('a helper that asks a permission offers to review it, also before the queue has it', () => {
    const helper = { id: 'h', parentId: 'n', title: 'Prezzi', status: 'running', summary: null, reportPath: null, createdAt: 1, startedAt: 1, finishedAt: null, agentStatus: 'paused-for-approval', steps: 1,
      pendingApprovals: [{ id: 9, agentId: 'h', kind: 'approval', role: 'system', content: 'echo richiede approvazione', meta: { approvalId: 'p' }, createdAt: 2 }] }
    const status = at(show({ subagents: [helper], panelJob: 'helper:h' }), 'bot-job-status')[0]!
    expect(textOf(status)).toContain('Rivedi')
    expect(textOf(status)).not.toContain('Rispondi')
  })
  it('lists its routines, and a pause is one press', () => {
    const root = show({ panelTab: 'routines', panelTabs: ['routines'] })
    expect(at(root, 'bot-routine').map(textOf).map((x) => x.includes(', in pausa'))).toEqual([false, true])
    ;(capture.els.find((p) => p.label === 'Novità della settimana' && typeof p.onChange === 'function')!.onChange as () => void)()
    expect(callsOf('updateRoutine')[0]!.args).toEqual([7, { enabled: 0 }])
  })
  it('opens its computer for whoever asks, and says if it is on', () => {
    show()
    useStore.getState().setComputerPanel(true, 'screen', 'control')
    expect([useStore.getState().panelTab, useStore.getState().rightPanel]).toEqual(['computer', true])
    const dot = at(show({ panelTab: 'computer', panelTabs: ['computer'], boxInUse: true, boxRuntime: { state: 'running', since: 1 } }), 'bot-tab-computer-dot')[0]!
    expect([dot.attrs['aria-label'], dot.attrs.title, textOf(dot)]).toEqual(['In attesa', 'In attesa', ''])
  })
})

describe('under the screen of a bot', () => {
  it('there is the job it is for, and nothing about single commands', () => {
    const text = textOf(show({ panelTab: 'computer', panelTabs: ['computer'] }))
    expect(text).toContain('Prezzi dell’olio')
    expect(text).not.toContain('esempio.it')
  })
})

describe('the tabs above', () => {
  const close = (label: string): void => (capture.els.find((p) => p['aria-label'] === label)!.onClick as () => void)()
  it('an added tab can be closed, the jobs cannot; closing the open one goes back to the jobs', () => {
    show({ panelTab: 'computer', panelTabs: ['library', 'computer'] })
    expect(capture.els.some((p) => p['aria-label'] === 'Chiudi la scheda Lavori')).toBe(false)
    close('Chiudi la scheda Artefatti')
    expect([useStore.getState().panelTab, useStore.getState().panelTabs]).toEqual(['computer', ['computer']])
    show({ panelTab: 'computer', panelTabs: ['computer'] })
    close('Chiudi la scheda Computer')
    expect([useStore.getState().panelTab, useStore.getState().panelTabs]).toEqual(['activity', []])
  })
})

describe('the model of the open bot', () => {
  it('opens from a notice in its own chat, and not in the field of a team', () => {
    show({ botModelOpen: true })
    const opened = (asked: boolean): number => findAll(parseHtml(renderHtml(createElement(PromptModel, { agent: agent as never, asked }))), (n) => n.attrs.role === 'combobox').length
    expect([opened(true), opened(false)]).toEqual([1, 0])
  })
})
