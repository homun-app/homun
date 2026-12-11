// fase barra-ordine, tappa 1 — LA VISTA della barra: BO1 (i Fissati nella
// barra larga e nella rotaia, l'intestazione solo quando serve, il menu della
// riga) e BO2 (le sezioni in ordine stabile, il menu dell'intestazione,
// «Sposta in ›»). Le funzioni pure e lo store sono in sidebar-ordine.test.ts.
// Ogni controllo legge il DOM statico della barra VERA e le chiamate all'api
// finta, con gli handler VERI catturati dal runtime JSX (come
// sidebar-barra-ritocchi).
import './render-helper-install'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { renderHtml, setStoreStateForRender, parseHtml, findAll, textOf, hasAncestor, dialogPassThroughMock, type HtmlNode } from './render-helper'
import { stubApiMethod, callsOf, fakeApiCalls } from './render-helper-install'
import * as dd from '../components/ui/dropdown-menu'
import { buildSidebarModel } from '../sidebar-utils'
import type { Agent, GroupInfo } from '../../../shared/types'

vi.mock('../components/ui/dialog', () => dialogPassThroughMock())
// il menu si rende PASSANTE: così il «⋯» di ogni riga, il «…» delle intestazioni e le voci (anche quelle del sottomenu) stanno nell'HTML statico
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

// il localStorage finto (l'apertura delle sezioni si salva lì: la rinomina la sposta)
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

const agent = (id: string, name: string, over: Partial<Agent> = {}): Agent => ({
  id, name, description: '', providerId: null, model: null, status: 'idle', unread: 0,
  createdAt: 1, createdBy: null, section: '', parentId: null, avatar: null, ...over
})
const group = (id: number, name: string, members: GroupInfo['members'], coordinatorId: string, lastMessageAt: number | null = null): GroupInfo => ({
  id, name, description: '', createdBy: 'u', coordinatorId, members, createdAt: 1, lastMessageAt, autonomy: 'box'
})

const { Sidebar } = await import('../components/Sidebar')
const { useStore } = await import('../store')

const SRC_SIDEBAR = readFileSync(fileURLToPath(new URL('../components/Sidebar.tsx', import.meta.url)), 'utf8')

// ---- BO1/BO2: la vista ----

const NOW = 3_600_000
const layoutFull = { sidebar: 'full' as const, sidebarWidth: 264, panel: 'hidden' as const, panelWidth: 0 }
const layoutRail = { sidebar: 'rail' as const, sidebarWidth: 76, panel: 'hidden' as const, panelWidth: 0 }

/**
 * La barra di prova: il principale «Bot», «Ricerche» senza sezione,
 * «Scrittura», una squadra, «Newsletter» in «Lavoro» e «Corriere» in
 * «Editoria». (Editoria è scritta DOPO Lavoro nella lista: per ordine d'arrivo
 * verrebbe seconda — così si vede che non è più quello che comanda.)
 */
function renderSidebar(layout: typeof layoutFull | typeof layoutRail = layoutFull, patch: Record<string, unknown> = {}): ReturnType<typeof parseHtml> {
  capture.els.length = 0
  setStoreStateForRender(useStore, {
    onboarding: { needed: false, state: null, sequence: ['chat'], modelReady: true, guideOpen: false },
    agents: [
      agent('main', 'Bot', { createdAt: 1 }),
      agent('b1', 'Ricerche', { createdAt: NOW - 60_000 }),
      agent('b2', 'Scrittura', { createdAt: NOW - 120_000 }),
      agent('b3', 'Newsletter', { section: 'Lavoro', createdAt: NOW - 30_000 }),
      agent('b4', 'Corriere', { section: 'Editoria', createdAt: NOW - 20_000 })
    ],
    groups: [group(1, 'Weekend Torino', [
      { agentId: 'main', name: 'Bot', coordinator: true },
      { agentId: 'b2', name: 'Scrittura', coordinator: false }
    ], 'main', NOW - 2 * 60_000)],
    sidebarPins: null, sidebarSectionOrder: null,
    mainAgentId: 'main', activeId: 'main', openGroupId: null,
    previews: {}, turnEnds: {}, lastSendAt: {}, typingAgentId: null, lastDeltaAt: {}, nowTick: NOW,
    approvalsAll: [], approvalsBotCount: {}, groupPendingCount: {},
    activityOpen: false, openLibraryId: null, approvalsOpen: false, pluginOpen: false,
    subagents: [], activity: {}, windowWidth: 1400, sidebarArchivedOpen: false, removedUndo: null,
    ...patch
  })
  return parseHtml(renderHtml(createElement(Sidebar, { layout })))
}

