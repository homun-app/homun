// The writing field of a chat and of a team, on what a person sees and can press.
import { stubApiMethod } from './render-helper-install'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement as h } from 'react'
import { findAll, parseHtml, renderHtml, setStoreStateForRender, textOf, type HtmlNode } from './render-helper'
import { newComposer } from '../lib/team-drafts'
import { newDirectDraft } from '../lib/direct-delivery'

const capture = vi.hoisted(() => ({ els: [] as Array<Record<string, unknown>> }))
vi.mock('react/jsx-dev-runtime', async (orig) => {
  const m = (await orig()) as Record<string, (...a: unknown[]) => unknown>
  return { ...m, jsxDEV: (type: unknown, props: Record<string, unknown>, ...rest: unknown[]) => { capture.els.push(props); return m.jsxDEV!(type, props, ...rest) } }
})
const { Chat } = await import('../components/Chat')
const { TeamChat } = await import('../components/TeamChat')
const { ContextDetails } = await import('../components/ui/draft-sheets')
const { TeamAccess } = await import('../components/TeamAutonomySheet')
const { useStore } = await import('../store')

const bot = (id: string, o: object = {}): object => ({ id, name: id, description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1, avatar: { family: 'h-creature', color: 'c1' }, ...o })
const group = (n = 3): object => ({ id: 1, name: 'Acquisti', description: '', coordinatorId: 'Bot', autonomy: 'box', createdAt: 1, lastMessageAt: null,
  members: ['Bot', ...Array.from({ length: n - 1 }, (_, i) => 'M' + i)].map((agentId) => ({ agentId, name: agentId, coordinator: agentId === 'Bot' })) })
const base = { providers: [{ id: 'a', name: 'Anthropic', kind: 'anthropic', baseUrl: 'https://api.anthropic.com', hasKey: true, enabled: true }], mainAgentId: 'Bot', activeId: 'Bot', mainModel: { providerId: 'a', model: 'opus', thinking: null },
  promptContexts: {}, conversations: {}, groupMessages: [], groupPending: [], groupCards: [], groups: [] }
const byTestId = (root: HtmlNode, id: string): HtmlNode[] => findAll(root, (n) => n.attrs['data-testid'] === id)
/** a static render reads the first state of a store: here it is the one a test wrote */
const written = <S extends { getState(): unknown; getInitialState(): unknown; setState(s: { text: string }): void }>(store: S, text: string): S => { store.setState({ text }); store.getInitialState = store.getState; return store }
const label = (root: HtmlNode, text: string): HtmlNode[] => findAll(root, (n) => n.attrs['aria-label'] === text)
const chat = (text: string, status: string, more: object = {}): HtmlNode => {
  setStoreStateForRender(useStore, { ...base, openGroupId: null, agents: [bot('Bot', { status })], ...more } as never)
  return parseHtml(renderHtml(h(Chat, { imageDrafts: new Map([['Bot', written(newDirectDraft('Bot'), text)]]) } as never)))
}
const context = (input: number, limit: number | null, o: object = {}): object => ({ promptContexts: { Bot: { type: 'prompt-context', agentId: 'Bot', providerId: 'a', model: 'opus', input, limit, ...o } } })
beforeEach(() => { capture.els.length = 0 })

