import { stubApiMethod } from './render-helper-install'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { dialogPassThroughMock, findAll, parseHtml, renderHtml, setStoreStateForRender, textOf } from './render-helper'

vi.mock('../components/ui/dialog', () => dialogPassThroughMock())
vi.mock('../components/ComputerPanel', () => ({ ComputerPanel: () => null }))
const capture = vi.hoisted(() => ({ els: [] as Array<Record<string, unknown>> }))
vi.mock('react/jsx-dev-runtime', async (orig) => {
  const m = (await orig()) as Record<string, (...a: unknown[]) => unknown>
  return { ...m, jsxDEV: (type: unknown, props: Record<string, unknown>, ...rest: unknown[]) => { capture.els.push(props); return m.jsxDEV!(type, props, ...rest) } }
})
const { BotPage } = await import('../components/settings/BotPage')
const { BotTeamModels } = await import('../components/BotTeamModels')
const { useStore } = await import('../store')

const bot = (id: string, o: object = {}): object => ({ id, name: id, description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1, avatar: { family: 'h-creature', color: 'c1' }, ...o })
const archiveAgent = vi.fn()
const show = (id: string, go: () => boolean = () => true, o: object = {}): string => {
  capture.els.length = 0
  const agents = [bot('main'), bot('r', o)]
  setStoreStateForRender(useStore, { agents, mainAgentId: 'main', providers: [], mainModel: null, archiveAgent,
    groups: [{ id: 1, name: 'Acquisti', coordinatorId: 'r', members: [{ agentId: 'r', name: 'r', coordinator: true }] }, { id: 2, name: 'Vecchia', coordinatorId: 'r', archivedAt: 1, members: [{ agentId: 'r', name: 'r', coordinator: true }] }] } as never)
  const root = parseHtml(renderHtml(createElement(BotPage, { agent: agents.find((a) => (a as { id: string }).id === id) as never, dirty: () => undefined, go, initial: { notes: 1, skills: 3, muted: false } })))
  return findAll(root, (n) => !!n.text).map(textOf).join(' ')
}
const press = (testId: string): void => (capture.els.find((p) => p['data-testid'] === testId)!.onClick as () => void)()

describe('the page of a bot', () => {
  beforeEach(() => archiveAgent.mockClear())

  it('never offers to archive, delete or promote the main bot', () => {
    expect(show('main')).not.toMatch(/Archivia il bot|Elimina il bot|Rendi principale/)
    expect(show('r')).toMatch(/Rendi principale.*Archivia il bot.*Elimina il bot/)
  })

  it('says which teams the bot leads, without the archived ones', () => {
    expect(show('r')).toContain('Coordina Acquisti')
    expect(show('r')).not.toContain('Vecchia')
  })

  it('does not archive while the instructions are waiting to be saved', () => {
    show('r', () => false)
    press('bot-archive')
    expect(archiveAgent).not.toHaveBeenCalled()
    show('r')
    press('bot-archive')
    expect(archiveAgent).toHaveBeenCalledWith('r')
  })

  it('asks before giving full access, and saves the other choices at once', () => {
    const update = vi.fn(() => Promise.resolve())
    stubApiMethod('updateAgent', update)
    show('r', undefined, { approvalMode: 'auto' })
    const choose = capture.els.find((p) => p['data-testid'] === 'bot-autonomy')!.onChange as (e: object) => void
    choose({ target: { value: 'never' } })
    expect(update).not.toHaveBeenCalled()
    choose({ target: { value: 'ask' } })
    expect(update).toHaveBeenCalledWith('r', { approvalMode: 'ask' })
  })

  it('writes the team limit only when it is an amount, and asks first when it is large', () => {
    const set = vi.fn(() => Promise.resolve())
    stubApiMethod('settingsSet', set)
    setStoreStateForRender(useStore, { providers: [] } as never)
    const leave = (draftCap?: string): Record<string, unknown> => {
      capture.els.length = 0
      renderHtml(createElement(BotTeamModels, { agent: bot('r') as never, initial: { routes: [], cap: 0.2 }, draftCap }))
      const field = capture.els.find((p) => p.id === 'team-cap')!
      ;(field.onBlur as () => void)()
      return field
    }
    expect(leave().value).toBe('0,20')
    for (const text of ['', '-1', 'due', '0,123', '12']) leave(text)
    expect(set).not.toHaveBeenCalled()
    leave('0'); leave('0,35')
    expect(set.mock.calls).toEqual([['agent.teamModels.r', { routes: [], cap: 0 }], ['agent.teamModels.r', { routes: [], cap: 0.35 }]])
  })
})