const byTestid = (tree: ReturnType<typeof parseHtml>, testid: string): HtmlNode[] =>
  findAll(tree, (n) => n.attrs['data-testid'] === testid)
/** Le righe della barra (bot e squadre), dal basso verso l'alto dell'albero: cosa c'è e in che ordine. */
const rowsOf = (tree: ReturnType<typeof parseHtml>): string[] =>
  findAll(tree, (n) => n.tag === 'div' && (n.attrs['data-agent'] !== undefined || n.attrs['data-group'] !== undefined))
    .map((n) => `${n.attrs['data-agent'] ?? `g${n.attrs['data-group']}`}${n.attrs['data-pinned'] === 'true' ? '+' : ''}`)
/** I blocchi di sezione nell'ordine in cui sono resi: teams, bots, s:<nome>. */
const blocksOf = (tree: ReturnType<typeof parseHtml>): string[] =>
  findAll(tree, (n) => n.tag === 'div' && typeof n.attrs['data-section'] === 'string').map((n) => String(n.attrs['data-section']))

// il «⋯» delle righe è un bottone scritto a mano (com'era), il «…» delle intestazioni è il Button del catalogo (fase barra-ordine)
const isMenuTrigger = (e: El): boolean => e.props['data-testid'] === 'row-more' || e.props['data-testid'] === 'section-more'
/** Le voci del menu di UNA riga o di UN'intestazione: gli elementi catturati fra il suo «⋯» e il «⋯» che segue. */
const menuOf = (attr: string, value: string): El[] => {
  const from = capture.els.findIndex((e) => isMenuTrigger(e) && String(e.props[attr]) === value)
  if (from < 0) return []
  let to = capture.els.length
  for (let i = from + 1; i < capture.els.length; i++) if (isMenuTrigger(capture.els[i]!)) { to = i; break }
  return capture.els.slice(from, to)
}
/** L'etichetta di una voce catturata: il testo (i `t`) o il messaggio (i `<Trans>`). */
const labelOf = (e: El): unknown => {
  const c = e.props.children
  if (c && typeof c === 'object' && 'props' in (c as object)) return (c as { props: Record<string, unknown> }).props.message ?? (c as { props: Record<string, unknown> }).props.children
  return c
}
/** Le voci del menu: solo i pezzi del catalogo (dopo il «⋯» gli elementi catturati sono anche il titolo e le righe sotto). */
const isItem = (e: El): boolean => e.type === dd.DropdownMenuItem
const labelsOf = (attr: string, value: string): string[] =>
  menuOf(attr, value).filter((e) => isItem(e) && typeof e.props.onClick === 'function' && labelOf(e) !== undefined).map((e) => String(labelOf(e)))
const item = (attr: string, value: string, label: string): El | undefined =>
  menuOf(attr, value).find((e) => isItem(e) && typeof e.props.onClick === 'function' && labelOf(e) === label)
const click = async (el: El | undefined): Promise<void> => {
  expect(el, 'la voce di menu').toBeTruthy()
  ;(el!.props.onClick as (e?: unknown) => void)({ preventDefault: () => undefined, stopPropagation: () => undefined })
  await new Promise((r) => setTimeout(r, 0))
}
/** Le voci della rotaia (le voci dei bot e delle squadre), in ordine: nome e se è fissata. */
const voicesOf = (tree: ReturnType<typeof parseHtml>): string[] =>
  findAll(tree, (n) => n.tag === 'button' && typeof n.attrs['data-voice'] === 'string')
    .map((n) => `${n.attrs['data-pinned'] === 'true' ? '+' : ''}${String(n.attrs['data-voice'])}`)

beforeEach(() => {
  lsStore.clear()
  fakeApiCalls.length = 0
  stubApiMethod('settingsSet', () => undefined)
  stubApiMethod('updateAgent', () => undefined)
  stubApiMethod('listAgents', () => undefined)
})

