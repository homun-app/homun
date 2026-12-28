// La finestra «Cerca» (mockup del 27 dicembre 2026): che cosa elenca, che cosa apre, che cosa dice quando manca qualcosa.
import './render-helper-install'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, parseHtml, findAll, textOf, dialogPassThroughMock } from './render-helper'
import type { Agent, GroupInfo } from '../../../shared/types'
import type { Hit } from '../lib/message-search'

vi.mock('../components/ui/dialog', () => dialogPassThroughMock())
type El = { type: unknown; props: Record<string, unknown> }
const els: El[] = []
vi.mock('react/jsx-dev-runtime', async (orig) => {
  const m = (await orig()) as Record<string, (...a: unknown[]) => unknown>
  return { ...m, jsxDEV: (type: unknown, props: Record<string, unknown>, ...rest: unknown[]) => { els.push({ type, props }); return m.jsxDEV!(type, props, ...rest) } }
})
const { SearchDialog, MessageResults, hitTime } = await import('../components/SearchDialog')
const { SearchField } = await import('../components/ui/search-field')
const { ListRow } = await import('../components/ui/list-row')
const { nextStop } = await import('../components/ui/search-window')
const { useStore } = await import('../store')

const agent = (id: string, name: string, over: Partial<Agent> = {}): Agent => ({
  id, name, description: '', providerId: null, model: null, status: 'idle', unread: 0,
  createdAt: 1, createdBy: null, section: '', parentId: null, avatar: null, ...over
})
const member = (agentId: string, coordinator = false): GroupInfo['members'][number] => ({ agentId, name: agentId, coordinator } as GroupInfo['members'][number])
const group = (id: number, name: string, members: GroupInfo['members'], over: Partial<GroupInfo> = {}): GroupInfo => ({
  id, name, description: '', createdBy: 'u', coordinatorId: members[0]!.agentId, members, createdAt: 1, lastMessageAt: null, autonomy: 'box', ...over
})
const calls: string[] = []
beforeEach(() => {
  calls.length = 0
  els.length = 0
  setStoreStateForRender(useStore, {
    agents: [agent('main', 'Bot'), agent('c', 'Conti', { description: 'Tiene i conti' }), agent('r', 'Ricerche acquisti'), agent('s', 'Solo'), agent('x', 'Acquisti vecchi', { archivedAt: 1 })],
    groups: [group(1, 'Ufficio acquisti', [member('c', true), member('r'), member('main')]), group(2, 'Da solo', [member('s', true)]), group(3, 'Acquisti chiusi', [member('s', true)], { archivedAt: 1 })],
    mainAgentId: 'main', sidebarPins: null,
    openGroup: (id: number | null, post?: number) => { calls.push(`squadra ${id} ${post ?? ''}`.trim()) },
    select: async (id: string, post?: number) => { calls.push(`bot ${id} ${post ?? ''}`.trim()) }
  })
})
const render = (initialQuery = ''): ReturnType<typeof parseHtml> =>
  parseHtml(renderHtml(createElement(SearchDialog, { onClose: () => { calls.push('chiusa') }, initialQuery })))
const righe = (tree: ReturnType<typeof parseHtml>, id = 'search-place'): string[] => findAll(tree, (n) => n.attrs['data-testid'] === id).map(textOf)
const riga = (testId: string, i: number): (() => void) => els.filter((e) => e.type === ListRow && e.props.testId === testId)[i]!.props.onClick as () => void
const invio = (): void => (els.find((e) => e.type === SearchField)!.props.onEnter as () => void)()

describe('la finestra «Cerca»', () => {
  it('senza parole elenca tutto quello che si può aprire: niente archiviati, e di una squadra dice quanti agenti ha', () => {
    const tree = render()
    expect(righe(tree)).toEqual(['Botla tua chat', 'Ufficio acquistiSquadra, 3 agenti', 'Da soloSquadra, 1 agente'])
    expect(textOf(tree)).not.toContain('Messaggi')
  })

  it('col nome trova squadre e bot, anche quelli che stanno solo dentro una squadra; una volta ciascuno', () => {
    expect(righe(render('acquisti'))).toEqual(['Ufficio acquistiSquadra, 3 agenti', 'Ricerche acquistiBot'])
    expect(righe(render('conti'))).toEqual(['ContiTiene i conti'])
  })

  it('un nome che non c\'è si dice, e i messaggi si cercano da due lettere', () => {
    expect(textOf(render('zzz'))).toContain('Nessun bot o squadra con questo nome')
    expect(textOf(render('zz'))).toContain('Ricerca in corso…')
    expect(textOf(render('z'))).not.toContain('Ricerca in corso…')
  })

  it('il clic chiude la finestra e apre la squadra o il bot giusto', () => {
    render('acquisti')
    riga('search-place', 0)()
    riga('search-place', 1)()
    expect(calls).toEqual(['chiusa', 'squadra 1', 'chiusa', 'squadra null', 'bot r'])
  })

  it('Invio apre solo quando il nome è uno: con due non sceglie al posto tuo', () => {
    render('acquisti')
    invio()
    expect(calls).toEqual([])
    els.length = 0
    render('conti')
    invio()
    expect(calls).toEqual(['chiusa', 'squadra null', 'bot c'])
  })
})

