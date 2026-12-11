// fase barra-ordine, tappa 1 — BO0 (le funzioni pure: resolvePins,
// resolveSectionOrder, moveKey, renameSectionKey, resolveSidebarDrop con
// TUTTA la tabella di BO3, anche se la vista la usa nella tappa 2), BO1 (i
// Fissati nella barra larga e nella rotaia, l'intestazione solo quando
// serve), BO2 (le sezioni in ordine stabile e i menu) e lo store (le due
// impostazioni, lo stato ottimista che torna indietro se il salvataggio
// fallisce). Ogni controllo legge il DOM statico della barra VERA e le
// chiamate all'api finta, con gli handler VERI catturati dal runtime JSX
// (come sidebar-barra-ritocchi).
import './render-helper-install'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { setStoreStateForRender } from './render-helper'
import { stubApiMethod, callsOf, fakeApiCalls } from './render-helper-install'
import {
  agentKey, groupKey, sectionKey, sectionOfKey, resolvePins, resolveSectionOrder, moveKey, renameSectionKey,
  resolveSidebarDrop, sidebarDropVisual, dropTargetId, buildSidebarModel, collapsedVoices, visibleSectionOrder, orderRows
} from '../sidebar-utils'
import type { Agent, GroupInfo } from '../../../shared/types'

// il localStorage finto (l'apertura delle sezioni si salva lì: la rinomina la sposta)
const lsStore = new Map<string, string>()
;(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => lsStore.get(k) ?? null,
  setItem: (k: string, v: string) => { lsStore.set(k, v) },
  removeItem: (k: string) => { lsStore.delete(k) }
}

const { useStore } = await import('../store')

const agent = (id: string, name: string, over: Partial<Agent> = {}): Agent => ({
  id, name, description: '', providerId: null, model: null, status: 'idle', unread: 0,
  createdAt: 1, createdBy: null, section: '', parentId: null, avatar: null, ...over
})
const group = (id: number, name: string, members: GroupInfo['members'], coordinatorId: string, lastMessageAt: number | null = null): GroupInfo => ({
  id, name, description: '', createdBy: 'u', coordinatorId, members, createdAt: 1, lastMessageAt, autonomy: 'box'
})
const live = (agents: Agent[], groups: GroupInfo[] = []): string[] => [
  ...groups.map((g) => groupKey(g.id)),
  ...agents.filter((a) => !a.parentId).map((a) => agentKey(a.id))
]

// ---- BO0: le funzioni pure ----

describe('BO0: resolvePins — chi è fissato e in che ordine', () => {
  const bot = (id: string): Agent => agent(id, id)

  it('senza sidebar.pins vale [a:<principale>]: la barra è quella di oggi', () => {
    expect(resolvePins(null, ['a:m', 'a:b'], 'a:m')).toEqual(['a:m'])
    expect(resolvePins(undefined, ['a:m', 'a:b'], 'a:m')).toEqual(['a:m'])
    expect(resolvePins(null, [], null)).toEqual([])
  })

  it('l\'ordine è quello dell\'array; le chiavi di bot e squadre che non ci sono più si ignorano; un doppione una volta sola', () => {
    expect(resolvePins(['g:2', 'a:x', 'a:m', 'a: sparito', 'g:9', 'g:2'], ['a:m', 'a:x', 'g:2'], 'a:m')).toEqual(['g:2', 'a:x', 'a:m'])
  })

  it('un array vuoto scritto resta vuoto: il principale che l\'utente ha tolto NON torna fissato', () => {
    expect(resolvePins([], ['a:m', 'a:b'], 'a:m')).toEqual([])
  })

  it('un valore rotto (non un array) vale come assente', () => {
    expect(resolvePins('a:m', ['a:m'], 'a:m')).toEqual(['a:m'])
    expect(resolvePins({ pins: ['a:m'] }, ['a:m'], 'a:m')).toEqual(['a:m'])
    // dentro l\'array contano solo le stringhe
    expect(resolvePins(['a:m', 7, null], ['a:m'], 'a:m')).toEqual(['a:m'])
  })
})

