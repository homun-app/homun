import './render-helper-install'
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
const { TeamPage } = await import('../components/settings/TeamPage')
const { Settings } = await import('../components/Settings')
const { useStore } = await import('../store')

const bot = (id: string, o: object = {}): object => ({ id, name: id, description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1, avatar: { family: 'h-creature', color: 'c1' }, ...o })
const team = (o: object = {}): object => ({ id: 1, name: 'Acquisti', description: '', createdBy: 'user', coordinatorId: 'Anna', members: ['Berto', 'Anna'].map((agentId) => ({ agentId, name: agentId, coordinator: agentId === 'Anna' })), createdAt: 1, lastMessageAt: null, autonomy: 'box', ...o })
const calls = { groupUpdate: vi.fn(() => Promise.resolve()), groupArchive: vi.fn(), groupDeleteWithUndo: vi.fn() }
const read = (el: ReturnType<typeof createElement>): string => {
  capture.els.length = 0
  return findAll(parseHtml(renderHtml(el)), (n) => !!n.text).map(textOf).join(' ')
}
const show = (o: object = {}, agents = [bot('Anna'), bot('Berto'), bot('Carla'), bot('Dario', { archivedAt: 1 })], go = () => true, removing = false): string => {
  setStoreStateForRender(useStore, { agents, mainAgentId: 'Anna', groups: [], ...calls } as never)
  return read(createElement(TeamPage, { group: team(o) as never, go, initial: { removing } }))
}
const at = (testId: string): Record<string, unknown> => capture.els.find((p) => p['data-testid'] === testId)!
const press = (testId: string): void => (at(testId).onClick as () => void)()

describe('the page of a team', () => {
  beforeEach(() => Object.values(calls).forEach((c) => c.mockClear()))

  it('puts who answers first, and passes the role only to a bot that can answer', () => {
    expect(show()).toMatch(/Anna.*Coordina e risponde.*Berto.*Togli/)
    ;(at('team-coordinator').onChange as (e: object) => void)({ target: { value: 'Berto' } })
    expect(calls.groupUpdate).toHaveBeenCalledWith(1, { coordinatorId: 'Berto' })
    expect(show({}, [bot('Anna', { archivedAt: 1 }), bot('Berto')])).toMatch(/Non può più rispondere.*Scegli un bot.*Berto/)
    show({}, [bot('Anna'), bot('Berto', { archivedAt: 1 })])
    expect(at('team-coordinator')).toBeUndefined()
  })

  it('saves how much the team does alone at once, and says what it means', () => {
    expect(show({ autonomy: 'ask' })).toMatch(/Niente che abbia effetti.*Chiede sempre a te.*Il coordinatore non approva al posto tuo/)
    expect(show({ autonomy: 'box_review' })).toContain('Clic sui siti approvati dal revisore')
    ;(capture.els.find((p) => p.value === 'box_review' && Array.isArray(p.options))!.onChange as (v: string) => void)('ask')
    expect(calls.groupUpdate).toHaveBeenCalledWith(1, { autonomy: 'ask' })
  })

  it('asks before deleting, and keeps the bots unless told otherwise', () => {
    show()
    press('team-page-delete')
    expect(calls.groupDeleteWithUndo).not.toHaveBeenCalled()
    show({}, undefined, () => true, true)
    press('team-page-delete-confirm')
    expect(calls.groupDeleteWithUndo).toHaveBeenCalledWith(1, false)
  })

  it('stays when Settings cannot close', () => {
    show({}, undefined, () => false)
    press('team-page-archive')
    expect(calls.groupArchive).not.toHaveBeenCalled()
  })

  it('lists the living teams above every bot, also while a team chat is open', () => {
    setStoreStateForRender(useStore, { agents: [bot('Anna'), bot('Berto'), bot('Carla')], mainAgentId: 'Anna', openGroupId: 1, settingsTab: 'squadra:1', groups: [team(), team({ id: 2, name: 'Vecchia', archivedAt: 1 })], ...calls } as never)
    const page = read(createElement(Settings))
    expect(page).toMatch(/Squadre.*Acquisti.*Bot.*Anna.*Berto.*Carla.*Chi c'è/)
    expect(page).not.toContain('Vecchia')
  })
})
