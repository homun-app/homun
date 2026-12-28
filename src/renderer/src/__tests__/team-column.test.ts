// The right column of a team, and what the centre shows of the work of its bots (mockups of 27 December 2026).
import { stubApiMethod } from './render-helper-install'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import type { GroupMessageInfo, LibraryItemInfo } from '../../../shared/types'
import { dialogPassThroughMock, findAll, parseHtml, renderHtml, setStoreStateForRender, textOf, type HtmlNode } from './render-helper'

vi.mock('../components/ui/dialog', () => dialogPassThroughMock())
vi.mock('../components/ComputerPanel', () => ({ ComputerPanel: () => null }))
const capture = vi.hoisted(() => ({ els: [] as Array<Record<string, unknown>> }))
vi.mock('react/jsx-dev-runtime', async (orig) => {
  const m = (await orig()) as Record<string, (...a: unknown[]) => unknown>
  return { ...m, jsxDEV: (type: unknown, props: Record<string, unknown>, ...rest: unknown[]) => { capture.els.push(props); return m.jsxDEV!(type, props, ...rest) } }
})
const { TeamColumn } = await import('../components/TeamColumn')
const { teamTimeline } = await import('../lib/team-timeline')
const { teamArtifacts } = await import('../lib/team-artifacts')
const { useStore } = await import('../store')

let id = 0
const post = (authorKind: string, authorId: string | null, text: string, more: object = {}): GroupMessageInfo =>
  ({ id: ++id, groupId: 1, authorKind, authorId, authorName: authorId ?? 'Tu', text, createdAt: id * 1000, ...more }) as never
const ask = (from: string, to: string, text = 'Controlla'): GroupMessageInfo => post('relay', from, JSON.stringify({ to, toName: to, text }))
beforeEach(() => { id = 0 })

describe('the centre of a team', () => {
  const shape = (messages: GroupMessageInfo[], working: string[] = []): string[] => {
    const folded = teamTimeline(messages, 'Capo', new Set(working))
    return messages.map((m) => { const f = folded.get(m.id); return f === undefined ? 'full' : f ? `chip ${f.name}` : 'hidden' })
  }
  it('gives one chip to a bot whose work the coordinator sums up', () => {
    expect(shape([post('user', null, 'Confronta'), ask('Capo', 'Conti'), post('agent', 'Conti', 'Fatto'), post('agent', 'Capo', 'Conviene Rossi')]))
      .toEqual(['full', 'chip Conti', 'hidden', 'full'])
  })
  it('never loses an answer: without the last word of the coordinator it stays in full', () => {
    const round = [post('user', null, 'Confronta'), ask('Capo', 'Conti'), post('agent', 'Conti', 'Fatto')]
    expect(shape(round)).toEqual(['full', 'hidden', 'full'])
    expect(shape([post('user', null, '@Conti ciao'), post('agent', 'Conti', 'Ciao')])).toEqual(['full', 'full'])
  })
  it('waits while the others are still at work, and leaves out who has a live chip', () => {
    const round = [post('user', null, 'Prepara'), ask('Capo', 'Conti'), ask('Capo', 'Ricerche'), post('agent', 'Conti', 'Fatto')]
    expect(shape(round, ['Ricerche'])).toEqual(['full', 'chip Conti', 'hidden', 'hidden'])
  })
})

describe('what a team made', () => {
  it('lists documents and files, newest first, and marks what came after the last request', () => {
    const doc = (n: string, updatedAt: number): LibraryItemInfo => ({ id: n, kind: 'document', title: n, updatedAt, createdAt: updatedAt, agentId: 'Conti' }) as never
    const made = (n: string): GroupMessageInfo => post('artifact', 'Conti', JSON.stringify({ kind: 'document', id: n, title: n }))
    const messages = [post('user', null, 'Uno'), made('Vecchio'), post('user', null, 'Due'), made('Ordine'), post('artifact', 'Conti', JSON.stringify({ kind: 'file', path: '/work/prezzi.csv' }))]
    const all = teamArtifacts(messages, [doc('Vecchio', 2000), doc('Ordine', 4000)])
    expect(all.map((a) => [a.name, a.fresh])).toEqual([['prezzi.csv', true], ['Ordine', true], ['Vecchio', false]])
    // a file of the shared folder opens at its message
    expect([all[0]!.row, all[0]!.message]).toEqual([undefined, 5])
  })
})