describe('BO0: resolveSectionOrder — le sezioni in ordine stabile', () => {
  const tutte = ['teams', 'bots', 's:Lavoro', 's:Casa']

  it('senza ordine salvato: teams, bots, poi le sezioni con nome in ordine alfabetico', () => {
    expect(resolveSectionOrder(null, tutte)).toEqual(['teams', 'bots', 's:Casa', 's:Lavoro'])
    expect(resolveSectionOrder(undefined, ['s:Zeta', 's:Alba', 's:Casa'])).toEqual(['s:Alba', 's:Casa', 's:Zeta'])
  })

  it('l\'ordine salvato vince per le sezioni che ci sono', () => {
    expect(resolveSectionOrder(['s:Lavoro', 'bots', 'teams', 's:Casa'], tutte)).toEqual(['s:Lavoro', 'bots', 'teams', 's:Casa'])
  })

  it('una sezione con nome che non sta nell\'ordine va in FONDO, in ordine alfabetico', () => {
    expect(resolveSectionOrder(['s:Lavoro', 'bots'], ['teams', 'bots', 's:Lavoro', 's:Nuova', 's:Alba'])).toEqual(['teams', 's:Lavoro', 'bots', 's:Alba', 's:Nuova'])
  })

  it('mai per attività: l\'ordine d\'arrivo (quello dei bot, che cambia con chi scrive) non conta', () => {
    const a = resolveSectionOrder(null, ['bots', 's:Zeta', 's:Alba'])
    const b = resolveSectionOrder(null, ['s:Alba', 's:Zeta', 'bots'])
    expect(a).toEqual(b)
    expect(a).toEqual(['bots', 's:Alba', 's:Zeta'])
  })

  it('teams e bots assenti dall\'ordine salvato valgono come oggi: prima teams, poi bots', () => {
    expect(resolveSectionOrder(['s:Casa', 's:Lavoro'], tutte)).toEqual(['teams', 'bots', 's:Casa', 's:Lavoro'])
    // fra le sezioni che l\'utente ha ordinato resta il SUO ordine
    expect(resolveSectionOrder(['s:Lavoro', 'bots', 's:Casa'], tutte)).toEqual(['teams', 's:Lavoro', 'bots', 's:Casa'])
  })

  it('le chiavi di sezioni che non esistono più si ignorano', () => {
    expect(resolveSectionOrder(['s:Vecchia', 'bots'], ['bots'])).toEqual(['bots'])
  })
})

describe('BO0: moveKey — lo spostamento in una lista, con «prima/dopo»', () => {
  const l = ['a', 'b', 'c', 'd']
  it('prima e dopo un\'altra chiave', () => {
    expect(moveKey(l, 'c', 'before', 'b')).toEqual(['a', 'c', 'b', 'd'])
    expect(moveKey(l, 'a', 'after', 'c')).toEqual(['b', 'c', 'a', 'd'])
    expect(moveKey(l, 'd', 'before', 'a')).toEqual(['d', 'a', 'b', 'c'])
    expect(moveKey(l, 'a', 'after', 'd')).toEqual(['b', 'c', 'd', 'a'])
  })
  it('ai bordi: il primo può solo scendere, l\'ultimo solo salire', () => {
    expect(moveKey(l, 'a', 'before', 'a')).toEqual(l)
    expect(moveKey(l, 'a', 'before', 'b')).toEqual(l)
    expect(moveKey(l, 'd', 'after', 'c')).toEqual(l)
    expect(moveKey(l, 'b', 'before', 'a')).toEqual(['b', 'a', 'c', 'd'])
    expect(moveKey(l, 'c', 'after', 'd')).toEqual(['a', 'b', 'd', 'c'])
  })
  it('chiave o bersaglio che non ci sono, o la stessa: una COPIA, l\'originale intatto', () => {
    expect(moveKey(l, 'x', 'before', 'b')).toEqual(l)
    expect(moveKey(l, 'a', 'after', 'x')).toEqual(l)
    expect(moveKey(l, 'a', 'after', 'b')).not.toBe(l)
    expect(l).toEqual(['a', 'b', 'c', 'd'])
  })
})

describe('BO0: renameSectionKey — la chiave di una sezione che cambia nome', () => {
  it('prende il posto della vecchia; se il nome nuovo esisteva già vince il SUO posto (le due si uniscono)', () => {
    expect(renameSectionKey(['teams', 's:Clienti', 'bots', 's:Lavoro'], 's:Clienti', 's:Fornitori')).toEqual(['teams', 's:Fornitori', 'bots', 's:Lavoro'])
    expect(renameSectionKey(['teams', 's:Clienti', 'bots', 's:Lavoro'], 's:Clienti', 's:Lavoro')).toEqual(['teams', 'bots', 's:Lavoro'])
    expect(renameSectionKey(['teams', 's:Lavoro', 'bots', 's:Clienti'], 's:Clienti', 's:Lavoro')).toEqual(['teams', 's:Lavoro', 'bots'])
  })
  it('se la vecchia chiave non c\'era non si scrive niente', () => {
    expect(renameSectionKey(['teams', 'bots'], 's:Vecchia', 's:Nuova')).toEqual(['teams', 'bots'])
    expect(renameSectionKey(['teams', 's:Nuova'], 's:Vecchia', 's:Nuova')).toEqual(['teams', 's:Nuova'])
  })
})