describe('the row under the text of a chat', () => {
  it('sends only with something written, and while the bot works offers to stop and to add', () => {
    expect(label(chat('', 'idle'), 'Invia')[0]!.attrs.disabled).toBeDefined()
    expect(label(chat('Ciao', 'idle'), 'Invia')[0]!.attrs.disabled).toBeUndefined()
    expect(label(chat('Ciao', 'idle'), 'Ferma')).toHaveLength(0)
    const busy = chat('', 'thinking')
    expect([label(busy, 'Ferma').length, label(busy, 'Invia').length]).toEqual([1, 0])
    const adding = chat('Anche il prezzo', 'thinking')
    expect([label(adding, 'Ferma').length, label(adding, 'Invia').length]).toEqual([1, 1])
  })

  it('always shows how free the bot is and which model answers', () => {
    const root = chat('', 'idle')
    expect(textOf(byTestId(root, 'prompt-access')[0]!)).toContain('Chiede prima')
    expect(textOf(byTestId(root, 'prompt-model')[0]!)).toContain('opus')
    expect(textOf(byTestId(chat('', 'idle', { mainModel: null }), 'prompt-model')[0]!)).toContain('Scegli un modello')
  })

  it('has no ring before the first answer nor for another model, and never invents a percentage', () => {
    const ring = (more: object): HtmlNode | undefined => byTestId(chat('', 'idle', more), 'prompt-context')[0]
    expect(ring({})).toBeUndefined()
    expect(ring(context(76_000, 200_000, { model: 'sonnet' }))).toBeUndefined()
    expect(ring(context(76_000, 200_000))!.attrs['aria-label']).toBe('Spazio della conversazione, 38% usato')
    expect(ring(context(12_000, null))!.attrs['aria-label']).toBe('Spazio della conversazione, capienza non nota')
  })

  it('explains the ring in words', () => {
    const words = (percent?: number): string => textOf(parseHtml(renderHtml(h(ContextDetails, { agentId: 'Bot', percent, used: '76 mila', limit: '200 mila', model: 'opus' }))))
    expect(words(38)).toMatch(/38% usato.*76 mila token.*Capienza di opus.*200 mila token.*riassume da solo/)
    expect(words()).toContain('non conosco la capienza')
    expect(words()).not.toContain('%')
  })
})

describe('the row under the text of a team', () => {
  const team = (members?: number, more: object = {}): HtmlNode => {
    setStoreStateForRender(useStore, { ...base, openGroupId: 1, groups: [group(members)], agents: [bot('Bot'), bot('M0'), bot('M1')], ...more } as never)
    return parseHtml(renderHtml(h(TeamChat, { composer: written(newComposer(), 'Confronta'), onPreview: () => undefined })))
  }
  it('says who answers, how free the team is and with which model', () => {
    const root = team()
    expect(textOf(label(root, 'A chi scrivi')[0]!)).toContain('Bot')
    expect(textOf(byTestId(root, 'prompt-access')[0]!)).toContain('Libera nel computer')
    expect(byTestId(root, 'prompt-model')).toHaveLength(1)
    expect(label(root, 'Invia')).toHaveLength(1)
  })

  it('shows the space used in this team, never the one of the private chat nor its cost', () => {
    const used = (key: string, input: number): object => ({ [key]: { type: 'prompt-context', agentId: 'Bot', providerId: 'a', model: 'opus', input, limit: 200_000 } })
    const ring = (promptContexts: object): HtmlNode | undefined => byTestId(team(undefined, { promptContexts }), 'prompt-context')[0]
    expect(ring(used('Bot', 100_000))).toBeUndefined()
    expect(ring(used('beside:1:Bot', 100_000))).toBeUndefined()
    expect(ring(used('team:2:Bot', 100_000))).toBeUndefined()
    expect(ring({ ...used('Bot', 100_000), ...used('team:1:Bot', 76_000) })!.attrs['aria-label']).toBe('Spazio della conversazione, 38% usato')
  })

  it('saves the autonomy at the first press, and nothing when it is the same', async () => {
    const update = vi.fn(() => Promise.resolve())
    setStoreStateForRender(useStore, { ...base, groups: [group()], groupUpdate: update } as never)
    stubApiMethod('groupUpdate', update)
    renderHtml(h(TeamAccess, { group: group() as never }))
    const press = (id: string): void => (capture.els.find((p) => p.testId === 'team-mode-' + id)!.onClick as () => void)()
    press('box')
    expect(update).not.toHaveBeenCalled()
    press('ask')
    expect(update).toHaveBeenCalledWith(1, { autonomy: 'ask' })
  })
})