describe('BO1 vista: i Fissati nella barra larga, l\'intestazione solo quando serve', () => {
  it('senza sidebar.pins la barra è quella di oggi: il principale in cima, NIENTE intestazione «Fissati»', () => {
    const tree = renderSidebar()
    expect(byTestid(tree, 'sidebar-section-pins')).toEqual([])
    expect(textOf(tree)).not.toContain('Fissati')
    expect(rowsOf(tree)[0]).toBe('main+')
    // la riga del principale è com'era: la mascotte e «la tua chat»
    const main = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('la tua chat'))[0]!
    expect(main.attrs['data-pinned']).toBeUndefined()
    expect(findAll(main, (n) => (n.attrs.class ?? '').includes('bot-svg')).length).toBe(1)
  })

  it('con più fissati compare l\'intestazione, in cima, sopra «Team»; i fissati stanno nell\'ordine dell\'array e non anche nella loro sezione', () => {
    const tree = renderSidebar(layoutFull, { sidebarPins: ['a:main', 'g:1', 'a:b3'] })
    const head = byTestid(tree, 'sidebar-section-pins')[0]
    expect(head, 'l\'intestazione «Fissati»').toBeTruthy()
    expect(textOf(head!)).toBe('Fissati')
    expect(rowsOf(tree).slice(0, 3)).toEqual(['main+', 'g1+', 'b3+'])
    // l'intestazione sta DOPO «Nuovo» e PRIMA dei fissati e di ogni sezione (Team non c'è più: la sua sola squadra è fissata)
    const ordine = findAll(findAll(tree, (n) => n.tag === 'nav')[0]!, () => true)
    const posto = (n: HtmlNode): number => ordine.findIndex((x) => x === n)
    expect(posto(head!)).toBeGreaterThan(posto(findAll(tree, (n) => n.tag === 'button' && n.attrs['aria-label'] === 'Nuovo')[0]!))
    expect(posto(head!)).toBeLessThan(posto(findAll(tree, (n) => n.tag === 'div' && n.attrs['data-pinned'] === 'true')[0]!))
    expect(blocksOf(tree)).toEqual(['bots', 's:Editoria'])
    // la squadra e il bot fissati NON stanno anche nella loro sezione: la squadra era la sola di «Team» (il blocco sparisce), il bot la sola di «Lavoro»
    expect(findAll(tree, (n) => n.tag === 'div' && n.attrs['data-section'] === 'teams')).toEqual([])
    expect(findAll(tree, (n) => n.tag === 'div' && n.attrs['data-section'] === 's:Lavoro')).toEqual([])
    // …ma come FISSATO si vede, eccome
    expect(textOf(findAll(tree, (n) => n.tag === 'div' && n.attrs['data-pinned'] === 'true')[2]!)).toContain('Newsletter')
  })

  it('l\'intestazione si vede anche con UN solo fissato, se non è il principale; il principale scende fra i bot e tiene «la tua chat»', () => {
    const tree = renderSidebar(layoutFull, { sidebarPins: ['a:b1'] })
    expect(textOf(byTestid(tree, 'sidebar-section-pins')[0]!)).toBe('Fissati')
    expect(rowsOf(tree)[0]).toBe('b1+')
    expect(rowsOf(tree)).not.toContain('main+')
    const main = findAll(tree, (n) => n.tag === 'div' && n.attrs['data-agent'] === 'main')[0]!
    // sta nel blocco «Bot», con «la tua chat» accanto al nome
    expect(hasAncestor(main, (a) => a.attrs['data-section'] === 'bots')).toBe(true)
    expect(textOf(main)).toContain('la tua chat')
  })

  it('la ricerca filtra anche i Fissati; il principale resta', () => {
    // la ricerca vive in uno stato locale: qui si prova il MODELLO (è lui che la vista rende)
    const m = buildSidebarModel([agent('m', 'Bot'), agent('n', 'Novità')], [], 'm', 'nzz', new Set(), { pins: ['a:m', 'a:n'] })
    expect(m.pins.map((p) => p.key)).toEqual(['a:m'])
  })
})

