// Fase barra-ritocchi, tappa 1 — BR2, BR3, BR4 (il piè di pagina) e BR6,
// sul render VERO della barra (statico, come le altre guardie della barra) e
// con gli handler VERI catturati dal runtime JSX (come k3-click-team):
//   - BR2: niente «+» accanto a «Team»; «Nuovo» in cima resta l'unico modo;
//   - BR3: i titoli di gruppo sono bottoni — clic → la sezione si chiude
//     (aria-expanded=false) e si riapre; lo stato resta ricaricando; chi
//     aspetta te dentro una sezione chiusa si conta sul titolo;
//   - BR4: in fondo l'UTENTE — il cerchio con l'iniziale e il nome, una riga;
//     niente modello, niente nome del bot; in rotaia il cerchio con l'iniziale;
//   - BR6: il tempo e il «⋯» nella stessa cella, a destra: al passaggio del
//     mouse, col fuoco e a menu aperto il tempo si nasconde e il «⋯» compare,
//     senza margini negativi; il segno di stato resta, fuori dalla coda.
import './render-helper-install'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { cloneElement, createElement, type ReactElement } from 'react'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { i18n } from '@lingui/core'
import { renderHtml, setStoreStateForRender, parseHtml, findAll, textOf, hasAncestor, dialogPassThroughMock, type HtmlNode } from './render-helper'
import { stubApiMethod, callsOf } from './render-helper-install'
import { itCatalogEntries } from './po-helper'
import { stringsOf } from './design-scan'
import type { Agent, GroupInfo } from '../../../shared/types'

vi.mock('../components/ui/dialog', () => dialogPassThroughMock())
// il menu si rende PASSANTE: così il «⋯» di ogni riga e il trigger dell'account
// stanno nell'HTML statico (col `<button>` che Radix crea al suo posto)
vi.mock('../components/ui/dropdown-menu', () => {
  const pass = (tag: string) => ({ children, ...rest }: { children?: unknown } & Record<string, unknown>) =>
    createElement('div', { 'data-mock': tag, ...rest }, children as never)
  return {
    DropdownMenu: pass('dropdown'),
    DropdownMenuTrigger: pass('dropdown-trigger'),
    DropdownMenuContent: pass('dropdown-content'),
    DropdownMenuItem: pass('dropdown-item'),
    DropdownMenuSeparator: pass('dropdown-sep'),
    DropdownMenuSub: pass('dropdown-sub'),
    DropdownMenuSubTrigger: pass('dropdown-sub-trigger'),
    DropdownMenuSubContent: pass('dropdown-sub-content'),
    DropdownMenuRadioGroup: pass('dropdown-radio-group'),
    DropdownMenuRadioItem: pass('dropdown-radio-item')
  }
})

// il localStorage finto (lo stato dei gruppi si salva lì, come teamOpen): il
// codice usa l'identificatore GLOBALE localStorage, non window.localStorage
const lsStore = new Map<string, string>()
;(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => lsStore.get(k) ?? null,
  setItem: (k: string, v: string) => { lsStore.set(k, v) },
  removeItem: (k: string) => { lsStore.delete(k) }
}

/** Gli elementi JSX del render, con gli handler veri. */
type El = { type: unknown; props: Record<string, unknown> }
const capture = { els: [] as El[] }
vi.mock('react/jsx-dev-runtime', async (orig) => {
  const m = (await orig()) as Record<string, (...a: unknown[]) => unknown>
  return {
    ...m,
    jsxDEV: (type: unknown, props: Record<string, unknown>, ...rest: unknown[]) => {
      capture.els.push({ type, props })
      return m.jsxDEV!(type, props, ...rest)
    }
  }
})

i18n.load('it', itCatalogEntries())
i18n.activate('it')

const { Sidebar, loadAccountName, readAccountName, accountInitial, groupIsShown } = await import('../components/Sidebar')
const { useStore } = await import('../store')

const SRC_SIDEBAR = readFileSync(fileURLToPath(new URL('../components/Sidebar.tsx', import.meta.url)), 'utf8')
/** Le stringhe del sorgente, lette dall'AST: i commenti NON ci sono (come legge la guardia di DS6). */
const STRINGS_SIDEBAR = stringsOf(SRC_SIDEBAR)

const agent = (id: string, name: string, over: Partial<Agent> = {}): Agent => ({
  id, name, description: '', providerId: null, model: null, status: 'idle', unread: 0,
  createdAt: 1, createdBy: null, section: null, parentId: null, avatar: null, ...over
})
const group = (id: number, name: string, members: GroupInfo['members'], coordinatorId: string, lastMessageAt: number | null): GroupInfo => ({
  id, name, description: '', createdBy: 'u', coordinatorId, members, createdAt: 1, lastMessageAt, autonomy: 'box'
})

const NOW = 3_600_000
const layoutFull = { sidebar: 'full' as const, sidebarWidth: 264, panel: 'hidden' as const, panelWidth: 0 }
const layoutRail = { sidebar: 'rail' as const, sidebarWidth: 76, panel: 'hidden' as const, panelWidth: 0 }