describe('i messaggi trovati', () => {
  const now = Date.now()
  const hits: Hit[] = [{ id: 1, name: 'Ufficio acquisti', post: 7, time: now, preview: 'Per la farina conviene Rossi' }, { id: 'c', name: 'Conti', post: 9, time: now, preview: 'Ho salvato i listini' }]
  const vista = (found: Parameters<typeof MessageResults>[0]['found'], onOpen = (_: Hit): void => undefined, busy?: boolean): ReturnType<typeof parseHtml> =>
    parseHtml(renderHtml(createElement(MessageResults, { found, onOpen, busy })))

  it('il titolo li conta e ogni riga ha chi, che cosa e quando', () => {
    const aperti: Hit[] = []
    const tree = vista({ hits, more: false, incomplete: false }, (h) => { aperti.push(h) })
    expect(textOf(findAll(tree, (n) => n.attrs.role === 'status')[0]!)).toBe('Messaggi, 2')
    expect(righe(tree, 'message-hit')[0]).toBe(`Ufficio acquistiPer la farina conviene Rossi${hitTime(now)}`)
    riga('message-hit', 1)()
    expect(aperti).toEqual([hits[1]])
  })

  it('dice quando ne mostra solo una parte, quando non c\'è niente e quando una chat non si è letta', () => {
    expect(textOf(vista({ hits, more: true, incomplete: false }))).toContain('Messaggi, i 2 più recenti')
    expect(textOf(vista({ hits: [], more: false, incomplete: false }))).toContain('Nessun messaggio trovato')
    const zoppa = textOf(vista({ hits: [], more: false, incomplete: true }))
    expect(zoppa).toContain('Alcune chat non sono disponibili. Riprova.')
    expect(zoppa).not.toContain('Nessun messaggio trovato')
  })

  it('mentre arrivano i nuovi restano quelli di prima, senza contarli; se non ce n\'erano, dice che cerca', () => {
    const prima = vista({ hits, more: true, incomplete: true }, undefined, true)
    expect(righe(prima, 'message-hit')).toHaveLength(2)
    expect(textOf(findAll(prima, (n) => n.attrs.role === 'status')[0]!)).toBe('Messaggi')
    expect(textOf(prima)).not.toMatch(/Ricerca in corso|non sono disponibili/)
    const vuota = textOf(vista({ hits: [], more: false, incomplete: false }, undefined, true))
    expect(vuota).toContain('Ricerca in corso…')
    expect(vuota).not.toContain('Nessun messaggio trovato')
  })

  it('oggi l\'ora, prima il giorno, l\'anno solo se è un altro', () => {
    const ora = new Date(2026, 11, 27, 18, 0).getTime()
    expect(hitTime(new Date(2026, 11, 27, 10, 38).getTime(), ora)).toBe('10:38')
    expect(hitTime(new Date(2026, 10, 28, 10, 38).getTime(), ora)).toBe('28 nov')
    expect(hitTime(new Date(2025, 10, 28, 10, 38).getTime(), ora)).toBe('28 nov 2025')
  })
})

it('le frecce: dal campo ai risultati e ritorno, senza girare in tondo e senza toccare gli altri tasti', () => {
  const posti = ['campo', 'uno', 'due']
  expect(nextStop(posti, 'campo', 'ArrowDown')).toBe('uno')
  expect(nextStop(posti, 'uno', 'ArrowUp')).toBe('campo')
  expect(nextStop(posti, 'due', 'ArrowDown')).toBeNull()
  expect(nextStop(posti, 'campo', 'ArrowUp')).toBeNull()
  expect(nextStop(posti, 'altrove', 'ArrowDown')).toBeNull()
  expect(nextStop(posti, 'uno', 'Tab')).toBeNull()
})