describe('BO1 vista: la barra stretta — i fissati in cima, nell\'ordine, poi il resto', () => {
  it('senza sidebar.pins la rotaia è quella di oggi', () => {
    expect(voicesOf(renderSidebar(layoutRail))).toEqual(['+main', 'g1', 'b4', 'b3', 'b1'])
  })
  it('i fissati in cima nell\'ordine di sidebar.pins, poi squadre e bot come oggi', () => {
    expect(voicesOf(renderSidebar(layoutRail, { sidebarPins: ['g:1', 'a:main', 'a:b3'] }))).toEqual(['+g1', '+main', '+b3', 'b4', 'b1'])
    expect(voicesOf(renderSidebar(layoutRail, { sidebarPins: [] }))).toEqual(['g1', 'b4', 'b3', 'b1', 'main'])
  })
})

describe('BO1 vista: il menu della riga — Fissa in alto / Togli dai fissati / Sposta su / Sposta giù', () => {
  it('un bot non fissato: Fissa in alto in cima, poi «Sposta in», poi le voci di oggi', () => {
    renderSidebar()
    const voci = labelsOf('data-agent', 'b1')
    expect(voci.slice(0, 2)).toEqual(['Fissa in alto', 'Editoria'])
    expect(voci.slice(-3)).toEqual(['Rinomina', 'Archivia', 'Elimina'])
    expect(textOf(renderSidebar())).toContain('Sposta in')
  })
  it('il principale (fissato da solo) ha il menu con la sola «Togli dai fissati»: niente Rinomina, Archivia, Elimina', () => {
    renderSidebar()
    expect(labelsOf('data-agent', 'main')).toEqual(['Togli dai fissati'])
  })
  it('fra i Fissati: Sposta su, Sposta giù, Togli dai fissati — e niente «Sposta in» finché sta lassù', () => {
    renderSidebar(layoutFull, { sidebarPins: ['a:main', 'g:1', 'a:b3'] })
    expect(labelsOf('data-agent', 'b3').slice(0, 5)).toEqual(['Sposta su', 'Sposta giù', 'Togli dai fissati', 'Rinomina', 'Archivia'])
  })
  it('le squadre: Fissa in alto; da fissate Sposta su, Sposta giù, Togli dai fissati, poi le voci di oggi', () => {
    renderSidebar()
    expect(labelsOf('data-group', '1')).toEqual(['Fissa in alto', 'Apri impostazioni del team', 'Rinomina', 'Archivia', 'Elimina'])
  })

  it('«Fissa in alto» su un bot: sidebar.pins = [a:main, a:bot], l\'intestazione compare e il bot esce dalla sua sezione', async () => {
    renderSidebar()
    await click(item('data-agent', 'b3', 'Fissa in alto'))
    expect(callsOf('settingsSet').map((c) => c.args)).toEqual([['sidebar.pins', ['a:main', 'a:b3']]])
    // la vista di LO stato scritto (il render statico legge lo store, non gli handler)
    const dopo = renderSidebar(layoutFull, { sidebarPins: ['a:main', 'a:b3'] })
    expect(byTestid(dopo, 'sidebar-section-pins')).toHaveLength(1)
    expect(rowsOf(dopo).slice(0, 2)).toEqual(['main+', 'b3+'])
    expect(findAll(dopo, (n) => n.tag === 'div' && n.attrs['data-section'] === 's:Lavoro')).toEqual([])
  })

  it('«Fissa in alto» su una squadra, e la squadra fissata: Sposta su / Sposta giù / Togli dai fissati', async () => {
    renderSidebar(layoutFull, { sidebarPins: ['a:main', 'g:1', 'a:b3'] })
    expect(labelsOf('data-group', '1').slice(0, 5)).toEqual(['Sposta su', 'Sposta giù', 'Togli dai fissati', 'Apri impostazioni del team', 'Rinomina'])
    await click(item('data-group', '1', 'Sposta su'))
    expect(callsOf('settingsSet').map((c) => c.args)).toEqual([['sidebar.pins', ['g:1', 'a:main', 'a:b3']]])
  })

  it('«Sposta giù» sull\'ULTIMO fissato è spento; «Sposta su» sul primo pure; con un fissato solo le due voci non ci sono', () => {
    renderSidebar(layoutFull, { sidebarPins: ['a:main', 'a:b3'] })
    expect(item('data-agent', 'b3', 'Sposta giù')!.props.disabled).toBe(true)
    expect(item('data-agent', 'b3', 'Sposta su')!.props.disabled).toBe(false)
    expect(item('data-agent', 'main', 'Sposta su')!.props.disabled).toBe(true)
  })

  it('«Togli dai fissati» sul principale: sidebar.pins si scrive vuoto, il principale scende fra i bot; mainAgentId non si tocca', async () => {
    renderSidebar()
    await click(item('data-agent', 'main', 'Togli dai fissati'))
    expect(callsOf('settingsSet').map((c) => c.args)).toEqual([['sidebar.pins', []]])
    expect(callsOf('setMainAgent')).toEqual([])
    // la vista di LO stato scritto
    const dopo = renderSidebar(layoutFull, { sidebarPins: [] })
    expect(byTestid(dopo, 'sidebar-section-pins')).toEqual([])
    // non è più in cima: sta FRA I BOT (è il più vecchio, nell'ordine automatico viene per ultimo)
    expect(rowsOf(dopo)).toEqual(['g1', 'b1', 'main', 'b4', 'b3'])
    expect(hasAncestor(findAll(dopo, (n) => n.tag === 'div' && n.attrs['data-agent'] === 'main')[0]!, (a) => a.attrs['data-section'] === 'bots')).toBe(true)
    expect(labelsOf('data-agent', 'main')[0]).toBe('Fissa in alto')
  })

  it('«Sposta su» su un fissato riordina i Fissati', async () => {
    renderSidebar(layoutFull, { sidebarPins: ['a:main', 'a:b3', 'g:1'] })
    await click(item('data-agent', 'b3', 'Sposta su'))
    expect(callsOf('settingsSet').map((c) => c.args)).toEqual([['sidebar.pins', ['a:b3', 'a:main', 'g:1']]])
  })
})