/**
 * Una barra con un po' di tutto: il principale «Bot» (col modello OLLAMA
 * «modello-finto»: è quello che il piè di pagina NON deve più mostrare), un
 * bot che aspetta te («Ricerche»), un bot fermo col tempo («Scrittura»),
 * una squadra con due membri, un bot in una sezione («Editoria»).
 */
function renderSidebar(layout: typeof layoutFull | typeof layoutRail = layoutFull, patch: Record<string, unknown> = {}): ReturnType<typeof parseHtml> {
  capture.els.length = 0
  setStoreStateForRender(useStore, {
    onboarding: { needed: false, state: null, sequence: ['chat'], modelReady: true, guideOpen: false },
    agents: [
      agent('main', 'Bot', { providerId: 'ollama', model: 'modello-finto' }),
      agent('b1', 'Ricerche', { status: 'paused-for-approval' }),
      agent('b2', 'Scrittura'),
      agent('b3', 'Newsletter', { section: 'Editoria' })
    ],
    groups: [
      group(1, 'Weekend Torino', [
        { agentId: 'main', name: 'Bot', coordinator: true },
        { agentId: 'b2', name: 'Scrittura', coordinator: false }
      ], 'main', NOW - 2 * 60_000)
    ],
    providers: [{ id: 'ollama', name: 'Ollama', kind: 'ollama', baseUrl: '', apiKey: '', enabled: true, hasKey: false }],
    mainModel: { providerId: 'ollama', model: 'modello-finto', thinking: null },
    mainAgentId: 'main', activeId: 'main', openGroupId: null,
    previews: {}, turnEnds: {}, lastSendAt: { b2: NOW - 60_000, b3: NOW - 3_600_000 }, typingAgentId: null, lastDeltaAt: {}, nowTick: NOW,
    approvalsAll: [], approvalsBotCount: {}, groupPendingCount: {},
    activityOpen: false, openLibraryId: null, approvalsOpen: false, pluginOpen: false,
    subagents: [], activity: {}, windowWidth: 1400, sidebarArchivedOpen: false, removedUndo: null,
    ...patch
  })
  return parseHtml(renderHtml(createElement(Sidebar, { layout })))
}

const cls = (n: HtmlNode): string[] => (n.attrs.class ?? '').split(/\s+/).filter(Boolean)
const has = (n: HtmlNode, c: string): boolean => cls(n).includes(c)
const byTestid = (tree: ReturnType<typeof parseHtml>, testid: string): HtmlNode[] =>
  findAll(tree, (n) => n.attrs['data-testid'] === testid)
const byText = (tree: ReturnType<typeof parseHtml>, text: string): HtmlNode[] =>
  findAll(tree, (n) => n.tag === 'button' && textOf(n) === text)
/** I nomi delle righe (il bottone del nome porta il suggerimento `title`): le voci fisse, i bot, i membri, le squadre. */
const rowNames = (tree: ReturnType<typeof parseHtml>): string[] =>
  findAll(tree, (n) => n.tag === 'button' && typeof n.attrs.title === 'string' && textOf(n) !== '').map((b) => textOf(b))
/** Il primo antenato che soddisfa la condizione (il «⋯» sta in un involucro del menu finto: la sua cella è l'antenato con `group/tail`). */
function ancestorOf(node: HtmlNode, pred: (a: HtmlNode) => boolean): HtmlNode | null {
  let cur = node.parent
  while (cur) {
    if (pred(cur)) return cur
    cur = cur.parent
  }
  return null
}
/** L'elemento JSX catturato: un `<button>` con quel testid. */
const capturedButton = (testid: string): El | undefined =>
  capture.els.find((e) => e.type === 'button' && e.props['data-testid'] === testid)

const GROUP_BOTS = 'sandbot:sidebar.sectionOpen.group.bots'
const GROUP_TEAMS = 'sandbot:sidebar.sectionOpen.group.teams'

beforeEach(() => {
  lsStore.clear()
  // i membri della squadra APERTI (come li lascia chi li ha aperti): la riga del membro c'è
  lsStore.set('sandbot:sidebar.teamOpen.1', '1')
})

describe('BR2 — niente «+» accanto a «Team»', () => {
  it('nella barra con almeno un team nessun bottone «Nuovo bot»; «Nuovo» in cima c’è', () => {
    const tree = renderSidebar()
    expect(rowNames(tree)).toContain('Weekend Torino')
    expect(findAll(tree, (n) => n.tag === 'button' && n.attrs['aria-label'] === 'Nuovo bot')).toEqual([])
    const nuovo = byText(tree, 'Nuovo')
    expect(nuovo).toHaveLength(1)
    expect(nuovo[0]!.attrs['aria-label']).toBe('Nuovo')
  })

  it('il Title resta capace di un’azione (l’API non si rompe), ma «Team» non gliene passa nessuna', () => {
    expect(SRC_SIDEBAR).toMatch(/action\?: React\.ReactNode/)
    expect(SRC_SIDEBAR).toMatch(/\{action\}/)
    expect(SRC_SIDEBAR).not.toMatch(/t`Nuovo bot`/)
  })
})