describe('BO0: resolveSidebarDrop — tutta la tabella di BO3, i rifiuti compresi', () => {
  const bot = (id: string, section: string | null, pinned = false) => ({ kind: 'agent' as const, id, pinned, section })
  const team = (id: number, pinned = false) => ({ kind: 'group' as const, id, pinned })
  const head = (key: string) => ({ kind: 'section' as const, key })
  const PINS = ['a:main', 'g:1', 'a:x']
  const ORDER = ['teams', 'bots', 's:Casa', 's:Lavoro']
  const drop = (dragged: Parameters<typeof resolveSidebarDrop>[0]['dragged'], target: Parameters<typeof resolveSidebarDrop>[0]['target'], side: 'before' | 'after' = 'before') =>
    resolveSidebarDrop({ dragged, target, side }, { pins: PINS, sectionOrder: ORDER })

  it('riga FISSATA su riga fissata → riordina i Fissati (bot o squadra: una lista sola)', () => {
    expect(drop(bot('x', 'Lavoro', true), bot('main', '', true))).toEqual({ type: 'pins', pins: ['a:x', 'a:main', 'g:1'] })
    expect(drop(team(1, true), bot('x', '', true), 'after')).toEqual({ type: 'pins', pins: ['a:main', 'a:x', 'g:1'] })
    // su se stessa, o sull\'area dei Fissati senza una posizione: niente
    expect(drop(team(1, true), team(1, true), 'after')).toBeNull()
    expect(drop(team(1, true), { kind: 'pins' }, 'after')).toBeNull()
  })

  it('riga NON fissata sui Fissati (intestazione, area o riga fissata) → la fissa in quella posizione', () => {
    expect(drop(bot('n', 'Casa'), { kind: 'pins' })).toEqual({ type: 'pins', pins: [...PINS, 'a:n'] })
    expect(drop(team(9), { kind: 'pins' }, 'after')).toEqual({ type: 'pins', pins: [...PINS, 'g:9'] })
    expect(drop(bot('n', 'Casa'), team(1, true))).toEqual({ type: 'pins', pins: ['a:main', 'a:n', 'g:1', 'a:x'] })
    expect(drop(bot('n', null), bot('x', 'Lavoro', true), 'after')).toEqual({ type: 'pins', pins: ['a:main', 'g:1', 'a:x', 'a:n'] })
  })

  it('riga FISSATA su una sezione o su una sua riga → la toglie dai fissati; se è un bot lo porta in quella sezione', () => {
    expect(drop(team(1, true), head('teams'))).toEqual({ type: 'pins', pins: ['a:main', 'a:x'] })
    expect(drop(team(1, true), team(3))).toEqual({ type: 'pins', pins: ['a:main', 'a:x'] })
    expect(drop(bot('x', 'Lavoro', true), head('s:Casa'))).toEqual({ type: 'pins', pins: ['a:main', 'g:1'], section: { agentId: 'x', section: 'Casa' } })
    expect(drop(bot('x', 'Lavoro', true), bot('n', ''), 'after')).toEqual({ type: 'pins', pins: ['a:main', 'g:1'], section: { agentId: 'x', section: '' } })
    // sulla SUA sezione: toglie soltanto
    expect(drop(bot('x', 'Lavoro', true), head('s:Lavoro'))).toEqual({ type: 'pins', pins: ['a:main', 'g:1'] })
    // un bot non entra nelle squadre, una squadra non entra nelle sezioni dei bot
    expect(drop(bot('x', '', true), head('teams'))).toBeNull()
    expect(drop(bot('x', '', true), team(3), 'after')).toBeNull()
    expect(drop(team(1, true), head('bots'))).toBeNull()
    expect(drop(team(1, true), bot('n', 'Casa'), 'after')).toBeNull()
  })

  it('BOT su un\'altra sezione (intestazione o riga) → la sua section diventa quella («bots» → vuota)', () => {
    expect(drop(bot('n', 'Casa'), head('s:Lavoro'))).toEqual({ type: 'section', agentId: 'n', section: 'Lavoro' })
    expect(drop(bot('n', 'Casa'), head('bots'))).toEqual({ type: 'section', agentId: 'n', section: '' })
    expect(drop(bot('n', null), bot('z', 'Casa'), 'after')).toEqual({ type: 'section', agentId: 'n', section: 'Casa' })
  })

  it('bot sulla SUA sezione (intestazione o riga) → nessun effetto: dentro una sezione l\'ordine resta automatico', () => {
    expect(drop(bot('n', 'Casa'), head('s:Casa'))).toBeNull()
    expect(drop(bot('n', 'Casa'), bot('z', 'Casa'), 'after')).toBeNull()
    expect(drop(bot('n', null), head('bots'))).toBeNull()
    expect(drop(bot('n', null), bot('z', null), 'after')).toBeNull()
    // un bot non va nelle squadre
    expect(drop(bot('n', 'Casa'), head('teams'))).toBeNull()
    expect(drop(bot('n', 'Casa'), team(3), 'after')).toBeNull()
  })

  it('SQUADRA su una sezione dei bot → rifiutata: le squadre stanno in «Team», oppure nei Fissati', () => {
    expect(drop(team(3), head('bots'))).toBeNull()
    expect(drop(team(3), head('s:Casa'))).toBeNull()
    expect(drop(team(3), bot('n', 'Casa'), 'after')).toBeNull()
    // e su un\'altra squadra non cambia niente (sta già in Team)
    expect(drop(team(3), team(4), 'after')).toBeNull()
    expect(drop(team(3), head('teams'))).toBeNull()
  })

  it('INTESTAZIONE su intestazione → riordena le sezioni (anche «Team» e «Bot»)', () => {
    expect(drop(head('s:Lavoro'), head('teams'))).toEqual({ type: 'sections', order: ['s:Lavoro', 'teams', 'bots', 's:Casa'] })
    expect(drop(head('bots'), head('s:Lavoro'), 'after')).toEqual({ type: 'sections', order: ['teams', 's:Casa', 's:Lavoro', 'bots'] })
    expect(drop(head('s:Lavoro'), head('s:Lavoro'))).toBeNull()
    // su una riga o sui Fissati: rifiutata
    expect(drop(head('bots'), bot('n', ''), 'after')).toBeNull()
    expect(drop(head('bots'), { kind: 'pins' })).toBeNull()
  })

  it('una riga su se stessa → niente', () => {
    expect(drop(bot('n', 'Casa'), bot('n', 'Casa'), 'after')).toBeNull()
  })
})