describe('BO2 vista: le sezioni in ordine stabile', () => {
  it('senza sidebar.sectionOrder: Team, Bot, poi le sezioni con nome in ordine ALFABETICO (non per attività, non per arrivo)', () => {
    expect(blocksOf(renderSidebar())).toEqual(['teams', 'bots', 's:Editoria', 's:Lavoro'])
  })
  it('con sidebar.sectionOrder l\'ordine è quello, e non cambia se cambia l\'attività', () => {
    expect(blocksOf(renderSidebar(layoutFull, { sidebarSectionOrder: ['s:Lavoro', 'bots', 's:Editoria', 'teams'] }))).toEqual(['s:Lavoro', 'bots', 's:Editoria', 'teams'])
    const attivo = renderSidebar(layoutFull, {
      sidebarSectionOrder: ['s:Lavoro', 'bots', 's:Editoria', 'teams'],
      agents: [
        agent('main', 'Bot'), agent('b1', 'Ricerche', { status: 'thinking' }),
        agent('b2', 'Scrittura'), agent('b3', 'Newsletter', { section: 'Lavoro' }), agent('b4', 'Corriere', { section: 'Editoria', status: 'thinking' })
      ],
      lastSendAt: { b4: NOW }
    })
    expect(blocksOf(attivo)).toEqual(['s:Lavoro', 'bots', 's:Editoria', 'teams'])
  })
  it('una sezione che non sta nell\'ordine salvato va in fondo', () => {
    expect(blocksOf(renderSidebar(layoutFull, { sidebarSectionOrder: ['s:Lavoro', 'bots', 'teams'] }))).toEqual(['s:Lavoro', 'bots', 'teams', 's:Editoria'])
  })
})