describe('BR3 — «Team» e «Bot» si chiudono e si riaprono dal titolo', () => {
  it('i titoli di gruppo sono BOTTONI con la freccia e aria-expanded, aperti di base (invio e spazio li porta il bottone vero)', () => {
    const tree = renderSidebar()
    for (const [testid, nome] of [['sidebar-section-teams', 'Team'], ['sidebar-section-bots', 'Bot'], ['sidebar-section', 'Editoria']] as const) {
      const [title] = byTestid(tree, testid)
      expect(title, testid).toBeTruthy()
      expect(title!.tag, `${testid}: un bottone`).toBe('button')
      expect(title!.attrs['aria-expanded'], `${testid}: aperto di base`).toBe('true')
      expect(title!.attrs.disabled, `${testid}: mai disabilitato`).toBeUndefined()
      // la freccia (ruotata da aperto) e il nome: «Team», «Bot», il nome della sezione
      const svg = findAll(title!, (n) => n.tag === 'svg')[0]
      expect(svg, `${testid}: la freccia`).toBeTruthy()
      expect(has(svg!, 'size-4')).toBe(true)
      // tappa 3 (R2 della fase linguaggio-ritocchi): il nome accessibile dice che è una
      // SEZIONE («Sezione Bot»), così non si confonde con la riga del bot «Bot»
      expect(title!.attrs['aria-label'], `${testid}: il nome accessibile dice che è una sezione`).toBe(`Sezione ${nome}`)
    }
    expect(textOf(byTestid(tree, 'sidebar-section-teams')[0])).toBe('Team')
    expect(textOf(byTestid(tree, 'sidebar-section-bots')[0])).toBe('Bot')
    expect(textOf(byTestid(tree, 'sidebar-section')[0])).toBe('Editoria')
    // aperti: le righe ci sono tutte
    expect(rowNames(tree)).toEqual(expect.arrayContaining(['Weekend Torino', 'Ricerche', 'Scrittura', 'Newsletter']))
  })

  it('clic sul titolo «Bot» → le righe dei bot spariscono e aria-expanded=false; secondo clic → tornano', () => {
    renderSidebar()
    const click = (): ReturnType<typeof parseHtml> => {
      const btn = capturedButton('sidebar-section-bots')
      expect(btn).toBeTruthy()
      ;(btn!.props.onClick as () => void)()
      return renderSidebar()
    }
    // le righe dei bot SENZA sezione («Ricerche») spariscono…
    const chiusa = click()
    expect(byTestid(chiusa, 'sidebar-section-bots')[0]!.attrs['aria-expanded']).toBe('false')
    expect(rowNames(chiusa)).not.toContain('Ricerche')
    expect(findAll(chiusa, (n) => n.attrs['data-testid'] === 'row-more' && n.attrs['data-agent'] === 'b1')).toEqual([])
    expect(lsStore.get(GROUP_BOTS)).toBe('0')
    // …ma il titolo resta, e con lui la squadra e la sezione dei bot (ognuno un gruppo suo)
    expect(rowNames(chiusa)).toEqual(expect.arrayContaining(['Weekend Torino', 'Newsletter']))
    // il secondo clic le riporta
    const aperta = click()
    expect(byTestid(aperta, 'sidebar-section-bots')[0]!.attrs['aria-expanded']).toBe('true')
    expect(rowNames(aperta)).toContain('Ricerche')
    expect(lsStore.get(GROUP_BOTS)).toBe('1')
  })

  it('clic sul titolo «Team» → la squadra (e i suoi membri) sparisce; lo stato si salva come gli altri della barra', () => {
    renderSidebar()
    const btn = capturedButton('sidebar-section-teams')
    ;(btn!.props.onClick as () => void)()
    const chiusa = renderSidebar()
    expect(rowNames(chiusa)).not.toContain('Weekend Torino')
    expect(byTestid(chiusa, 'sidebar-section-teams')[0]!.attrs['aria-expanded']).toBe('false')
    expect(lsStore.get(GROUP_TEAMS)).toBe('0')
  })

  it('ricaricando la barra lo stato resta: chiuso resta chiuso, aperto resta aperto', () => {
    lsStore.set(GROUP_BOTS, '0')
    lsStore.set(GROUP_TEAMS, '1')
    const tree = renderSidebar()
    expect(byTestid(tree, 'sidebar-section-bots')[0]!.attrs['aria-expanded']).toBe('false')
    expect(rowNames(tree)).not.toContain('Ricerche')
    expect(byTestid(tree, 'sidebar-section-teams')[0]!.attrs['aria-expanded']).toBe('true')
    expect(rowNames(tree)).toContain('Weekend Torino')
  })

  it('sezione chiusa con un bot che aspetta te → il conteggio è sul titolo (il COUNT di oggi); aperta non c’è: lo dicono le righe', () => {
    lsStore.set(GROUP_BOTS, '0')
    const chiusa = renderSidebar()
    const title = byTestid(chiusa, 'sidebar-section-bots')[0]!
    const count = findAll(title, (n) => n.tag === 'span' && textOf(n) === '1')[0]
    expect(count, 'il conteggio sul titolo').toBeTruthy()
    expect(count!.attrs['aria-label']).toBe('1 ti aspettano')
    expect(has(count!, 'text-waiting')).toBe(true)
    expect(has(count!, 'tabular-nums')).toBe(true)
    expect(textOf(title)).toBe('Bot1')
    // aperta: niente conteggio sul titolo — il segno sta sulla riga di «Ricerche»
    lsStore.delete(GROUP_BOTS)
    const aperta = renderSidebar()
    const open = byTestid(aperta, 'sidebar-section-bots')[0]!
    expect(textOf(open)).toBe('Bot')
    expect(findAll(open, (n) => has(n, 'text-waiting'))).toEqual([])
    // e il conteggio sul titolo non si perde nemmeno con più bot in attesa
    lsStore.set(GROUP_BOTS, '0')
    const due = renderSidebar(layoutFull, {
      agents: [
        agent('main', 'Bot'), agent('b1', 'Ricerche', { status: 'paused-for-approval' }),
        agent('b2', 'Scrittura'), agent('b4', 'Corriere', { status: 'paused-for-approval' })
      ]
    })
    expect(textOf(byTestid(due, 'sidebar-section-bots')[0])).toBe('Bot2')
  })

  it('la squadra che aspetta te conta anche lei sul titolo «Team» chiuso', () => {
    lsStore.set(GROUP_TEAMS, '0')
    const chiusa = renderSidebar(layoutFull, {
      groups: [group(1, 'Weekend Torino', [
        { agentId: 'main', name: 'Bot', coordinator: true },
        { agentId: 'b1', name: 'Ricerche', coordinator: false }
      ], 'main', NOW - 2 * 60_000)]
    })
    const title = byTestid(chiusa, 'sidebar-section-teams')[0]!
    expect(textOf(title)).toBe('Team1')
    expect(findAll(title, (n) => n.attrs['aria-label'] === '1 ti aspettano')).toHaveLength(1)
  })

  it('con una ricerca in corso un gruppo chiuso si mostra aperto (un risultato che non si vede non è un risultato); lo stato salvato non cambia', () => {
    expect(groupIsShown({ searching: true, toggled: false, saved: '0' })).toBe(true)
    expect(groupIsShown({ searching: false, toggled: undefined, saved: '0' })).toBe(false)
    expect(groupIsShown({ searching: false, toggled: undefined, saved: '1' })).toBe(true)
    expect(groupIsShown({ searching: false, toggled: undefined, saved: null })).toBe(true)
    expect(groupIsShown({ searching: false, toggled: true, saved: '0' })).toBe(true)
  })

  it('il bottone del titolo dice di essere una SEZIONE («Sezione Bot», «Sezione Team»): il testo resta «Bot», e nella barra nessun bottone si chiama come un altro', () => {
    // tappa 3 (R2 della fase linguaggio-ritocchi): il controllo dei duplicati della galleria
    // vedeva «Bot» ×2 — il titolo della sezione e la riga del bot principale
    const tree = renderSidebar()
    expect(textOf(byTestid(tree, 'sidebar-section-bots')[0]!)).toBe('Bot')
    expect(byTestid(tree, 'sidebar-section-bots')[0]!.attrs['aria-label']).toBe('Sezione Bot')
    expect(byTestid(tree, 'sidebar-section-teams')[0]!.attrs['aria-label']).toBe('Sezione Team')
    expect(byTestid(tree, 'sidebar-section')[0]!.attrs['aria-label']).toBe('Sezione Editoria')
    const aside = findAll(tree, (n) => n.tag === 'aside')[0]!
    // il nome come lo calcola il controllo dei duplicati della galleria (CONTROLLO_DOPPIONI): aria-label, altrimenti title, altrimenti il testo
    const nomeAccessibile = (b: HtmlNode): string => String(b.attrs['aria-label'] ?? b.attrs.title ?? textOf(b)).trim()
    const nomi = findAll(aside, (n) => n.tag === 'button').map(nomeAccessibile)
    expect(nomi.length).toBeGreaterThanOrEqual(10)
    // i tre titoli si chiamano «Sezione …» e NESSUN altro bottone della barra porta il loro nome
    for (const titolo of ['Sezione Team', 'Sezione Bot', 'Sezione Editoria']) expect(nomi.filter((n) => n === titolo), titolo).toHaveLength(1)
    expect(nomi.filter((n) => n.startsWith('Sezione ')).length).toBe(3)
    // (i «⋯» delle righe qui contano tutti, nascosti come sono: a duplicati = 0 pensa la galleria, che non vede l'invisibile)
    // a sezione CHIUSA con chi aspetta te il nome accessibile non perde il conteggio
    lsStore.set(GROUP_BOTS, '0')
    expect(byTestid(renderSidebar(), 'sidebar-section-bots')[0]!.attrs['aria-label']).toBe('Sezione Bot, 1 ti aspettano')
    lsStore.delete(GROUP_BOTS)
  })

  it('la rotaia non cambia: niente titoli di gruppo, le voci e l’account ci sono', () => {
    const tree = renderSidebar(layoutRail)
    expect(byTestid(tree, 'sidebar-section-teams')).toEqual([])
    expect(byTestid(tree, 'sidebar-section-bots')).toEqual([])
    expect(byTestid(tree, 'sidebar-section')).toEqual([])
    expect(byTestid(tree, 'account-menu-trigger')).toHaveLength(1)
    expect(byTestid(tree, 'rail-bot-circle').length).toBeGreaterThan(0)
  })
})