// ---- BO0/BO1: il modello con i Fissati ----

describe('BO1: buildSidebarModel con sidebar.pins', () => {
  const agents = (): Agent[] => [
    agent('m', 'Bot', { createdAt: 1 }),
    agent('n', 'Novità', { createdAt: 5 }),
    agent('l', 'Lavori', { section: 'Lavoro', createdAt: 9 }),
    agent('r', 'Ricerche', { createdAt: 3 })
  ]
  const groups = (): GroupInfo[] => [
    group(1, 'Weekend', [{ agentId: 'r', name: 'Ricerche', coordinator: true }], 'r', 10),
    group(2, 'Fatture', [{ agentId: 'm', name: 'Bot', coordinator: true }], 'm', 8)
  ]
  const keysOf = (pins: { key: string }[]): string[] => pins.map((p) => p.key)

  it('senza sidebar.pins (tutti gli utenti di oggi) il modello è quello di oggi: il solo principale è fissato', () => {
    const m = buildSidebarModel(agents(), groups(), 'm')
    expect(keysOf(m.pins)).toEqual(['a:m'])
    expect(m.teams.map((t) => t.group.id)).toEqual([1, 2])
    expect(m.bots.map((b) => b.agent.id)).toEqual(['n', 'l'])
    // la riga fissata del principale porta quello che serve alla riga: l'agente, lo stato, il tempo
    expect(m.pins[0]!.kind).toBe('agent')
    expect(m.pins[0]!.kind === 'agent' && m.pins[0]!.bot.agent.id).toBe('m')
  })

  it('i Fissati nell\'ordine dell\'array, bot e squadre insieme; un fissato NON compare anche nella sua sezione', () => {
    const m = buildSidebarModel(agents(), groups(), 'm', '', new Set(), { pins: ['g:1', 'a:l', 'a:m'] })
    expect(keysOf(m.pins)).toEqual(['g:1', 'a:l', 'a:m'])
    expect(m.pins.map((p) => p.kind)).toEqual(['group', 'agent', 'agent'])
    expect(m.teams.map((t) => t.group.id)).toEqual([2])
    expect(m.bots.map((b) => b.agent.id)).toEqual(['n'])
  })

  it('il principale TOLTO dai fissati scende fra i bot (o nella sua sezione) e segue l\'ordine automatico', () => {
    const m = buildSidebarModel(agents(), groups(), 'm', '', new Set(), { pins: [] })
    expect(m.pins).toEqual([])
    expect(m.main?.id).toBe('m') // resta il principale per tutto il resto dell'app
    // createdAt 1, 5 e 9: nell'ordine automatico (orderRows) il principale, il più vecchio, sta per ultimo
    expect(orderRows(m.bots).map((b) => b.agent.id)).toEqual(['l', 'n', 'm'])
    const conSezione = buildSidebarModel([agent('m', 'Bot', { section: 'Lavoro' }), ...agents().slice(1)], groups(), 'm', '', new Set(), { pins: [] })
    expect(orderRows(conSezione.bots).map((b) => b.section)).toEqual(['Lavoro', null, 'Lavoro'])
    // il principale che sta in una squadra, tolto dai fissati, resta nella barra lo stesso
    const inSquadra = buildSidebarModel([...agents().slice(0, 1), agent('c', 'Capo')], [group(7, 'Staff', [{ agentId: 'm', name: 'Bot', coordinator: true }, { agentId: 'c', name: 'Capo', coordinator: false }], 'm')], 'm', '', new Set(), { pins: [] })
    expect(inSquadra.bots.map((b) => b.agent.id)).toEqual(['m'])
  })

  it('le chiavi orfane non fissano niente; la ricerca filtra anche i Fissati (il principale resta)', () => {
    const m = buildSidebarModel(agents(), groups(), 'm', '', new Set(), { pins: ['a: sparito', 'g:99', 'a:n'] })
    expect(keysOf(m.pins)).toEqual(['a:n'])
    const cerca = buildSidebarModel(agents(), groups(), 'm', 'lavori', new Set(), { pins: ['a:n', 'a:l', 'a:m'] })
    expect(keysOf(cerca.pins)).toEqual(['a:l', 'a:m'])
    expect(cerca.bots).toEqual([])
  })
})

