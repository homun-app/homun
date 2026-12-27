// Fase barra-ritocchi, tappa 1 — BR2, BR3, BR4 (il piè di pagina) e BR6,
// sul render VERO della barra (statico, come le altre guardie della barra) e
// con gli handler VERI catturati dal runtime JSX (come k3-click-team):
//   - BR2: niente «+» accanto a «Squadre»; «Nuovo» in cima resta l'unico modo;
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

const { Sidebar, loadAccountName, readAccountName, groupIsShown } = await import('../components/Sidebar')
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

/**
 * Una barra con un po' di tutto: il principale «Bot» (col modello OLLAMA
 * «modello-finto»: è quello che il piè di pagina NON deve più mostrare), un
 * bot che aspetta te («Ricerche»), un bot fermo col tempo («Scrittura»),
 * una squadra con due membri, un bot in una sezione («Editoria»).
 */
function renderSidebar(layout: typeof layoutFull = layoutFull, patch: Record<string, unknown> = {}): ReturnType<typeof parseHtml> {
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
  lsStore.set('sandbot:sidebar.membersOpen.1', '1')
})

describe('BR2 — niente «+» accanto a «Squadre»', () => {
  it('nella barra con almeno un team nessun bottone «Nuovo bot»; «Nuovo» in cima c’è', () => {
    const tree = renderSidebar()
    expect(rowNames(tree)).toContain('Weekend Torino')
    expect(findAll(tree, (n) => n.tag === 'button' && n.attrs['aria-label'] === 'Nuovo bot')).toEqual([])
    const nuovo = byText(tree, 'Nuovo')
    expect(nuovo).toHaveLength(1)
  })

  it('il Title resta capace di un’azione (l’API non si rompe), ma «Squadre» non gliene passa nessuna', () => {
    expect(SRC_SIDEBAR).toMatch(/action\?: React\.ReactNode/)
    expect(SRC_SIDEBAR).toMatch(/\{action\}/)
    expect(SRC_SIDEBAR).not.toMatch(/t`Nuovo bot`/)
  })
})