describe('BR4 — in fondo l’UTENTE, senza il modello', () => {
  it('prima che il nome arrivi (o se non si è potuto leggere): il cerchio vuoto, nessun modello, nessun nome del bot; il menu si chiama «Account»', () => {
    expect(readAccountName()).toBe('')
    const tree = renderSidebar()
    const [trigger] = byTestid(tree, 'account-menu-trigger')
    expect(textOf(trigger!)).toBe('·')
    expect(trigger!.attrs['aria-label']).toBe('Account')
    for (const vietato of ['ollama', 'modello-finto', 'nessun modello', 'nessun bot']) expect(textOf(trigger!), vietato).not.toContain(vietato)
  })

  it('il menu resta quello di oggi: Impostazioni e Tema (Sistema, Chiaro, Scuro)', () => {
    const tree = renderSidebar()
    // il menu dell'ACCOUNT è quello in fondo (prima vengono i menu delle righe)
    const menu = findAll(tree, (n) => n.attrs['data-mock'] === 'dropdown-content').filter((c) => textOf(c).includes('Impostazioni'))
    expect(menu).toHaveLength(1)
    const contenuto = menu[0]!
    expect(findAll(contenuto, (n) => n.attrs['data-mock'] === 'dropdown-item').map(textOf)).toEqual(['Impostazioni'])
    expect(findAll(contenuto, (n) => n.attrs['data-mock'] === 'dropdown-sub-trigger').map(textOf)).toEqual(['Tema'])
    expect(findAll(contenuto, (n) => n.attrs['data-mock'] === 'dropdown-radio-item').map(textOf)).toEqual(['Sistema', 'Chiaro', 'Scuro'])
  })

  it('col nome dal main: il cerchio con l’INIZIALE e il nome, una riga sola; niente «ollama», niente il modello finto, niente il nome del bot', async () => {
    stubApiMethod('accountName', () => ({ name: 'Fabio Finto' }))
    expect(await loadAccountName()).toBe('Fabio Finto')
    expect(readAccountName()).toBe('Fabio Finto')
    const tree = renderSidebar()
    const [trigger] = byTestid(tree, 'account-menu-trigger')
    const text = textOf(trigger!)
    expect(text).toContain('Fabio Finto')
    expect(text).toBe('FFabio Finto')
    expect(trigger!.attrs['aria-label'], 'il nome accessibile è quello dell’utente, senza l’iniziale').toBe('Fabio Finto')
    for (const vietato of ['ollama', 'Ollama', 'modello-finto', 'nessun modello', 'nessun bot']) expect(text, vietato).not.toContain(vietato)
    // una riga sola: il cerchio (aria-hidden) e il nome
    const cerchio = findAll(trigger!, (n) => has(n, 'rounded-full'))[0]!
    expect(cerchio.attrs['aria-hidden']).toBe('true')
    expect(textOf(cerchio)).toBe('F')
    expect(trigger!.children.map((c) => c.tag), 'il cerchio e il nome: due pezzi, niente di più').toEqual(['span', 'span'])
    // una lettura sola: il main si chiede una volta, anche render dopo render
    const prima = callsOf('accountName').length
    renderSidebar()
    renderSidebar()
    await loadAccountName()
    expect(callsOf('accountName').length).toBe(prima)
  })

  it('l’iniziale è la prima LETTERA del nome (non il primo byte), maiuscola; vuota senza nome', () => {
    expect(accountInitial('Fabio Finto')).toBe('F')
    expect(accountInitial('  fabio')).toBe('F')
    expect(accountInitial('Élodie Finta')).toBe('É')
    expect(accountInitial('élodie')).toBe('É')
    expect(accountInitial('三浦 太郎')).toBe('三')
    expect(accountInitial('')).toBe('')
    expect(accountInitial('   ')).toBe('')
  })

  it('in rotaia: il cerchio con l’iniziale dell’utente (il trigger tiene il suo testid: le sonde e la galleria lo aprono da lì)', () => {
    const tree = renderSidebar(layoutRail)
    const [trigger] = byTestid(tree, 'account-menu-trigger')
    expect(trigger).toBeTruthy()
    expect(textOf(trigger!)).toBe('F')
  })
})