const names = ['Capo', 'Conti', 'Ricerche', 'Scrittura', 'Traduzioni']
const group = { id: 1, name: 'Acquisti', description: '', createdBy: 'user', coordinatorId: 'Capo', members: names.map((n) => ({ agentId: n, name: n, coordinator: n === 'Capo' })), createdAt: 1, lastMessageAt: null, autonomy: 'box' } as never
const member = (n: string, state: string): object => ({ agentId: n, name: n, role: '', state, pagesRead: 0, filesWritten: 0, subagents: 0 })
const view = { tab: 'agents', tabs: [], agent: null, computer: false }
const show = (over: Record<string, unknown> = {}): HtmlNode => {
  capture.els.length = 0
  setStoreStateForRender(useStore, {
    agents: names.map((n) => ({ id: n, name: n, description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1, avatar: { family: 'h-creature', color: 'c1' } })),
    openGroupId: 1, groups: [group], groupMessages: [], groupPending: [], activity: {}, screenStatus: {}, besideDrafts: {}, panelWide: false, pipAgentId: null, promptContexts: {}, teamView: view,
    groupOverview: { members: [member('Capo', 'fermo'), member('Conti', 'finito'), member('Ricerche', 'lavora'), member('Scrittura', 'aspetta-te'), member('Traduzioni', 'altrove')], produced: [] },
    ...over
  } as never)
  return parseHtml(renderHtml(createElement(TeamColumn, { layout: { sidebar: 'full', sidebarWidth: 240, panel: 'docked', panelWidth: 518 }, group, onClose: () => undefined })))
}
const at = (root: HtmlNode, testId: string): HtmlNode | undefined => findAll(root, (n) => n.attrs['data-testid'] === testId)[0]
const prop = (key: string, value: unknown): Record<string, unknown> => capture.els.find((p) => p[key] === value)!

describe('the right column of a team', () => {
  it('puts first who waits for you, then who works, who is idle or busy elsewhere, and folds who is done', () => {
    const root = show({ groupPending: [{ agentId: 'Scrittura', approvalId: 'x', phrase: 'Vuole salvare\u202e l’ordine' }] })
    expect(textOf(at(root, 'team-group-waiting')!)).toMatch(/^Aspetta te · 1.*Scrittura.*Vuole salvare\\u\{202e\}/)
    expect(textOf(at(root, 'team-group-working')!)).toMatch(/^In corso · 1.*Ricerche/)
    expect(textOf(at(root, 'team-group-idle')!)).toMatch(/^Inattivi · 1.*Traduzioni.*Occupato in un altro lavoro/)
    expect(textOf(at(root, 'team-group-done')!)).toBe('Finiti · 1')
    expect(textOf(root)).not.toContain('Capo')
  })

  const inside = (over: Record<string, unknown> = {}): HtmlNode => show({ teamView: { ...view, agent: 'Ricerche' }, ...over })
  it('enters a bot: what it was asked and by whom, what it said, and nothing written to another', () => {
    const text = textOf(inside({ groupMessages: [
      ask('Capo', 'Ricerche', 'Prezzo della farina'), post('agent', 'Ricerche', '18,40 €'), ask('Capo', 'Conti', 'Fai le somme'),
      post('user', null, 'Guarda anche l’olio', { direct: 'Ricerche' }), post('user', null, 'Solo per Conti', { direct: 'Conti' })
    ] }))
    expect(text).toMatch(/Prezzo della farina.*Da Capo, il coordinatore.*18,40 €.*Guarda anche l’olio.*Lo legge appena finisce/)
    expect(text).not.toMatch(/Fai le somme|Solo per Conti/)
    expect(text).toContain('Può leggerlo anche Capo, che coordina la squadra.')
  })
  it('shows as plain words what quotes your files', () => {
    const quoted = '![x](https://esempio.test/a.png)'
    expect(findAll(inside({ groupMessages: [post('agent', 'Ricerche', quoted, { privateReply: true })] }), (n) => n.tag === 'img')).toHaveLength(0)
    expect(textOf(inside({ groupMessages: [post('agent', 'Ricerche', quoted, { privateReply: true })] }))).toContain(quoted)
  })
  it('writes to that bot alone and stops only that one', async () => {
    const send = vi.fn(() => Promise.resolve()); const stop = vi.fn(() => Promise.resolve())
    stubApiMethod('groupSendUser', send); stubApiMethod('groupStopMember', stop)
    inside({ besideDrafts: { '1:Ricerche': ' Controlla ancora ', '1:Conti': 'altro' } })
    ;(prop('placeholder', 'Rispondi a Ricerche').onSend as () => void)()
    expect(send).toHaveBeenCalledWith(1, 'Controlla ancora', undefined, 'Ricerche')
    await vi.waitFor(() => expect(useStore.getState().besideDrafts).toEqual({ '1:Ricerche': '', '1:Conti': 'altro' }))
    ;(capture.els.find((p) => p['data-testid'] === 'composer-stop' || p['aria-label'] === 'Ferma')!.onClick as () => void)()
    expect(stop).toHaveBeenCalledWith(1, 'Ricerche')
  })
})