describe('BO1: collapsedVoices — prima i Fissati nell\'ordine di sidebar.pins, poi il resto come oggi', () => {
  const agents = (): Agent[] => [agent('m', 'Bot'), agent('n', 'Novità'), agent('l', 'Lavori', { section: 'Lavoro' })]
  const groups = (): GroupInfo[] => [group(1, 'Weekend', [{ agentId: 'n', name: 'Novità', coordinator: true }], 'n', 10)]
  const firma = (model: ReturnType<typeof buildSidebarModel>): string[] =>
    collapsedVoices(model).map((v) => `${v.pinned ? '+' : ''}${v.kind}:${v.name}`)

  it('senza sidebar.pins le voci sono quelle di oggi', () => {
    const m = buildSidebarModel(agents(), groups(), 'm')
    expect(firma(m)).toEqual(['+main:Bot', 'team:Weekend', 'bot:Lavori'])
    expect(collapsedVoices(m)[0]!.key).toBe('m')
  })
  it('i fissati in cima nell\'ordine dell\'array; il separatore (la voce `pinned`) sta fra i fissati e il resto', () => {
    const m = buildSidebarModel(agents(), groups(), 'm', '', new Set(), { pins: ['g:1', 'a:m', 'a:l'] })
    expect(firma(m)).toEqual(['+team:Weekend', '+main:Bot', '+bot:Lavori'])
    const misto = buildSidebarModel(agents(), groups(), 'm', '', new Set(), { pins: ['a:l', 'a:m'] })
    expect(firma(misto)).toEqual(['+bot:Lavori', '+main:Bot', 'team:Weekend'])
    // il principale sceso fra i bot resta «la tua chat»
    const sceso = buildSidebarModel(agents(), groups(), 'm', '', new Set(), { pins: ['a:l'] })
    expect(firma(sceso)).toEqual(['+bot:Lavori', 'team:Weekend', 'main:Bot'])
  })
})

describe('BO0/BO2: visibleSectionOrder — le sezioni che la barra mostra, nell\'ordine risolto', () => {
  it('teams e bots ci sono solo con il loro contenuto; le sezioni con nome vengono dai bot', () => {
    const sola = buildSidebarModel([agent('m', 'Bot'), agent('l', 'Lavori', { section: 'Zeta' }), agent('c', 'Casa', { section: 'Alba' })], [], 'm')
    expect(visibleSectionOrder(sola, null)).toEqual(['bots', 's:Alba', 's:Zeta'])
    expect(visibleSectionOrder(sola, ['s:Zeta', 'bots', 's:Alba'])).toEqual(['s:Zeta', 'bots', 's:Alba'])
  })
})

// ---- lo store ----

/** Prima di ogni prova: l'api finta risponde, e le impostazioni salvate sono quelle che il daemon dice (qui: nessuna). */
beforeEach(async () => {
  lsStore.clear()
  fakeApiCalls.length = 0
  stubApiMethod('settingsSet', () => undefined)
  stubApiMethod('updateAgent', () => undefined)
  stubApiMethod('listAgents', () => [])
  stubApiMethod('settingsGet', (...args: unknown[]) => args[1])
  await useStore.getState().init()
  fakeApiCalls.length = 0
})