describe('BR3 — «Squadre» e «Bot» si chiudono e si riaprono dal titolo', () => {
  it('i titoli di gruppo sono BOTTONI con aria-expanded, aperti di base (invio e spazio li porta il bottone vero)', () => {
    const tree = renderSidebar()
    for (const [testid, nome] of [['sidebar-section-teams', 'Squadre'], ['sidebar-section-bots', 'Bot'], ['sidebar-section', 'Editoria']] as const) {
      const [title] = byTestid(tree, testid)
      expect(title, testid).toBeTruthy()
      expect(title!.tag, `${testid}: un bottone`).toBe('button')
      expect(title!.attrs['aria-expanded'], `${testid}: aperto di base`).toBe('true')
      expect(title!.attrs.disabled, `${testid}: mai disabilitato`).toBeUndefined()
      // tappa 3 (R2 della fase linguaggio-ritocchi): il nome accessibile dice che è una
      // SEZIONE («Sezione Bot»), così non si confonde con la riga del bot «Bot»
      expect(title!.attrs['aria-label'], `${testid}: il nome accessibile dice che è una sezione`).toBe(`Sezione ${nome}`)
    }
    expect(textOf(byTestid(tree, 'sidebar-section-teams')[0])).toBe('Squadre')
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

  it('clic sul titolo «Squadre» → la squadra (e i suoi membri) sparisce; lo stato si salva come gli altri della barra', () => {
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

  it('sezione chiusa con un bot che aspetta te → il conteggio è sul titolo (in primary, A2.5); aperta non c’è: lo dicono le righe', () => {
    lsStore.set(GROUP_BOTS, '0')
    const chiusa = renderSidebar()
    const title = byTestid(chiusa, 'sidebar-section-bots')[0]!
    const count = findAll(title, (n) => n.tag === 'span' && textOf(n) === '1')[0]
    expect(count, 'il conteggio sul titolo').toBeTruthy()
    expect(count!.attrs['aria-label']).toBe('1 ti aspettano')
    expect(has(count!, 'text-primary')).toBe(true)
    expect(has(count!, 'tabular-nums')).toBe(true)
    expect(textOf(title)).toBe('Bot1')
    // aperta: niente conteggio sul titolo — il segno sta sulla riga di «Ricerche»
    lsStore.delete(GROUP_BOTS)
    const aperta = renderSidebar()
    const open = byTestid(aperta, 'sidebar-section-bots')[0]!
    expect(textOf(open)).toBe('Bot')
    expect(findAll(open, (n) => n.attrs['data-testid'] === 'section-waiting-count')).toEqual([])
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

  it('la squadra che aspetta te conta anche lei sul titolo «Squadre» chiuso', () => {
    lsStore.set(GROUP_TEAMS, '0')
    const chiusa = renderSidebar(layoutFull, {
      groups: [group(1, 'Weekend Torino', [
        { agentId: 'main', name: 'Bot', coordinator: true },
        { agentId: 'b1', name: 'Ricerche', coordinator: false }
      ], 'main', NOW - 2 * 60_000)]
    })
    const title = byTestid(chiusa, 'sidebar-section-teams')[0]!
    expect(textOf(title)).toBe('Squadre1')
    expect(findAll(title, (n) => n.attrs['aria-label'] === '1 ti aspettano')).toHaveLength(1)
  })

  it('con una ricerca in corso un gruppo chiuso si mostra aperto (un risultato che non si vede non è un risultato); lo stato salvato non cambia', () => {
    expect(groupIsShown({ searching: true, toggled: false, saved: '0' })).toBe(true)
    expect(groupIsShown({ searching: false, toggled: undefined, saved: '0' })).toBe(false)
    expect(groupIsShown({ searching: false, toggled: undefined, saved: '1' })).toBe(true)
    expect(groupIsShown({ searching: false, toggled: undefined, saved: null })).toBe(true)
    expect(groupIsShown({ searching: false, toggled: true, saved: '0' })).toBe(true)
  })

  it('il bottone del titolo dice di essere una SEZIONE («Sezione Bot», «Sezione Squadre»): il testo resta «Bot», e nella barra nessun bottone si chiama come un altro', () => {
    // tappa 3 (R2 della fase linguaggio-ritocchi): il controllo dei duplicati della galleria
    // vedeva «Bot» ×2 — il titolo della sezione e la riga del bot principale
    const tree = renderSidebar()
    expect(textOf(byTestid(tree, 'sidebar-section-bots')[0]!)).toBe('Bot')
    expect(byTestid(tree, 'sidebar-section-bots')[0]!.attrs['aria-label']).toBe('Sezione Bot')
    expect(byTestid(tree, 'sidebar-section-teams')[0]!.attrs['aria-label']).toBe('Sezione Squadre')
    expect(byTestid(tree, 'sidebar-section')[0]!.attrs['aria-label']).toBe('Sezione Editoria')
    const aside = findAll(tree, (n) => n.tag === 'aside')[0]!
    // il nome come lo calcola il controllo dei duplicati della galleria (CONTROLLO_DOPPIONI): aria-label, altrimenti title, altrimenti il testo
    const nomeAccessibile = (b: HtmlNode): string => String(b.attrs['aria-label'] ?? b.attrs.title ?? textOf(b)).trim()
    const nomi = findAll(aside, (n) => n.tag === 'button').map(nomeAccessibile)
    expect(nomi.length).toBeGreaterThanOrEqual(10)
    // i tre titoli si chiamano «Sezione …» e NESSUN altro bottone della barra porta il loro nome
    for (const titolo of ['Sezione Squadre', 'Sezione Bot', 'Sezione Editoria']) expect(nomi.filter((n) => n === titolo), titolo).toHaveLength(1)
    expect(nomi.filter((n) => n.startsWith('Sezione ')).length).toBe(3)
    // (i «⋯» delle righe qui contano tutti, nascosti come sono: a duplicati = 0 pensa la galleria, che non vede l'invisibile)
    // a sezione CHIUSA con chi aspetta te il nome accessibile non perde il conteggio
    lsStore.set(GROUP_BOTS, '0')
    expect(byTestid(renderSidebar(), 'sidebar-section-bots')[0]!.attrs['aria-label']).toBe('Sezione Bot, 1 ti aspettano')
    lsStore.delete(GROUP_BOTS)
  })
})

describe('BR4 — in fondo l’UTENTE, senza il modello', () => {
  it('prima che il nome arrivi (o se non si è potuto leggere) il posto resta vuoto: nessun modello, nessun nome del bot', () => {
    expect(readAccountName()).toBe('')
    expect(textOf(byTestid(renderSidebar(), 'account-name')[0]!)).toBe('')
  })

  it('in fondo c’è un comando solo, le Impostazioni: il tema sta lì dentro', () => {
    const tree = renderSidebar()
    const row = byTestid(tree, 'account-name')[0]!.parent!
    expect(findAll(row, (n) => n.tag === 'button').map((b) => b.attrs.title)).toEqual(['Impostazioni'])
    expect(findAll(tree, (n) => n.attrs['aria-label'] === 'Tema')).toHaveLength(0)
  })

  it('col nome dal main: il nome e basta, letto una volta sola', async () => {
    stubApiMethod('accountName', () => ({ name: 'Fabio Finto' }))
    expect(await loadAccountName()).toBe('Fabio Finto')
    expect(readAccountName()).toBe('Fabio Finto')
    const tree = renderSidebar()
    expect(textOf(byTestid(tree, 'account-name')[0]!)).toBe('Fabio Finto')
    // una lettura sola: il main si chiede una volta, anche render dopo render
    const prima = callsOf('accountName').length
    renderSidebar()
    renderSidebar()
    await loadAccountName()
    expect(callsOf('accountName').length).toBe(prima)
  })

})

describe('il «⋯» a menu aperto', () => {
  it('resta visibile e il segno gli lascia il posto anche senza il puntatore sopra', () => {
    renderSidebar()
    const el = capture.els.find((e) => e.props.agentId === 'b2' && e.props.open === false && 'onArchive' in e.props)
    expect(el, 'il menu della riga').toBeTruthy()
    const html = parseHtml(renderHtml(cloneElement(el as unknown as ReactElement<{ open?: boolean }>, { open: true })))
    const m = byTestid(html, 'row-more')[0]!
    expect(has(m, 'opacity-100') && has(m, 'pointer-events-auto')).toBe(true)
    expect(has(m, 'opacity-0') || has(m, 'pointer-events-none')).toBe(false)
    expect(SRC_SIDEBAR.match(/<RowSign state=\{[^}]+\} hidden=\{menuOpen\} \/>/g)).toHaveLength(4)
  })
})