describe('BR6 — il tempo e il «⋯» nello stesso posto, a destra', () => {
  /** Il «⋯» di una riga (per data-agent / data-group) e la sua cella. */
  const more = (tree: ReturnType<typeof parseHtml>, attr: string, value: string): HtmlNode =>
    byTestid(tree, 'row-more').filter((n) => n.attrs[attr] === value)[0]!
  const timeIn = (cell: HtmlNode): HtmlNode[] => findAll(cell, (n) => n.attrs['data-testid'] === 'row-time')
  const cellOf = (m: HtmlNode): HtmlNode => ancestorOf(m, (a) => has(a, 'group/tail'))!

  it('i due nello STESSO contenitore: la cella della coda, una griglia con entrambi nella stessa casella', () => {
    const tree = renderSidebar()
    // il membro «Scrittura», il bot «Newsletter» e la squadra hanno un tempo
    for (const [attr, value] of [['data-agent', 'b2'], ['data-agent', 'b3'], ['data-group', '1']] as const) {
      const m = more(tree, attr, value)
      const cell = cellOf(m)
      for (const c of ['grid', 'place-items-center']) expect(has(cell, c), `${value}: la cella: ${c}`).toBe(true)
      const [time] = timeIn(cell)
      expect(time, `${value}: il tempo nella cella del «⋯»`).toBeTruthy()
      // il tempo sta nella casella per mezzo del suo involucro (è quello che a menu aperto si nasconde)
      expect(has(time!.parent!, 'col-start-1') && has(time!.parent!, 'row-start-1'), `${value}: il tempo nella casella`).toBe(true)
      expect(has(m, 'col-start-1') && has(m, 'row-start-1'), `${value}: il «⋯» nella stessa casella`).toBe(true)
      expect(has(m, 'size-control-sm'), `${value}: il «⋯» occupa 32 per 32`).toBe(true)
    }
    // la riga che aspetta te non ha il tempo (c'è il segno) e il suo «⋯» ha la cella vuota accanto
    const cell = cellOf(more(tree, 'data-agent', 'b1'))
    expect(timeIn(cell)).toEqual([])
  })

  it('senza passaggio del mouse: il tempo, e niente «⋯» (trasparente, ma al suo posto)', () => {
    const tree = renderSidebar()
    // (i conteggi: senza, un ciclo su nulla passerebbe da solo)
    expect(byTestid(tree, 'row-more').length).toBeGreaterThanOrEqual(3)
    expect(byTestid(tree, 'row-time').length).toBeGreaterThanOrEqual(3)
    for (const m of byTestid(tree, 'row-more')) {
      expect(has(m, 'opacity-0'), 'il «⋯» non si vede').toBe(true)
      expect(has(m, 'opacity-100'), 'il «⋯» non è acceso').toBe(false)
    }
    for (const t of byTestid(tree, 'row-time')) {
      expect(has(t, 'invisible'), 'il tempo si vede').toBe(false)
      expect(has(t.parent!, 'invisible'), 'il tempo si vede').toBe(false)
    }
  })

  it('al passaggio del mouse e col fuoco sulla coda il tempo si NASCONDE e il «⋯» COMPARE — senza spostare il nome (invisibile, non rimosso)', () => {
    const tree = renderSidebar()
    expect(byTestid(tree, 'row-time').length).toBeGreaterThanOrEqual(3)
    expect(byTestid(tree, 'row-more').length).toBeGreaterThanOrEqual(3)
    for (const t of byTestid(tree, 'row-time')) {
      expect(has(t, 'group-hover:invisible'), 'sotto il puntatore il tempo sparisce').toBe(true)
      expect(has(t, 'group-focus-within/tail:invisible'), 'col fuoco sulla coda il tempo sparisce').toBe(true)
      expect(has(t, 'truncate'), 'il tempo non si tronca mai').toBe(false)
      // il gruppo del puntatore è la riga
      expect(hasAncestor(t, (a) => has(a, 'group') && has(a, 'h-row-nav'))).toBe(true)
      // il gruppo del fuoco è la cella: l'unico elemento a fuoco lì dentro è il «⋯»
      expect(has(t.parent!.parent!, 'group/tail')).toBe(true)
    }
    for (const m of byTestid(tree, 'row-more')) {
      expect(has(m, 'group-hover:opacity-100'), 'sotto il puntatore il «⋯» compare').toBe(true)
      expect(has(m, 'focus-visible:opacity-100'), 'da tastiera il «⋯» compare').toBe(true)
    }
  })

  it('a menu APERTO il tempo è nascosto e il «⋯» resta visibile', () => {
    renderSidebar()
    // la coda del bot «Scrittura», com'è uscita dal render: la si ri-rende col menu aperto
    const tail = capture.els.find((e) => e.props.agentId === 'b2' && e.props.open === false && 'time' in e.props)
    expect(tail, 'la coda della riga').toBeTruthy()
    const html = parseHtml(renderHtml(cloneElement(tail as unknown as ReactElement<{ open?: boolean }>, { open: true })))
    const m = more(html, 'data-agent', 'b2')
    expect(has(m, 'opacity-100'), 'il «⋯» resta').toBe(true)
    expect(has(m, 'opacity-0')).toBe(false)
    const [time] = timeIn(cellOf(m))
    expect(time, 'il tempo è ancora lì (la cella non cambia)').toBeTruthy()
    expect(has(time!.parent!, 'invisible'), 'ma nascosto').toBe(true)
  })

  it('niente margini negativi: i bottoni delle righe occupano ciò che disegnano e non sporgono sul tempo', () => {
    const tree = renderSidebar()
    const bottoni = [...byTestid(tree, 'row-more'), ...findAll(tree, (n) => n.tag === 'button' && /^Apri i membri di /.test(n.attrs['aria-label'] ?? ''))]
    expect(bottoni.length).toBeGreaterThanOrEqual(3)
    for (const b of bottoni) {
      expect(cls(b).filter((c) => /^-m[xy]?-/.test(c)), 'nessun margine negativo').toEqual([])
      expect(has(b, 'size-control-sm')).toBe(true)
      // nessun antenato della riga porta un margine negativo
      expect(hasAncestor(b, (a) => cls(a).some((c) => /^-m[xy]?-/.test(c)))).toBe(false)
    }
    // e nel sorgente nessuna classe di margine negativo (letta dall'AST: i commenti non contano)
    expect(STRINGS_SIDEBAR.filter((st) => /(^|\s)-m[xy]?-\d/.test(st))).toEqual([])
  })

  it('il segno di stato RESTA e non è coperto: sta nel corpo della riga, fuori dalla coda', () => {
    const tree = renderSidebar()
    const m = more(tree, 'data-agent', 'b1')
    const sign = findAll(tree, (n) => has(n, 'side-sign'))[0]!
    expect(sign).toBeTruthy()
    expect(has(sign, 'shrink-0')).toBe(true)
    expect(hasAncestor(sign, (a) => has(a, 'group/tail'))).toBe(false)
    // sta nel bottone del nome, accanto a cui viene la coda
    expect(hasAncestor(sign, (a) => a.tag === 'button' && has(a, 'h-row-nav'))).toBe(true)
    expect(hasAncestor(m, (a) => a.tag === 'button'), 'la coda è fuori dal bottone del nome').toBe(false)
  })

  it('il nome vince sul tempo (DS4): bottone del nome e coda sono voci di UNA riga che va a capo — alta una riga, che taglia ciò che passa sotto', () => {
    const tree = renderSidebar()
    for (const [attr, value] of [['data-agent', 'b2'], ['data-agent', 'b3'], ['data-group', '1']] as const) {
      // la coda: l'antenato del «⋯» che sta direttamente nella riga che va a capo
      const wrap = ancestorOf(more(tree, attr, value), (a) => has(a, 'flex-wrap'))!
      const tail = wrap.children[wrap.children.length - 1]!
      for (const c of ['flex-wrap', 'overflow-clip', 'h-11', 'flex-1', 'min-w-0']) expect(has(wrap, c), `${value}: la riga che va a capo: ${c}`).toBe(true)
      expect(has(wrap, 'overflow-hidden'), 'overflow-clip, non hidden: non è un contenitore che scorre').toBe(false)
      // davanti alla coda c'è il bottone del nome: base = la larghezza PIENA del nome (flex-auto), alto quanto la riga
      const body = wrap.children[0]!
      expect(body.tag, `${value}: il bottone del nome`).toBe('button')
      expect(has(body, 'flex-auto'), `${value}: la base è il nome intero`).toBe(true)
      expect(has(body, 'h-row-nav'), `${value}: il clic prende tutta la riga`).toBe(true)
      expect(has(body, 'group-hover:basis-0'), `${value}: sotto il puntatore il «⋯» torna raggiungibile`).toBe(true)
      // e l'involucro non taglia: l'anello del fuoco si vede
      expect(has(wrap.parent!, 'overflow-clip') || has(wrap.parent!, 'overflow-hidden')).toBe(false)
      expect(has(wrap.parent!, 'h-row-nav')).toBe(true)
    }
  })
})