describe('lo store: le due impostazioni della barra', () => {
  const stato = (patch: Record<string, unknown> = {}): void => {
    setStoreStateForRender(useStore, {
      agents: [agent('main', 'Bot'), agent('b1', 'Ricerche'), agent('b2', 'Scrittura')],
      groups: [group(1, 'Weekend Torino', [{ agentId: 'b2', name: 'Scrittura', coordinator: true }], 'b2')],
      mainAgentId: 'main', sidebarPins: null, sidebarSectionOrder: null,
      ...patch
    })
  }
  const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

  it('init legge sidebar.pins e sidebar.sectionOrder: un ARRAY passa dal daemon al renderer', async () => {
    stubApiMethod('settingsGet', (key: unknown, fallback: unknown) => (key === 'sidebar.pins' ? ['a:main', 'a:b1'] : key === 'sidebar.sectionOrder' ? ['bots', 'teams'] : fallback))
    stubApiMethod('listAgents', () => [agent('main', 'Bot')])
    await useStore.getState().init()
    expect(useStore.getState().sidebarPins).toEqual(['a:main', 'a:b1'])
    expect(useStore.getState().sidebarSectionOrder).toEqual(['bots', 'teams'])
  })

  it('senza le impostazioni valgono null (il default: il solo principale, l\'ordine di oggi)', async () => {
    stubApiMethod('settingsGet', (...args: unknown[]) => args[1])
    stubApiMethod('listAgents', () => [agent('main', 'Bot')])
    await useStore.getState().init()
    expect(useStore.getState().sidebarPins).toBeNull()
    expect(useStore.getState().sidebarSectionOrder).toBeNull()
  })

  it('setSidebarPins: la vista cambia SUBITO e l\'array è scritto com\'è in sidebar.pins', async () => {
    stato()
    const p = useStore.getState().setSidebarPins(['a:main', 'a:b1'])
    expect(useStore.getState().sidebarPins).toEqual(['a:main', 'a:b1'])
    await p
    expect(callsOf('settingsSet').map((c) => c.args)).toEqual([['sidebar.pins', ['a:main', 'a:b1']]])
  })

  it('se il salvataggio fallisce la vista torna allo stato salvato', async () => {
    stato()
    stubApiMethod('settingsSet', () => Promise.reject(new Error('daemon giù')))
    await useStore.getState().setSidebarPins(['a:main', 'a:b1'])
    expect(useStore.getState().sidebarPins).toBeNull()
    await useStore.getState().setSidebarSectionOrder(['bots', 'teams'])
    expect(useStore.getState().sidebarSectionOrder).toBeNull()
  })

  it('toggleSidebarPin: fissa in fondo, toglie; le chiavi orfane si tolgono alla scrittura', async () => {
    stato({ sidebarPins: ['a:main', 'a:sparito'] })
    await useStore.getState().toggleSidebarPin(agentKey('b1'))
    expect(callsOf('settingsSet').at(-1)!.args).toEqual(['sidebar.pins', ['a:main', 'a:b1']])
    await useStore.getState().toggleSidebarPin(agentKey('main'))
    expect(callsOf('settingsSet').at(-1)!.args).toEqual(['sidebar.pins', ['a:b1']])
  })

  it('moveSidebarPin: su e giù fra i Fissati; da solo o ai bordi non scrive niente', async () => {
    stato({ sidebarPins: ['a:main', 'g:1', 'a:b1'] })
    await useStore.getState().moveSidebarPin(agentKey('b1'), 'up')
    expect(callsOf('settingsSet').at(-1)!.args).toEqual(['sidebar.pins', ['a:main', 'a:b1', 'g:1']])
    await useStore.getState().moveSidebarPin(agentKey('b1'), 'up')
    expect(callsOf('settingsSet').at(-1)!.args).toEqual(['sidebar.pins', ['a:b1', 'a:main', 'g:1']])
    fakeApiCalls.length = 0
    await useStore.getState().moveSidebarPin(agentKey('b1'), 'up')
    await useStore.getState().moveSidebarPin(groupKey(1), 'down')
    expect(callsOf('settingsSet')).toEqual([])
  })

  it('moveSidebarSection: l\'ordine delle sezioni si scrive risolto (senza le chiavi che non ci sono più); ai bordi niente', async () => {
    stato({ agents: [agent('main', 'Bot'), agent('b1', 'Ricerche'), agent('b3', 'Newsletter', { section: 'Lavoro' })], sidebarSectionOrder: ['s:Vecchia', 's:Lavoro', 'bots'] })
    await useStore.getState().moveSidebarSection('bots', 'up')
    // «teams» non stava nell'ordine salvato e torna al suo posto di oggi: in cima
    expect(callsOf('settingsSet').at(-1)!.args).toEqual(['sidebar.sectionOrder', ['teams', 'bots', 's:Lavoro']])
    fakeApiCalls.length = 0
    // ora «teams» è il primo e «Lavoro» l'ultima: ai bordi non si scrive niente
    await useStore.getState().moveSidebarSection('teams', 'up')
    await useStore.getState().moveSidebarSection('s:Lavoro', 'down')
    expect(callsOf('settingsSet')).toEqual([])
  })
})