describe('BO2 vista: il menu dell\'intestazione', () => {
  it('una sezione con nome: Sposta su, Sposta giù, Rinomina, «Elimina sezione (i bot restano)»', () => {
    renderSidebar()
    expect(labelsOf('data-section', 's:Editoria')).toEqual(['Sposta su', 'Sposta giù', 'Rinomina', 'Elimina sezione (i bot restano)'])
  })
  it('«Team» e «Bot»: solo Sposta su e Sposta giù — non si rinominano e non si eliminano', () => {
    renderSidebar()
    expect(labelsOf('data-section', 'teams')).toEqual(['Sposta su', 'Sposta giù'])
    expect(labelsOf('data-section', 'bots')).toEqual(['Sposta su', 'Sposta giù'])
  })
  it('«Sposta su» su «Bot» cambia l\'ordine e lo scrive; il primo non sale e l\'ultimo non scende', async () => {
    renderSidebar()
    expect(item('data-section', 'teams', 'Sposta su')!.props.disabled).toBe(true)
    expect(item('data-section', 's:Lavoro', 'Sposta giù')!.props.disabled).toBe(true)
    await click(item('data-section', 'bots', 'Sposta su'))
    expect(callsOf('settingsSet').map((c) => c.args)).toEqual([['sidebar.sectionOrder', ['bots', 'teams', 's:Editoria', 's:Lavoro']]])
    expect(blocksOf(renderSidebar(layoutFull, { sidebarSectionOrder: ['bots', 'teams', 's:Editoria', 's:Lavoro'] }))).toEqual(['bots', 'teams', 's:Editoria', 's:Lavoro'])
  })
  it('«Elimina sezione»: i bot tornano in «Bot» (section = "") e nessun bot viene eliminato', async () => {
    renderSidebar()
    await click(item('data-section', 's:Editoria', 'Elimina sezione (i bot restano)'))
    expect(callsOf('updateAgent').map((c) => c.args)).toEqual([['b4', { section: '' }]])
    expect(callsOf('deleteAgent')).toEqual([])
    expect(callsOf('archiveAgent')).toEqual([])
  })
  it('la rinomina e «Nuova sezione…» sono campi in linea (guardia sul sorgente): Invio salva, Esc annulla', () => {
    expect(SRC_SIDEBAR).toMatch(/testid="section-rename"/)
    expect(SRC_SIDEBAR).toMatch(/testid="bot-new-section"/)
    expect(SRC_SIDEBAR).toContain('Si unirà alla sezione')
  })
})

describe('BO2 vista: «Sposta in ›» nel menu della riga del bot', () => {
  it('il sottomenu: le sezioni in ordine, «Bot (senza sezione)», un separatore, «Nuova sezione…»', () => {
    renderSidebar(layoutFull, { sidebarSectionOrder: ['s:Lavoro', 'teams', 'bots', 's:Editoria'] })
    // nell'ordine in cui si leggono: le voci del sottomenu stanno sotto il suo «Sposta in»
    expect(labelsOf('data-agent', 'b1').slice(0, 6)).toEqual(['Fissa in alto', 'Lavoro', 'Editoria', 'Bot (senza sezione)', 'Nuova sezione…', 'Rinomina'])
  })
  it('la sezione in cui il bot sta già è spenta; la voce scelta sposta il bot', async () => {
    renderSidebar()
    expect(item('data-agent', 'b3', 'Lavoro')!.props.disabled).toBe(true)
    expect(item('data-agent', 'b3', 'Bot (senza sezione)')!.props.disabled).toBe(false)
    await click(item('data-agent', 'b1', 'Lavoro'))
    expect(callsOf('updateAgent').map((c) => c.args)).toEqual([['b1', { section: 'Lavoro' }]])
  })
  it('«Nuova sezione…» apre il campo nella riga (lo stato è della riga: la sonda lo prova sul vivo); una squadra non ha «Sposta in»', () => {
    renderSidebar()
    expect(labelsOf('data-group', '1')).not.toContain('Sposta in')
    expect(SRC_SIDEBAR).toMatch(/onNewSection/)
  })
})