describe('BR1 — una misura, un peso', () => {
  /** Le righe della barra aperta: le voci fisse (il bottone da 36) e gli involucri delle righe col menu (il `group` da 36). Il bottone del nome DENTRO un involucro non è una riga: è parte di lei. */
  const rowsOf = (tree: ReturnType<typeof parseHtml>): HtmlNode[] =>
    findAll(tree, (n) => has(n, 'h-row-nav') && !ancestorOf(n, (a) => has(a, 'h-row-nav')))
  /** La misura di un'icona: la classe dei token (size-4 = 16, size-5 = 20); la mascotte porta i pixel sul suo svg. */
  const measureOf = (svg: HtmlNode): string => {
    const size = cls(svg).find((c) => /^size-\d+$/.test(c))
    if (size) return size
    const px = Number(svg.attrs.width)
    return px === 16 ? 'size-4' : px === 20 ? 'size-5' : `${svg.attrs.width}px`
  }
  /** Le icone svg di una riga, mascotte e robottino compresi; fuori il segno di stato (è un segnale, non un'icona). */
  const iconsOf = (row: HtmlNode): HtmlNode[] => findAll(row, (n) => n.tag === 'svg' && !ancestorOf(n, (a) => has(a, 'side-sign')))
  /** Il nome di una riga: il primo testo che tronca — quello del bottone del nome. */
  const nameOf = (row: HtmlNode): HtmlNode => findAll(row, (n) => has(n, 'truncate'))[0]!
  const weights = (n: HtmlNode): string[] => cls(n).filter((c) => ['font-medium', 'font-semibold', 'font-bold'].includes(c))

  it('UNA sola misura per le icone svg delle righe: 16 (size-4) — la mascotte di «Bot» e il robottino dei team compresi — nello slot di oggi o in un bottone da 32', () => {
    const tree = renderSidebar()
    const icone = rowsOf(tree).flatMap(iconsOf)
    expect(icone.length).toBeGreaterThanOrEqual(12)
    expect([...new Set(icone.map(measureOf))]).toEqual(['size-4'])
    for (const svg of icone) {
      const dove = ancestorOf(svg, (a) => has(a, 'size-5') || has(a, 'size-control-sm'))
      expect(dove, `l'icona ${cls(svg).join(' ')} sta nello slot (20) o in un bottone da 32`).toBeTruthy()
    }
    // la mascotte del principale e il robottino della squadra ci sono, e sono loro a 16
    expect(iconsOf(rowsOf(tree).find((r) => textOf(r).includes('la tua chat'))!).filter((s) => has(s, 'bot-svg')).length).toBe(1)
    expect(iconsOf(rowsOf(tree).find((r) => textOf(nameOf(r)) === 'Weekend Torino')!).filter((s) => has(s, 'bot-svg')).length).toBe(1)
  })

  it('un solo peso per i nomi delle righe NON attive (regolare); la riga attiva: lo sfondo di oggi e medium, nessun altro grassetto', () => {
    const tree = renderSidebar()
    const righe = rowsOf(tree).map((row) => ({ row, nome: nameOf(row), attiva: has(row, 'bg-muted') }))
    expect(righe.length).toBeGreaterThanOrEqual(10)
    // una riga attiva sola («Bot»): il fondo di oggi e medium
    expect(righe.filter((r) => r.attiva).map((r) => textOf(r.nome))).toEqual(['Bot'])
    for (const r of righe.filter((x) => x.attiva)) expect(weights(r.nome), `${textOf(r.nome)}: la riga attiva`).toEqual(['font-medium'])
    // tutte le altre — la squadra APERTA compresa: regolare
    const altre = righe.filter((x) => !x.attiva)
    expect(altre.length).toBeGreaterThanOrEqual(9)
    expect(altre.map((r) => textOf(r.nome))).toContain('Weekend Torino')
    for (const r of altre) expect(weights(r.nome), `${textOf(r.nome)}: peso`).toEqual([])
  })

  it('ogni riga ATTIVA ha il nome medium, le voci fisse comprese («Da approvare», «Plugin», «Attività», «Libreria») e la riga di un bot NON principale', () => {
    // tappa 3 (BR1: «la riga attiva si distingue per lo sfondo e il peso medium»): lo sfondo c'era, il peso no
    const casi: [string, Record<string, unknown>, string][] = [
      ['«Da approvare»', { approvalsOpen: true }, 'Da approvare'],
      ['«Plugin»', { pluginOpen: true }, 'Plugin'],
      ['«Attività»', { activityOpen: true }, 'Attività'],
      ['«Libreria»', { openLibraryId: '' }, 'Libreria'],
      ['la riga di un bot non principale', { activeId: 'b1' }, 'Ricerche'],
    ]
    for (const [dove, patch, voce] of casi) {
      const attive = rowsOf(renderSidebar(layoutFull, patch)).filter((row) => has(row, 'bg-muted'))
      expect(attive.map((row) => textOf(nameOf(row))), `${dove}: righe attive`).toContain(voce)
      for (const row of attive) expect(weights(nameOf(row)), `${dove}: ${textOf(nameOf(row))} ha lo sfondo, quindi medium`).toEqual(['font-medium'])
    }
    // e da spenta ognuna resta regolare
    const spente = rowsOf(renderSidebar())
    for (const voce of ['Da approvare', 'Plugin', 'Attività', 'Libreria', 'Ricerche']) {
      expect(weights(nameOf(spente.find((r) => textOf(nameOf(r)) === voce)!)), `${voce}: da spenta`).toEqual([])
    }
  })

  it('«la tua chat» resta text-caption grigio', () => {
    const tree = renderSidebar()
    const meta = findAll(tree, (n) => n.tag === 'span' && textOf(n) === 'la tua chat')[0]!
    expect(has(meta, 'text-caption') && has(meta, 'text-muted-foreground')).toBe(true)
  })

  it('la rotaia: le stesse icone da 16 nei bottoni da 32', () => {
    const aside = findAll(renderSidebar(layoutRail), (n) => n.tag === 'aside')[0]!
    const svgs = findAll(aside, (n) => n.tag === 'svg')
    expect(svgs.length).toBeGreaterThanOrEqual(6)
    for (const svg of svgs) {
      expect(measureOf(svg)).toBe('size-4')
      expect(has(ancestorOf(svg, (a) => a.tag === 'button')!, 'size-control-sm'), 'l\'icona in un bottone da 32').toBe(true)
    }
  })
})