describe('lo store: i bot fra le sezioni (stato ottimista)', () => {
  const stato = (patch: Record<string, unknown> = {}): void => {
    setStoreStateForRender(useStore, {
      agents: [agent('main', 'Bot'), agent('b1', 'Ricerche'), agent('b2', 'Newsletter', { section: 'Lavoro' }), agent('b3', 'Fatture', { section: 'Lavoro' })],
      groups: [], mainAgentId: 'main', sidebarPins: null, sidebarSectionOrder: null,
      ...patch
    })
  }
  const sezioni = (): Record<string, string> => Object.fromEntries(useStore.getState().agents.map((a) => [a.id, a.section ?? '']))

  it('moveAgentToSection: la vista cambia subito; se il daemon rifiuta, la sezione torna com\'era', async () => {
    stato()
    const p = useStore.getState().moveAgentToSection('b1', 'Lavoro')
    expect(sezioni().b1).toBe('Lavoro')
    await p
    expect(callsOf('updateAgent').map((c) => c.args)).toEqual([['b1', { section: 'Lavoro' }]])
    stubApiMethod('updateAgent', () => Promise.reject(new Error('no')))
    await useStore.getState().moveAgentToSection('b1', '')
    expect(sezioni().b1).toBe('Lavoro')
  })

  it('createSectionAndMove: la sezione nasce dal primo bot che ci entra', async () => {
    stato()
    await useStore.getState().createSectionAndMove('b1', 'Clienti')
    expect(sezioni().b1).toBe('Clienti')
    // il nome si ripulisce; vuoto non si salva
    await useStore.getState().createSectionAndMove('b2', '   ')
    expect(sezioni().b2).toBe('Lavoro')
  })

  it('renameSection: cambia section ai bot della sezione, la chiave dell\'ordine e l\'apertura in localStorage', async () => {
    lsStore.set('sandbot:sidebar.sectionOpen.group.section.Lavoro', '0')
    lsStore.set('sandbot:sidebar.sectionOpen.section.Lavoro', '1')
    stato({ sidebarSectionOrder: ['bots', 's:Lavoro'] })
    await useStore.getState().renameSection('Lavoro', 'Ufficio')
    expect(sezioni()).toEqual({ main: '', b1: '', b2: 'Ufficio', b3: 'Ufficio' })
    expect(callsOf('updateAgent').map((c) => c.args)).toEqual([['b2', { section: 'Ufficio' }], ['b3', { section: 'Ufficio' }]])
    expect(callsOf('settingsSet').map((c) => c.args)).toEqual([['sidebar.sectionOrder', ['bots', 's:Ufficio']]])
    expect(lsStore.get('sandbot:sidebar.sectionOpen.group.section.Ufficio')).toBe('0')
    expect(lsStore.get('sandbot:sidebar.sectionOpen.section.Ufficio')).toBe('1')
    expect(lsStore.has('sandbot:sidebar.sectionOpen.group.section.Lavoro')).toBe(false)
  })

  it('renameSection verso un nome che ESISTE: le due sezioni si uniscono, e nell\'ordine vince il posto di quella che resta', async () => {
    stato({ agents: [agent('main', 'Bot'), agent('b1', 'Ricerche'), agent('b2', 'Newsletter', { section: 'Lavoro' }), agent('b3', 'Fatture', { section: 'Lavoro' }), agent('b4', 'Casa', { section: 'Casa' })], sidebarSectionOrder: ['bots', 's:Lavoro', 's:Casa'] })
    await useStore.getState().renameSection('Lavoro', 'Casa')
    expect(sezioni()).toEqual({ main: '', b1: '', b2: 'Casa', b3: 'Casa', b4: 'Casa' })
    expect(callsOf('settingsSet').map((c) => c.args)).toEqual([['sidebar.sectionOrder', ['bots', 's:Casa']]])
  })

  it('renameSection senza un ordine scritto non ne scrive uno: vale ancora l\'ordine di oggi', async () => {
    stato()
    await useStore.getState().renameSection('Lavoro', 'Ufficio')
    expect(callsOf('settingsSet')).toEqual([])
  })

  it('dissolveSection: i bot tornano in «Bot» e la chiave esce dall\'ordine; nessun bot si elimina', async () => {
    stato({ sidebarSectionOrder: ['bots', 's:Lavoro'] })
    await useStore.getState().dissolveSection('Lavoro')
    expect(sezioni()).toEqual({ main: '', b1: '', b2: '', b3: '' })
    expect(callsOf('updateAgent').map((c) => c.args)).toEqual([['b2', { section: '' }], ['b3', { section: '' }]])
    expect(callsOf('settingsSet').map((c) => c.args)).toEqual([['sidebar.sectionOrder', ['bots']]])
    expect(callsOf('deleteAgent')).toEqual([])
  })

  it('applySidebarDrop (BO3): riordina Fissati, sezioni, sposta bot, toglie+sposta insieme, e ripristina se il salvataggio fallisce', async () => {
    stato({ sidebarPins: ['a:main', 'a:b2'], sidebarSectionOrder: ['bots', 's:Lavoro'] })
    // riordino Fissati (ottimista)
    const p1 = useStore.getState().applySidebarDrop({ type: 'pins', pins: ['a:b2', 'a:main'] })
    expect(useStore.getState().sidebarPins).toEqual(['a:b2', 'a:main'])
    await p1
    expect(callsOf('settingsSet').at(-1)!.args).toEqual(['sidebar.pins', ['a:b2', 'a:main']])
    // riordino invariato: nessuna scrittura inutile
    fakeApiCalls.length = 0
    await useStore.getState().applySidebarDrop({ type: 'pins', pins: ['a:b2', 'a:main'] })
    expect(callsOf('settingsSet')).toEqual([])
    // riordino sezioni
    await useStore.getState().applySidebarDrop({ type: 'sections', order: ['s:Lavoro', 'bots'] })
    expect(callsOf('settingsSet').at(-1)!.args).toEqual(['sidebar.sectionOrder', ['s:Lavoro', 'bots']])
    // bot su sezione
    await useStore.getState().applySidebarDrop({ type: 'section', agentId: 'b1', section: 'Lavoro' })
    expect(sezioni().b1).toBe('Lavoro')
    expect(callsOf('updateAgent').at(-1)!.args).toEqual(['b1', { section: 'Lavoro' }])
    // fissato su sezione diversa: toglie dai fissati e cambia section insieme
    await useStore.getState().applySidebarDrop({ type: 'pins', pins: ['a:main'], section: { agentId: 'b2', section: '' } })
    expect(useStore.getState().sidebarPins).toEqual(['a:main'])
    expect(sezioni().b2).toBe('')
    // errore del daemon: la vista torna allo stato salvato
    stubApiMethod('settingsSet', () => Promise.reject(new Error('daemon giù')))
    await useStore.getState().applySidebarDrop({ type: 'pins', pins: ['a:main', 'a:b1'] })
    expect(useStore.getState().sidebarPins).toEqual(['a:main'])
  })
})