describe('BO3 vista: trascinamento HTML5 nativo (draggable, rilascio, rifiuti, Esc, ricerca)', () => {
  const dragEl = (attr: string, value: string): El | undefined =>
    capture.els.find((e) => e.type === 'div' && String(e.props[attr]) === value)
  const fakeEvent = (clientY: number, bag: Map<string, string>, type = 'dragover') => {
    let prevented = false
    const dt = {
      effectAllowed: 'none',
      dropEffect: 'none',
      setData: (k: string, v: string) => { bag.set(k, v) },
      getData: (k: string) => bag.get(k) ?? ''
    }
    return {
      type,
      clientY,
      dataTransfer: dt,
      currentTarget: { getBoundingClientRect: () => ({ top: 100, height: 36, bottom: 136 }) },
      preventDefault: () => { prevented = true },
      stopPropagation: () => undefined,
      get prevented() { return prevented }
    }
  }
  const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

  it('righe (principale, bot, squadra) e intestazioni di sezione hanno draggable=true; l\'intestazione Fissati no', () => {
    const tree = renderSidebar(layoutFull, { sidebarPins: ['a:main', 'a:b3'] })
    const rows = findAll(tree, (n) => n.tag === 'div' && (n.attrs['data-agent'] !== undefined || n.attrs['data-group'] !== undefined))
    expect(rows.length).toBeGreaterThanOrEqual(4)
    for (const r of rows) expect(r.attrs.draggable).toBe('true')
    const heads = findAll(tree, (n) => n.tag === 'div' && typeof n.attrs['data-section-head'] === 'string')
    expect(heads.map((h) => h.attrs['data-section-head'])).toEqual(['teams', 'bots', 's:Editoria'])
    for (const h of heads) expect(h.attrs.draggable).toBe('true')
    const pinsHead = byTestid(tree, 'sidebar-section-pins')[0]!
    expect(pinsHead.attrs.draggable).toBeUndefined()
  })

  it('rilascio di un bot su un\'altra intestazione: dragover accetta (dropEffect=move), drop sposta il bot', async () => {
    renderSidebar()
    const bag = new Map<string, string>()
    const b1 = dragEl('data-agent', 'b1')!
    const hLav = dragEl('data-section-head', 's:Lavoro')!
    ;(b1.props.onDragStart as (e: unknown) => void)(fakeEvent(110, bag, 'dragstart'))
    const overEv = fakeEvent(110, bag, 'dragover')
    ;(hLav.props.onDragOver as (e: unknown) => void)(overEv)
    expect(overEv.prevented).toBe(true)
    expect(overEv.dataTransfer.dropEffect).toBe('move')
    const dropEv = fakeEvent(110, bag, 'drop')
    ;(hLav.props.onDrop as (e: unknown) => void)(dropEv)
    await flush()
    expect(callsOf('updateAgent').map((c) => c.args)).toEqual([['b1', { section: 'Lavoro' }]])
  })

  it('rilascio di un\'intestazione sopra un\'altra: riordina sidebar.sectionOrder', async () => {
    renderSidebar()
    const bag = new Map<string, string>()
    const hLav = dragEl('data-section-head', 's:Lavoro')!
    const hTeams = dragEl('data-section-head', 'teams')!
    ;(hLav.props.onDragStart as (e: unknown) => void)(fakeEvent(110, bag, 'dragstart'))
    ;(hTeams.props.onDrop as (e: unknown) => void)(fakeEvent(105, bag, 'drop'))
    await flush()
    expect(callsOf('settingsSet').map((c) => c.args)).toEqual([['sidebar.sectionOrder', ['s:Lavoro', 'teams', 'bots', 's:Editoria']]])
  })

  it('rilascio RIFIUTATO (squadra su sezione dei bot): dragover non fa preventDefault, dropEffect=none, drop non scrive niente', async () => {
    renderSidebar()
    const bag = new Map<string, string>()
    const g1 = dragEl('data-group', '1')!
    const hLav = dragEl('data-section-head', 's:Lavoro')!
    ;(g1.props.onDragStart as (e: unknown) => void)(fakeEvent(110, bag, 'dragstart'))
    const overEv = fakeEvent(110, bag, 'dragover')
    ;(hLav.props.onDragOver as (e: unknown) => void)(overEv)
    expect(overEv.prevented).toBe(false)
    expect(overEv.dataTransfer.dropEffect).toBe('none')
    ;(hLav.props.onDrop as (e: unknown) => void)(fakeEvent(110, bag, 'drop'))
    await flush()
    expect(callsOf('settingsSet')).toEqual([])
    expect(callsOf('updateAgent')).toEqual([])
  })

  it('sorgente: linea 2 px bg-primary, sfondo attenuato sull\'intestazione, cursore not-allowed, Esc annulla, ricerca spegne il trascinamento', () => {
    expect(SRC_SIDEBAR).toContain('h-0.5')
    expect(SRC_SIDEBAR).toContain('bg-primary')
    expect(SRC_SIDEBAR).toContain('cursor-not-allowed')
    expect(SRC_SIDEBAR).toContain("e.key === 'Escape'")
    expect(SRC_SIDEBAR).toContain('dragEnabled = !searching')
  })
})

