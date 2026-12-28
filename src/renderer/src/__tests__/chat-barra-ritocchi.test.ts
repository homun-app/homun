// The line with the name on top of a chat, for a bot and for a team (mockups of 27 December 2026).
import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, dialogPassThroughMock, parseHtml, findAll, textOf, type HtmlNode } from './render-helper'
import { compileRenderer, deadClasses } from './tailwind-compile'

vi.mock('../components/ui/dialog', () => dialogPassThroughMock())
vi.mock('../components/ComputerPanel', () => ({ ComputerPanel: () => null }))
vi.mock('../components/PageView', () => ({ PageView: () => null }))
vi.mock('../components/MemoryPanel', () => ({ MemoryPanel: () => null }))

const { Chat } = await import('../components/Chat')
const { TeamChat } = await import('../components/TeamChat')
const { useStore } = await import('../store')

const has = (node: HtmlNode, cls: string): boolean => (node.attrs.class ?? '').split(/\s+/).includes(cls)
const first = (root: HtmlNode, pred: (n: HtmlNode) => boolean): HtmlNode => findAll(root, pred)[0]!

const agent = { id: 'bot-1', name: 'Novità AI', description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1 }
const group = {
  id: 7, name: 'Weekend Torino', description: '', createdBy: 'user', coordinatorId: 'a1',
  members: [{ agentId: 'a1', name: 'Bot', coordinator: true }],
  createdAt: 1, lastMessageAt: null, autonomy: 'box' as const
}

/** La chat del bot, col pannello destro aperto o chiuso (tutto il resto chiuso). */
function renderChat(rightPanel: boolean): HtmlNode {
  setStoreStateForRender(useStore, {
    rightPanel, openGroupId: null, activeId: 'bot-1', agents: [agent],
    providers: [], mainModel: null, tasks: [], openTaskId: null, entries: [],
    subagents: [], openSubagentId: null, subEntries: [],
    botModelOpen: false, settingsOpen: false, settingsTab: null
  } as never)
  return parseHtml(renderHtml(createElement(Chat, {})))
}

function renderTeamChat(rightPanel: boolean): HtmlNode {
  setStoreStateForRender(useStore, {
    openGroupId: 7, groups: [group], groupMessages: [], groupCards: [], groupPending: [], groupPendingCount: {},
    groupActivity: [], groupReviewerPassed: [], approvalsQueueOpen: false, agents: [], openPageInfo: null,
    rightPanel
  } as never)
  return parseHtml(renderHtml(createElement(TeamChat)))
}

/** The buttons on the line with the name, in order. */
const commands = (root: HtmlNode): Array<string | undefined> =>
  findAll(first(root, (n) => n.attrs['data-col-head'] === 'chat'), (n) => n.tag === 'button').map((n) => n.attrs['aria-label'])

describe('the line on top of a chat', () => {
  it('says whose chat it is, on the left and truncated', () => {
    for (const [root, name] of [[renderChat(false), 'Novità AI'], [renderTeamChat(false), 'Weekend Torino']] as const) {
      const title = first(first(root, (n) => n.attrs['data-col-head'] === 'chat'), (n) => n.tag === 'h2')
      expect(textOf(title)).toBe(name)
      for (const c of ['flex-1', 'truncate']) expect(has(title, c), c).toBe(true)
    }
  })

  it('has the settings, and the command that opens the right column only while it is closed', () => {
    expect(commands(renderChat(false))).toEqual(['Impostazioni del bot', 'Mostra il pannello del bot'])
    expect(commands(renderChat(true))).toEqual(['Impostazioni del bot'])
    expect(commands(renderTeamChat(false))).toEqual(['Icona e colore della squadra', 'Impostazioni della squadra', 'Mostra il pannello della squadra'])
    expect(commands(renderTeamChat(true))).toEqual(['Icona e colore della squadra', 'Impostazioni della squadra'])
  })

  it('compilate: le classi della testata non sono morte ', async () => {
    const css = await compileRenderer(['w-control-sm', 'flex-1'])
    expect(deadClasses(css, ['w-control-sm', 'flex-1'])).toEqual([])
    expect(css).toMatch(/\.w-control-sm\s*\{[^}]*width:/)
  })
})