describe('BO3: sidebarDropVisual — linea 2 px, sfondo sull\'intestazione, cursore rifiuto', () => {
  const main = { kind: 'agent' as const, id: 'main', pinned: true, section: '' }
  const pinB = { kind: 'agent' as const, id: 'b2', pinned: true, section: 'Lavoro' }
  const botA = { kind: 'agent' as const, id: 'b1', pinned: false, section: '' }
  const botL = { kind: 'agent' as const, id: 'b3', pinned: false, section: 'Lavoro' }
  const team = { kind: 'group' as const, id: 1, pinned: false }
  const hTeams = { kind: 'section' as const, key: 'teams' }
  const hBots = { kind: 'section' as const, key: 'bots' }
  const hLav = { kind: 'section' as const, key: 's:Lavoro' }
  const hPins = { kind: 'pins' as const }
  const state = { pins: ['a:main', 'a:b2'], sectionOrder: ['teams', 'bots', 's:Lavoro'] }
  const vis = (elem: Parameters<typeof sidebarDropVisual>[0], dragged: Parameters<typeof resolveSidebarDrop>[0]['dragged'], target: Parameters<typeof resolveSidebarDrop>[0]['target'], side: 'before' | 'after' = 'before') =>
    sidebarDropVisual(elem, { dragged, target, side, effect: resolveSidebarDrop({ dragged, target, side }, state) })

  it('fissato su fissato e non fissato su fissato: linea 2 px prima/dopo la riga bersaglio', () => {
    expect(vis(main, pinB, main, 'before')).toEqual({ line: 'before', head: false, denied: false })
    expect(vis(pinB, pinB, main, 'before')).toEqual({ line: null, head: false, denied: false })
    expect(vis(pinB, botA, pinB, 'after')).toEqual({ line: 'after', head: false, denied: false })
  })

  it('non fissato sull\'intestazione Fissati: sfondo attenuato sui Fissati; fissato su Fissati: rifiuto', () => {
    expect(vis(hPins, botA, hPins)).toEqual({ line: null, head: true, denied: false })
    expect(vis(hPins, pinB, hPins)).toEqual({ line: null, head: false, denied: true })
  })

  it('intestazione su intestazione: linea 2 px prima/dopo l\'intestazione bersaglio', () => {
    expect(vis(hTeams, hLav, hTeams, 'before')).toEqual({ line: 'before', head: false, denied: false })
    expect(vis(hLav, hLav, hTeams, 'before')).toEqual({ line: null, head: false, denied: false })
  })

  it('bot su un\'altra sezione (intestazione o sua riga): sfondo attenuato sull\'intestazione bersaglio', () => {
    expect(vis(hLav, botA, hLav)).toEqual({ line: null, head: true, denied: false })
    expect(vis(hLav, botA, botL)).toEqual({ line: null, head: true, denied: false })
    expect(vis(botL, botA, botL)).toEqual({ line: null, head: false, denied: false })
    // fissato trascinato su «Bot»: sfondo su «Bot»
    expect(vis(hBots, pinB, hBots)).toEqual({ line: null, head: true, denied: false })
  })

  it('rifiuti (squadra su sezione bot, bot sulla sua sezione, intestazione su riga): niente linea né sfondo, denied = true', () => {
    expect(vis(hLav, team, hLav)).toEqual({ line: null, head: false, denied: true })
    expect(vis(botL, team, botL)).toEqual({ line: null, head: false, denied: true })
    expect(vis(hLav, botL, hLav)).toEqual({ line: null, head: false, denied: true })
    expect(vis(botA, hLav, botA)).toEqual({ line: null, head: false, denied: true })
    // su se stesso: niente denied
    expect(vis(botA, botA, botA)).toEqual({ line: null, head: false, denied: false })
    expect(dropTargetId(hLav)).toBe('sec:s:Lavoro')
  })
})
