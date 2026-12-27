import './render-helper-install'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { renderHtml, setStoreStateForRender, parseHtml, textOf, findAll, hasAncestor, type HtmlNode } from './render-helper'
import { callsOf } from './render-helper-install'
import { isClassList, stringsOf } from './design-scan'
import { compileRenderer, deadClasses } from './tailwind-compile'
import type { ApprovalsCenterRow, GlobalActivityData } from '../../../shared/types'

// il menu «Altre scelte ▾» si rende PASSANTE (come approvals-center.test.ts):
// così trigger e voci si vedono nell'HTML statico
vi.mock('../components/ui/dialog', () => ({}) as never)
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

// le props degli elementi resi, catturate dal runtime JSX: è così che si
// invoca il VERO handler di un bottone (l'HTML statico non lo porta)
const capture = vi.hoisted(() => ({ els: [] as Array<{ type: unknown; props: Record<string, unknown> }> }))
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

const { ApprovalsCenter } = await import('../components/ApprovalsCenter')
const { ApprovalsQueue } = await import('../components/ApprovalsQueue')
const { ApprovalsBannerElsewhere } = await import('../components/ApprovalsBanner')
const { ActivityPanel } = await import('../components/ActivityPanel')
const { useStore } = await import('../store')

// ---- come si guarda l'albero ----

const classes = (node: HtmlNode): string[] => (node.attrs.class ?? '').split(/\s+/).filter((c) => c !== '')
const has = (node: HtmlNode, cls: string): boolean => classes(node).includes(cls)
const all = (root: HtmlNode, pred: (n: HtmlNode) => boolean): HtmlNode[] => findAll(root, pred)
const first = (root: HtmlNode, pred: (n: HtmlNode) => boolean): HtmlNode => all(root, pred)[0]!
const byTestid = (root: HtmlNode, id: string): HtmlNode => first(root, (n) => n.attrs['data-testid'] === id)
const withTestid = (root: HtmlNode, id: string): HtmlNode[] => all(root, (n) => n.attrs['data-testid'] === id)
/** Il nodo PIÙ INTERNO il cui testo è esattamente questo (non il contenitore che ha lo stesso testo). */
const ofText = (root: HtmlNode, text: string): HtmlNode => all(root, (n) => textOf(n) === text).at(-1)!
/** Il nodo porta TUTTE queste classi; se mancano, il messaggio dice quali e dove. */
function expectHasAll(node: HtmlNode, list: string[]): void {
  const missing = list.filter((c) => !has(node, c))
  expect(missing, `a <${node.tag} class="${node.attrs.class ?? ''}"> mancano:`).toEqual([])
}
const isContent = (n: HtmlNode): boolean => 'data-page-content' in n.attrs
const isColHead = (n: HtmlNode): boolean => 'data-col-head' in n.attrs
const slot = (root: HtmlNode, name: string): HtmlNode => first(root, (n) => n.attrs['data-page-shell'] === name)
const testidsOf = (root: HtmlNode): string[] => all(root, (n) => n.attrs['data-testid'] !== undefined).map((n) => n.attrs['data-testid']!)

/**
 * Il VERO handler del bottone reso che soddisfa `pred`. L'n-esimo <button>
 * dell'HTML è l'n-esimo elemento nativo che il runtime JSX ha creato: li crea
 * nello stesso ordine in cui finiscono nel documento (lo controlla la
 * lunghezza: se fossero diversi, il test si ferma qui).
 */
function nativeOf(root: HtmlNode, pred: (n: HtmlNode) => boolean): Record<string, unknown> {
  const buttons = all(root, (n) => n.tag === 'button')
  const i = buttons.findIndex(pred)
  expect(i, 'il bottone cercato').toBeGreaterThan(-1)
  const nativi = capture.els.filter((e) => e.type === 'button')
  expect(nativi, 'i <button> resi sono quelli dell\'HTML, nello stesso ordine').toHaveLength(buttons.length)
  return nativi[i]!.props
}

beforeEach(() => { capture.els.length = 0 })

// ---- il guscio: lo stesso contratto per tutte le pagine a tutta area ----

/** Il guscio di DS2: radice inchiodata all'area, il corpo che scorre suo figlio diretto, DENTRO una colonna sola alla larghezza scelta. */
function expectGuscio(root: HtmlNode, testid: string, width: 'page' | 'wide'): void {
  const page = byTestid(root, testid)
  expect(page.attrs['data-page-shell']).toBe('root')
  expectHasAll(page, ['no-drag', 'absolute', 'inset-0', 'z-20', 'bg-background'])
  const scroller = slot(root, 'scroll')
  expect(scroller.parent).toBe(page)
  expectHasAll(scroller, ['min-h-0', 'flex-1', 'overflow-y-auto'])
  // UNA colonna per scorrimento, dentro il corpo (non annidate): larga al più quanto la larghezza scelta
  const colonne = all(scroller, isContent)
  expect(colonne).toHaveLength(1)
  expectHasAll(colonne[0]!, ['mx-auto', 'w-full'])
  expect(colonne[0]!.attrs.style).toBe(`max-width:var(--w-${width})`)
}

/** La testata di DS2: la riga dei 52 con il bottone indietro e il suo nome accessibile; OGNI suo bottone è no-drag e alto 32. */
function expectTestata(root: HtmlNode, back: { testid?: string; label: string }): { head: HtmlNode; back: HtmlNode } {
  const head = first(root, isColHead)
  expectHasAll(head, ['drag-region', 'h-col-head', 'shrink-0'])
  expect(hasAncestor(head, (n) => n.attrs['data-page-shell'] === 'header')).toBe(true)
  const back_ = first(head, (n) => n.tag === 'button' && n.attrs['aria-label'] === back.label)
  expect(back_.attrs['data-testid']).toBe(back.testid)
  expectHasAll(back_, ['no-drag', 'h-control-sm', 'w-control-sm', 'rounded-control'])
  expect(has(back_.children[0]!, 'size-icon')).toBe(true)
  for (const b of all(head, (n) => n.tag === 'button')) {
    expectHasAll(b, ['no-drag'])
    expect(has(b, 'size-control-sm') || has(b, 'h-control-sm'), `il bottone «${textOf(b) || b.attrs['aria-label']}» della testata è alto 32`).toBe(true)
  }
  return { head, back: back_ }
}

// ==================== «Da approvare» ====================

const row = (over: Partial<ApprovalsCenterRow> = {}): ApprovalsCenterRow => ({
  agentId: 'a-turismo', agentName: 'Turismo', parentId: null, parentName: null, fromSubagent: false,
  botId: 'a-turismo', botName: 'Turismo', squad: { id: 1, name: 'Weekend Torino' },
  approvalId: 'ap-1', entryId: 1, tool: 'fill_credential', phrase: 'Compilare il modulo del Museo Egizio con nome ed email.',
  category: 'dati-tuoi', why: 'fisso', when: Date.now() - 120_000, isDraft: false, preview: null,
  ...over
})

const RIGHE = (): ApprovalsCenterRow[] => [
  row(),
  row({ agentId: 'a-alloggio', botId: 'a-alloggio', botName: 'Alloggio', fromSubagent: true, parentId: 'a-capo', parentName: 'Capo', agentName: 'Figlio', approvalId: 'ap-2', tool: 'browser_click', phrase: 'Cliccare «Verifica disponibilità».', category: 'sito-interattivo', why: 'revisore', when: Date.now() - 240_000, preview: { url: 'https://booking.example' } }),
  row({ agentId: 'a-solleciti', agentName: 'Solleciti', botId: 'a-solleciti', botName: 'Solleciti', squad: { id: 2, name: 'Fatture marzo' }, approvalId: 'ap-3', tool: 'draft_external', phrase: 'Mandare il sollecito a Rossi Srl.', category: 'invio', why: null, when: Date.now() - 720_000, isDraft: true, preview: { to: 'amministrazione@rossi.example', subject: 'Fattura 214' } }),
  row({ agentId: 'a-ricerche', agentName: 'Ricerche', botId: 'a-ricerche', botName: 'Ricerche', squad: null, approvalId: 'ap-4', tool: 'fill_credential', phrase: 'Accedere a LinkedIn.', category: 'dati-tuoi', why: null, when: Date.now() - 3_600_000 })
]

/** Le 9, 10, 11 e 12 di OGGI: il registro non dipende dall'ora in cui gira il test. */
const oraDiOggi = (h: number): number => new Date(new Date().setHours(h, 0, 0, 0)).getTime()
const logRow = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  kind: 'decision', key: 'ap-1', approvalId: 'ap-1', agentId: 'a-solleciti', botName: 'Solleciti',
  phrase: 'Mandare il sollecito a Rossi Srl.', tool: 'draft_external', decision: 'allow', mode: 'always',
  via: 'chat', allowedBy: null, at: oraDiOggi(9), legacy: false, ...over
})
const REGISTRO = (): Array<Record<string, unknown>> => [
  logRow(),
  logRow({ key: 'ap-2', approvalId: 'ap-2', agentId: 'a-archivio', botName: 'Archivio', phrase: 'Cliccare «Verifica».', decision: 'deny', mode: 'once', via: 'center', at: oraDiOggi(10) }),
  logRow({ key: 'ap-3', approvalId: 'ap-3', agentId: 'a-turismo', botName: 'Turismo', phrase: 'Compilare il modulo.', decision: 'expired', mode: null, via: 'expired', at: oraDiOggi(11) }),
  logRow({ kind: 'auto', key: 'auto-write-file', approvalId: null, agentId: 'a-ricerche', botName: 'Ricerche', phrase: 'write-file', tool: 'write-file', decision: 'auto', mode: null, via: null, allowedBy: 'grant 12', at: oraDiOggi(12) }),
  logRow({ key: 'ap-vecchia', approvalId: 'ap-vecchia', agentId: 'a-vecchio', botName: 'Vecchio', phrase: 'Clic vecchio.', decision: null, mode: null, via: null, legacy: true, at: 1_000 })
]
const grant = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 7, tool: 'run-command', target: 'git status', createdAt: Date.now() - 86_400_000, scope: null, expiresAt: null, agentId: null, ...over
})
const concessioni = (): Array<Record<string, unknown>> => [grant(), grant({ id: 8, tool: 'mcp__notion__*', target: '*', scope: 'readOnly', agentId: 'a-bot' })]
const agente = (id: string, name: string): Record<string, unknown> => ({ id, name, description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1 })

function renderCenter(patch: Record<string, unknown> = {}, registroInitial?: { log?: unknown[]; grants?: unknown[] }): HtmlNode {
  capture.els.length = 0
  setStoreStateForRender(useStore, {
    approvalsAll: [] as ApprovalsCenterRow[], approvalsSnoozed: {}, approvalsOpen: true, approvalsFocusId: null, approvalsView: 'richieste',
    approvalsBannerCollapsed: false, agents: [], entries: [], activeId: 'a-turismo', groups: [], openGroupId: null,
    activityOpen: false, openLibraryId: null, approvalsQueueOpen: false, ...patch
  })
  return parseHtml(renderHtml(createElement(ApprovalsCenter, registroInitial ? ({ registroInitial } as never) : undefined)))
}
/** Il Registro con le sue decisioni e le sue concessioni. */
const renderRegistro = (grants: unknown[] = concessioni()): HtmlNode =>
  renderCenter({ approvalsView: 'registro', agents: [agente('a-bot', 'Alloggio')] }, { log: REGISTRO(), grants })

describe('DS4: «Da approvare» — il guscio e la testata', () => {
  it('le richieste scorrono in una colonna di larghezza page', () => {
    const root = renderCenter({ approvalsAll: RIGHE() })
    expectGuscio(root, 'approvals-center', 'page')
    // la radice resta dentro la regione «Da approvare» (il nome accessibile di oggi)
    const regione = byTestid(root, 'approvals-center').parent!
    expect(regione.tag).toBe('section')
    expect(regione.attrs['aria-label']).toBe('Da approvare')
  })

  it('in testata solo Chiudi e il titolo della pagina', () => {
    const root = renderCenter({ approvalsAll: RIGHE() })
    const { head } = expectTestata(root, { testid: 'approvals-center-close', label: 'Chiudi' })
    const h1 = first(head, (n) => n.tag === 'h1')
    expectHasAll(h1, ['text-chat', 'font-medium'])
    expect(textOf(h1)).toBe('Da approvare')
    expect(all(head, (n) => n.tag === 'button')).toHaveLength(1)
    expect(all(head, (n) => n.tag === 'svg')).toHaveLength(1)
    expect(withTestid(root, 'approvals-open-registro')).toHaveLength(0)
    expect(all(slot(root, 'header'), isContent)).toHaveLength(0)
  })

  it('indietro chiude il centro, Guarda il registro lo lascia aperto', () => {
    const root = renderCenter({ approvalsAll: RIGHE() })
    ;(nativeOf(root, (n) => n.attrs['data-testid'] === 'approvals-center-close').onClick as () => void)()
    expect(useStore.getState().approvalsOpen).toBe(false)
    const root2 = renderCenter()
    const azione = byTestid(root2, 'approvals-open-registro')
    expect(textOf(azione)).toBe('Guarda il registro')
    expectHasAll(azione, ['border-input', 'h-control'])
    expect(hasAncestor(azione, (n) => has(n, 'py-empty'))).toBe(true)
    ;(nativeOf(root2, (n) => n.attrs['data-testid'] === 'approvals-open-registro').onClick as () => void)()
    expect(useStore.getState().approvalsView).toBe('registro')
    expect(useStore.getState().approvalsOpen).toBe(true)
  })

  it('le schede «Richieste | Registro» nel toolbar: una tablist sola (approvals-center-tabs), su una riga sola, ogni scheda col suo testid, l\'attiva selezionata; la riga si estende per tutto il contenuto', () => {
    const root = renderCenter({ approvalsAll: RIGHE() })
    const toolbar = slot(root, 'toolbar')
    const list = byTestid(toolbar, 'approvals-center-tabs')
    expect(list.attrs.role).toBe('tablist')
    expectHasAll(list, ['flex-nowrap', 'overflow-x-auto'])
    const tabs = all(list, (n) => n.attrs.role === 'tab')
    expect(tabs.map((t) => t.attrs['data-testid'])).toEqual(['approvals-tab-richieste', 'approvals-tab-registro'])
    expect(tabs.map((t) => textOf(t))).toEqual(['Richieste, 4', 'Registro'])
    expect(tabs.map((t) => t.attrs['aria-selected'])).toEqual(['true', 'false'])
    expectHasAll(tabs[0]!, ['shrink-0', 'whitespace-nowrap', 'text-body'])
    expectHasAll(list.parent!, ['flex-1', 'min-w-0'])
    expect(has(list.parent!, 'border-b')).toBe(false)
  })

  it('il clic sulla scheda «Registro» cambia la vista; nella vista Registro la larghezza resta page, senza azione né descrizione', () => {
    const root = renderCenter({ approvalsAll: RIGHE() })
    ;(nativeOf(root, (n) => n.attrs.role === 'tab' && n.attrs['data-testid'] === 'approvals-tab-registro').onClick as () => void)()
    expect(useStore.getState().approvalsView).toBe('registro')
    const registro = renderRegistro()
    expectGuscio(registro, 'approvals-center', 'page')
    expect(withTestid(registro, 'approvals-open-registro')).toHaveLength(0)
    expect(all(slot(registro, 'header'), isContent)).toHaveLength(0)
    expect(all(registro, (n) => n.attrs.role === 'tab').map((t) => t.attrs['aria-selected'])).toEqual(['false', 'true'])
  })
})

describe('DS4: «Da approvare» — filtri, gruppi e card coi pezzi del sistema', () => {
  it('un solo filtro per tipo dopo le linguette, con i conteggi', () => {
    const root = renderCenter({ approvalsAll: RIGHE() })
    const toolbar = slot(root, 'toolbar')
    const filters = all(toolbar, (n) => n.tag === 'select')
    expect(filters).toHaveLength(1)
    const select = filters[0]!
    expect(select.attrs['aria-label']).toBe('Filtra per tipo')
    expectHasAll(select, ['rounded-button', 'border-input', 'h-control', 'text-body'])
    expect(select.parent!.children[0]).toBe(byTestid(toolbar, 'approvals-center-tabs').parent)
    expect(select.children.map((o) => [o.attrs.value, textOf(o), 'selected' in o.attrs])).toEqual([
      ['all', 'Tutti i tipi', true], ['dati-tuoi', 'I tuoi dati · 2', false],
      ['invio', 'Invii verso fuori · 1', false], ['sito-interattivo', 'Siti nuovi · 1', false]
    ])
  })

  it('le squadre precedono i bot, il nome nella scheda apre la squadra', () => {
    const root = renderCenter({ approvalsAll: RIGHE() })
    const gruppi = withTestid(root, 'approvals-center-group')
    // l'ordine è quello del modello (groupApprovalsRows): le squadre dalla più urgente, poi i bot
    expect(gruppi.map((g) => g.attrs['aria-label'])).toEqual(['Fatture marzo', 'Weekend Torino', 'Ricerche'])
    expect(gruppi.map((g) => g.attrs['aria-description'])).toEqual(['squadra · 1', 'squadra · 2', 'bot · 1'])
    expectHasAll(gruppi[0]!.parent!, ['flex', 'flex-col', 'gap-btn-inset'])
    for (const g of gruppi) expectHasAll(g, ['flex', 'flex-col', 'gap-btn-inset'])
    const apri = first(gruppi[0]!, (n) => n.tag === 'button')
    expect(textOf(apri)).toBe('Fatture marzo')
    expect(apri.attrs['aria-label']).toBe('Apri la squadra Fatture marzo')
    expectHasAll(apri, ['text-inherit', 'border-b', 'h-auto'])
    expect(all(gruppi[2]!, (n) => n.attrs.title === 'Apri la squadra')).toHaveLength(0)
    ;(nativeOf(root, (n) => n === apri).onClick as () => void)()
    expect(useStore.getState().approvalsOpen).toBe(false)
    expect(useStore.getState().openGroupId).toBe(2)
  })

  it('la scheda mostra volto, titolo, rischio, frase e azioni in fondo', () => {
    const root = renderCenter({ approvalsAll: RIGHE() })
    const cards = withTestid(root, 'approvals-center-card')
    expect(cards).toHaveLength(4)
    for (const card of cards) {
      expect(card.parent!.tag).toBe('article')
      expectHasAll(card, ['rounded-surface', 'border', 'border-input', 'bg-card', 'px-card-inset', 'py-4', 'gap-nav-inset'])
    }
    // la card della richiesta di Turismo (insieme fisso: solo «Consenti una volta»), quella di Alloggio (ha le altre scelte) e la bozza di Solleciti
    const card = cards.find((c) => textOf(c).includes('Museo Egizio'))!
    const conScelte = cards.find((c) => withTestid(c, 'approval-altre-scelte').length > 0)!
    const bozza = cards.find((c) => withTestid(c, 'approval-draft-send').length > 0)!
    expectHasAll(ofText(card, 'i tuoi dati'), ['text-small'])
    expectHasAll(ofText(card, 'sempre a te'), ['text-small', 'text-waiting'])
    const title = first(card, (n) => n.tag === 'h2')
    expect(textOf(title)).toContain('Turismo')
    expectHasAll(title, ['font-semibold', 'text-chat'])
    expect(first(title.parent!, (n) => n.tag === 'svg').attrs.width).toBe('20')
    expectHasAll(title.parent!, ['items-center', 'gap-2'])
    expect(textOf(title.parent!.children.at(-1)!)).toBe('Weekend Torino, da 2 min')
    expectHasAll(ofText(card, 'Compilare il modulo del Museo Egizio con nome ed email.'), ['text-body'])
    // le azioni, in una riga flex gap-2
    const allow = byTestid(card, 'approval-allow-once')
    expect(textOf(allow)).toBe('Consenti una volta')
    expectHasAll(allow, ['h-control', 'rounded-button', 'bg-primary', 'text-body', 'font-medium'])
    expectHasAll(allow.parent!, ['flex', 'gap-2'])
    expect(allow.parent).toBe(card.children.at(-1))
    // l'insieme fisso non offre altre scelte (il modello unico A1): il menu sta nella card che le ha
    expect(withTestid(card, 'approval-altre-scelte')).toHaveLength(0)
    const altre = byTestid(conScelte, 'approval-altre-scelte')
    expect(textOf(altre)).toBe('Altre scelte ▾')
    expectHasAll(altre, ['h-control', 'rounded-button', 'border-input', 'font-normal'])
    expectHasAll(byTestid(card, 'approval-deny'), ['h-control', 'rounded-button', 'border-input', 'text-foreground'])
    const snooze = byTestid(card, 'approval-snooze')
    expectHasAll(snooze, ['h-control', 'rounded-button', 'text-foreground', 'border-transparent'])
    expect(snooze.attrs.title).toContain('Sparisce da qui')
    expectHasAll(byTestid(bozza, 'approval-draft-send'), ['rounded-button', 'bg-primary'])
    expectHasAll(byTestid(bozza, 'approval-draft-edit'), ['border-input'])
    expectHasAll(byTestid(bozza, 'approval-deny'), ['border-input', 'text-foreground'])
  })

  it('più di 3 richieste dello stesso tipo nel gruppo: le altre in una riga quieta con «Vedi» (bottone ghost); le card mostrate restano 3', () => {
    const root = renderCenter({ approvalsAll: [
      row(), row({ approvalId: 'ap-b' }), row({ approvalId: 'ap-c' }),
      row({ agentId: 'a-alloggio', botId: 'a-alloggio', botName: 'Alloggio', approvalId: 'ap-d', phrase: 'Archivio: clic su fatture.' }),
      row({ agentId: 'a-alloggio', botId: 'a-alloggio', botName: 'Alloggio', approvalId: 'ap-e', phrase: 'Archivio: altro clic.' })
    ] })
    expect(withTestid(root, 'approvals-center-card')).toHaveLength(3)
    const riga = first(root, (n) => textOf(n).startsWith('+2'))
    expect(textOf(riga)).toContain('Vedi')
    expectHasAll(riga, ['flex', 'items-center', 'justify-between'])
    expectHasAll(first(riga, (n) => n.tag === 'button'), ['h-control-sm', 'text-foreground', 'border-transparent'])
  })

  it('i testid e i testi delle sonde delle altre fasi (centro, uso-permessi, design): ci sono tutti e sono dove le sonde li cercano', () => {
    const root = renderCenter({ approvalsAll: RIGHE() })
    const ids = new Set(testidsOf(root))
    for (const id of [
      'approvals-center', 'approvals-center-close', 'approvals-filters', 'approvals-center-tabs', 'approvals-tab-richieste', 'approvals-tab-registro',
      'approvals-center-group', 'approvals-center-card', 'approval-allow-once', 'approval-deny', 'approval-snooze', 'approval-altre-scelte',
      'approval-draft-send', 'approval-draft-edit', 'approval-choice-turn', 'approval-choice-always'
    ]) expect(ids.has(id), id).toBe(true)
    // le scelte del menu e le azioni stanno DENTRO la card (le sonde le cliccano dalla card che contiene il testo)
    for (const card of withTestid(root, 'approvals-center-card')) {
      for (const id of ['approval-deny', 'approval-snooze']) expect(withTestid(card, id).length, `${id} nella card`).toBeGreaterThan(0)
    }
    const text = textOf(root)
    for (const t of ['Richieste, 4', 'I tuoi dati · 2', 'Invii verso fuori · 1', 'Siti nuovi · 1', 'tramite un sottoagente', 'Weekend Torino, da 2 min', 'sempre a te', 'il revisore non è sicuro', 'A amministrazione@rossi.example', 'Oggetto Fattura 214', 'Nessuna richiesta di dati tuoi, pagamenti o invii passa senza di te.']) {
      expect(text, t).toContain(t)
    }
    for (const b of all(root, (n) => n.tag === 'button')) expect(textOf(b).toLowerCase()).not.toContain('approva tutto')
  })
})

describe('DS4: il Registro — la tabella unica', () => {
  const celle = (r: HtmlNode): string[] => r.children.filter((c) => c.tag === 'td').map((c) => textOf(c))

  it('una sola DataTable anche su più date, con cinque colonne e testo a capo', () => {
    const root = renderRegistro()
    const registro = byTestid(root, 'approvals-registro')
    const tables = all(registro, (n) => n.tag === 'table')
    expect(tables).toHaveLength(1)
    for (const table of tables) {
      expectHasAll(table, ['table-fixed', 'w-full'])
      const th = all(table, (n) => n.tag === 'th')
      expect(th.map((t) => textOf(t))).toEqual(['Quando', 'Bot', 'Cosa', 'Chi ha deciso', 'Esito'])
      for (const t of th) expectHasAll(t, ['text-body', 'whitespace-nowrap', 'font-normal'])
    }
    const righe = withTestid(registro, 'approvals-registro-row')
    expect(righe).toHaveLength(REGISTRO().length)
    for (const r of righe) {
      expectHasAll(r, ['border-b', 'border-border'])
      const td = r.children.filter((c) => c.tag === 'td')
      expect(td).toHaveLength(5)
      for (const c of td) {
        expect(textOf(c).length).toBeGreaterThan(0)
        expectHasAll(c, ['py-item-pad', 'pr-btn-inset'])
        expectHasAll(c.children[0]!, ['wrap-anywhere'])
        expect(all(c, (n) => has(n, 'truncate'))).toHaveLength(0)
      }
    }
    // il testo intero al passaggio, sulle celle lunghe
    expect(ofText(righe[3]!, 'Mandare il sollecito a Rossi Srl.').attrs.title).toBe('Mandare il sollecito a Rossi Srl.')
  })

  it('ogni riga dice quando e da dove, chi, cosa e con quale esito — dal più recente; le righe vecchie lo dicono', () => {
    const righe = withTestid(byTestid(renderRegistro(), 'approvals-registro'), 'approvals-registro-row')
    expect(celle(righe[0]!)).toEqual(['12:00', 'Ricerche', 'write-file', 'Consenso', 'Consentito'])
    expect(celle(righe[1]!)).toEqual(['11:00', 'Turismo', 'Compilare il modulo.', 'Nessuno', 'Scaduta, non eseguita'])
    expect(celle(righe[2]!)).toEqual(['10:00', 'Archivio', 'Cliccare «Verifica».', 'Tu', 'Rifiutato'])
    expect(celle(righe[3]!)).toEqual(['9:00', 'Solleciti', 'Mandare il sollecito a Rossi Srl.', 'Tu', 'Consentito sempre'])
    expect(celle(righe[4]!)).toEqual([new Date(1000).toLocaleDateString('it-IT'), 'Vecchio', 'Clic vecchio.', 'Non registrato', 'decisione precedente al registro'])
    const daDove = righe.map((r) => r.children[3]!.children[0]!.attrs.title)
    expect(daDove).toEqual(['grant 12', 'senza risposta', 'dal centro', 'dalla chat', 'Non registrato'])
    const esito = (r: HtmlNode): HtmlNode => r.children[4]!.children[0]!
    expect(has(esito(righe[2]!), 'text-muted-foreground')).toBe(true)
    expect(has(esito(righe[1]!), 'text-muted-foreground')).toBe(true)
    expect(has(esito(righe[3]!), 'text-muted-foreground')).toBe(false)
    expect(has(esito(righe[0]!), 'text-muted-foreground')).toBe(false)
  })

  it('il filtro per esito occupa lo stesso posto di quello per tipo', () => {
    const root = renderRegistro()
    expect(withTestid(root, 'approvals-registro-day')).toHaveLength(0)
    const toolbar = slot(root, 'toolbar')
    const select = byTestid(toolbar, 'approvals-filters')
    expect(all(toolbar, (n) => n.tag === 'select')).toHaveLength(1)
    expect(select.tag).toBe('select')
    expect(select.parent!.children[0]).toBe(byTestid(toolbar, 'approvals-center-tabs').parent)
    expect(select.attrs['aria-label']).toBe('Filtra per esito')
    expect(select.children.map(textOf)).toEqual(['Tutti gli esiti', 'Approvate · 1', 'Rifiutate · 1', 'Scadute · 1', 'Passate da sole · 1'])
    expectHasAll(select, ['rounded-button', 'h-control', 'text-body'])
  })

  it('Consentiti sempre sotto la tabella, una riga per consenso con Revoca e la spiegazione in fondo', async () => {
    const root = renderRegistro()
    const sezione = byTestid(root, 'approvals-registro-grants')
    expect(sezione).toBe(byTestid(root, 'approvals-registro').children.at(-1))
    expect(textOf(first(sezione, (n) => n.tag === 'h3'))).toBe('Consentiti sempre')
    expect(textOf(sezione)).toMatch(/Se revochi, la volta dopo il bot torna a chiedere\.$/)
    const righe = all(sezione, (n) => has(n, 'py-row-pad'))
    expect(righe).toHaveLength(2)
    for (const r of righe) expectHasAll(r, ['flex', 'w-full', '@[420px]:items-center', '@[420px]:gap-5', 'py-row-pad'])
    expect(textOf(righe[0]!)).toContain('Alloggio · Letture di notion')
    expect(textOf(righe[1]!)).toContain('Tutti i bot')
    // il comando: il nome del consenso e, in monospazio, il suo testo
    expect(has(first(sezione, (n) => n.tag === 'code'), 'font-mono')).toBe(true)
    expect(textOf(sezione)).toContain('git status')
    const revoche = withTestid(sezione, 'grant-revoke')
    expect(revoche.map((b) => textOf(b))).toEqual(['Revoca', 'Revoca'])
    for (const b of revoche) expectHasAll(b, ['h-control', 'text-foreground', 'rounded-button', 'border-input'])
    // il gruppo del bot viene prima: la prima Revoca è la sua; poi il registro si ricarica
    ;(nativeOf(root, (n) => n.tag === 'button' && textOf(n) === 'Revoca').onClick as () => void)()
    expect(callsOf('grantRevoke').slice(-1)[0]!.args).toEqual([8])
    await new Promise((r) => setTimeout(r, 0))
    expect(callsOf('approvalsLog').length).toBeGreaterThan(0)
  })

  it('senza concessioni lo dice; finché carica lo dice (i dati arrivano dall\'api: nel render statico non arrivano)', () => {
    expect(textOf(byTestid(renderRegistro([]), 'approvals-registro-grants'))).toContain('Nessun consenso sempre attivo.')
    expect(textOf(byTestid(renderCenter({ approvalsView: 'registro' }), 'approvals-registro'))).toContain('caricamento…')
  })
})

// ==================== la coda della squadra ====================

const squadra = (): Record<string, unknown> => ({
  id: 1, name: 'Weekend Torino', description: '', createdBy: 'user', coordinatorId: 'a1',
  members: [{ agentId: 'a1', name: 'Capo', coordinator: true }, { agentId: 'a2', name: 'Turismo', coordinator: false }],
  createdAt: 1, lastMessageAt: null, autonomy: 'box'
})
const pendente = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  agentId: 'a2', agentName: 'Turismo', approvalId: 'ap-1', tool: 'fill_credential',
  phrase: 'Compilare il modulo del Museo Egizio con nome ed email.',
  category: 'dati-tuoi', why: 'fisso', when: Date.now() - 120_000, fromSubagent: false, ...over
})

function renderCoda(pending: Array<Record<string, unknown>>): HtmlNode {
  capture.els.length = 0
  setStoreStateForRender(useStore, {
    openGroupId: 1, groups: [squadra()], groupPending: pending,
    groupActivity: [{ id: 'files', count: 14, who: ['Treni', 'Alloggio', 'Turismo'] }, { id: 'pages', count: 44, who: [] }],
    groupReviewerPassed: [{ agentId: 'a1', agentName: 'Treni', tool: 'browser_click', reason: 'serve alla tua richiesta', when: 1, grantId: 5 }],
    resolveGroupApproval: vi.fn(), setApprovalsQueueOpen: vi.fn(), refreshSquadData: vi.fn()
  })
  return parseHtml(renderHtml(createElement(ApprovalsQueue)))
}

describe('DS4: la coda «Da approvare» della squadra', () => {
  it('è il guscio di DS2 (approvals-queue, larghezza unica wide) con la testata: indietro «Torna alla squadra» (approvals-back), l\'icona, il titolo e sotto la descrizione', () => {
    const root = renderCoda([])
    expectGuscio(root, 'approvals-queue', 'wide')
    const regione = byTestid(root, 'approvals-queue').parent!
    expect(regione.tag).toBe('section')
    expect(regione.attrs['aria-label']).toBe('Da approvare')
    const { head } = expectTestata(root, { testid: 'approvals-back', label: 'Torna alla squadra' })
    expect(textOf(first(head, (n) => n.tag === 'h1'))).toBe('Da approvare')
    expect(has(first(head, (n) => (n.attrs.class ?? '').includes('lucide-shield-check')), 'size-5')).toBe(true)
    expectHasAll(ofText(slot(root, 'header'), 'Weekend Torino · tutte le richieste della squadra, in un posto'), ['text-small', 'text-muted-foreground'])
    // indietro chiude la coda
    ;(nativeOf(root, (n) => n.attrs['data-testid'] === 'approvals-back').onClick as () => void)()
    expect(useStore.getState().setApprovalsQueueOpen).toHaveBeenCalledWith(false)
  })

  it('K3 (fase conversione-chat): le tre sezioni del disegno sono ListGroup (il titolo di sezione del catalogo); le richieste sono ProposalCard (approval-row: il guscio delle card in chat, tone attesa) coi bottoni del sistema; «Consenti per questa missione» solo dove Q2 la permette', () => {
    const root = renderCoda([pendente(), pendente({ approvalId: 'ap-s', category: 'sito-interattivo', tool: 'browser_click', why: 'revisore', fromSubagent: true })])
    const titoli = all(root, (n) => n.tag === 'h3')
    expect(titoli.map((h) => textOf(h))).toEqual(['Solo tu puoi decidere', 'Fatto da soli, senza chiederti', 'Lasciato passare dal revisore'])
    for (const h of titoli) expectHasAll(h, ['text-label', 'text-muted-foreground'])
    const cards = withTestid(root, 'approval-row')
    expect(cards.map((c) => c.tag)).toEqual(['div', 'div'])
    // la superficie è quella di ChatCard: raggio di superficie, respiro 16, il fondo dell'attesa, nessun bordo (non è la Card con bordo delle pagine)
    for (const c of cards) {
      expectHasAll(c, ['rounded-surface', 'px-card-inset', 'py-4', 'border-input', 'flex-col', 'gap-nav-inset'])
      expect(has(c, 'border')).toBe(true)
      expect(has(c, 'bg-card')).toBe(true)
    }
    const card = cards[0]!
    expectHasAll(ofText(card, 'Turismo'), ['font-semibold'])
    // l'etichetta di categoria è Tag (il raggio dei controlli, testo grigio), contro il bordo destro del titolo
    expectHasAll(ofText(card, 'i tuoi dati'), ['text-body', 'text-muted-foreground'])
    expect(ofText(card, 'i tuoi dati').attrs['data-slot']).toBe('tag')
    // la riga grigia sotto il nome: il quando, poi via via chi chiede e perché arriva a te (prima: un pezzo per parola)
    expect(textOf(first(card, (n) => has(n, 'text-small') && textOf(n).startsWith('2 min')))).toBe('2 min · sempre a te')
    expectHasAll(first(card, (n) => has(n, 'text-small') && textOf(n).startsWith('2 min')), ['text-small', 'text-muted-foreground'])
    expectHasAll(first(card, (n) => n.tag === 'button' && textOf(n) === 'Consenti una volta'), ['h-control', 'rounded-button', 'bg-primary'])
    expectHasAll(first(card, (n) => n.tag === 'button' && textOf(n) === 'Rifiuta'), ['h-control', 'rounded-button', 'border-input', 'text-foreground'])
    expect(withTestid(card, 'approval-mission')).toHaveLength(0)
    // la seconda: sito interattivo → la missione c'è, secondaria, col suo titolo
    const missione = withTestid(cards[1]!, 'approval-mission')
    expect(missione).toHaveLength(1)
    expectHasAll(missione[0]!, ['h-control', 'rounded-button', 'border-input'])
    expect(missione[0]!.attrs.title).toBe('Un consenso di 8 ore per tutta la squadra, solo per questo')
    // il clic decide con la resolveGroupApproval di oggi
    const sola = renderCoda([pendente()])
    ;(nativeOf(sola, (n) => n.tag === 'button' && textOf(n) === 'Consenti una volta').onClick as () => void)()
    expect(useStore.getState().resolveGroupApproval).toHaveBeenCalledWith('a2', 'ap-1', 'allow', 'once')
  })

  it('K3: «Fatto da soli» e «Lasciato passare dal revisore» sono ListGroup con righe ListRow (il filetto del gruppo, il respiro e le misure della riga di elenco); l\'annullamento è il bottone della riga (secondary sm), come dice la regola del catalogo', async () => {
    const root = renderCoda([])
    // un gruppo per sezione: tre gruppi, tre contenitori col filetto
    expect(all(root, (n) => has(n, '[&>:not([role=button]):not(:last-child)]:border-b'))).toHaveLength(3)
    const righe = all(root, (n) => has(n, 'py-row-pad'))
    expect(righe).toHaveLength(3)
    for (const r of righe) expectHasAll(r, ['flex', 'w-full', 'items-center', 'gap-row-gap', 'py-row-pad'])
    const titolo = (r: HtmlNode): string => textOf(first(r, (n) => has(n, 'truncate')))
    // K3: il conteggio è il titolo e chi l'ha fatto la riga grigia sotto (i nomi possono essere molti: si tronca il resto)
    const sotto = (r: HtmlNode): string => textOf(all(r, (n) => has(n, 'truncate'))[1]!)
    expect(righe.map(titolo)).toEqual(['14 file scritti nel computer', '44 pagine web lette', 'Treni · serve alla tua richiesta'])
    expect(sotto(righe[0]!)).toBe('Treni, Alloggio, Turismo')
    expect(sotto(righe[1]!)).toBe('—')
    const annulla = first(righe[2]!, (n) => n.tag === 'button')
    expect(textOf(annulla)).toBe('Annulla la concessione')
    expectHasAll(annulla, ['h-control-sm', 'border-input'])
    ;(nativeOf(root, (n) => n.tag === 'button' && textOf(n) === 'Annulla la concessione').onClick as () => void)()
    expect(callsOf('grantRevoke').slice(-1)[0]!.args).toEqual([5])
    await new Promise((r) => setTimeout(r, 0))
    expect(useStore.getState().refreshSquadData).toHaveBeenCalledWith({ forceBadges: true })
  })
})

// ==================== «Attività» ====================

const ATTIVITÀ = (): GlobalActivityData => ({
  tasks: [
    { id: 1, agentId: 'a-lavoro', title: 'Fatture ottobre', status: 'working', automatic: 0, createdAt: 100, updatedAt: Date.now(), summary: null },
    { id: 2, agentId: 'a-fatto', title: 'Rassegna stampa', status: 'done', automatic: 1, createdAt: 50, updatedAt: Date.now() - 3_600_000, summary: '3 link verificati e riassunti in una pagina' },
    { id: 3, agentId: 'a-fallito', title: 'Avviso Bitcoin', status: 'failed', automatic: 0, createdAt: 40, updatedAt: Date.now() - 60_000, summary: null }
  ],
  runs: [],
  waiting: ['a-attesa']
})

/** La vista aperta; senza dati iniziali mostra «caricamento…» (l'effect non gira nel render statico). */
function renderAttività(activityInitial?: GlobalActivityData): HtmlNode {
  capture.els.length = 0
  setStoreStateForRender(useStore, {
    activityOpen: true, select: vi.fn(), openTask: vi.fn(),
    agents: [agente('a-lavoro', 'Lavoro'), agente('a-fatto', 'Fatto'), agente('a-fallito', 'Fallito'), agente('a-attesa', 'Attesa')]
  })
  return parseHtml(renderHtml(createElement(ActivityPanel, activityInitial ? ({ activityInitial } as never) : undefined)))
}

describe('DS4: «Attività» (i mockup approvati il 27 dicembre 2026)', () => {
  /** The REAL handler of a row (a div with role=button: the ListRow of the catalog), as nativeOf does for buttons. */
  function nativeDivOf(root: HtmlNode, pred: (n: HtmlNode) => boolean): Record<string, unknown> {
    const divs = all(root, (n) => n.tag === 'div' && n.attrs.role === 'button')
    const i = divs.findIndex(pred)
    expect(i, 'la riga cercata').toBeGreaterThan(-1)
    const nativi = capture.els.filter((e) => e.type === 'div' && (e.props as Record<string, unknown>).role === 'button')
    expect(nativi, 'le righe rese sono quelle dell\'HTML, nello stesso ordine').toHaveLength(divs.length)
    return nativi[i]!.props
  }

  it('chiusa non c\'è; aperta è la pagina di elenco (ListPage: activity-panel, largo page: 804) con la testata: l\'indietro discreto «Torna alla chat», l\'icona Activity di 20, il titolo «Attività»', () => {
    setStoreStateForRender(useStore, { activityOpen: false })
    expect(renderHtml(createElement(ActivityPanel))).toBe('')
    const root = renderAttività()
    expectGuscio(root, 'activity-panel', 'page')
    const { head, back } = expectTestata(root, { label: 'Torna alla chat' })
    expect(back.attrs['data-testid']).toBeUndefined()
    const h1 = first(head, (n) => n.tag === 'h1')
    expect(textOf(h1)).toBe('Attività')
    expectHasAll(h1, ['text-chat', 'font-medium'])
    const icona = first(head, (n) => n.tag === 'svg' && (n.attrs.class ?? '').includes('lucide-activity'))
    expect(has(icona, 'size-5')).toBe(true)
    // indietro torna alla chat
    ;(nativeOf(root, (n) => n.tag === 'button' && n.attrs['aria-label'] === 'Torna alla chat').onClick as () => void)()
    expect(useStore.getState().activityOpen).toBe(false)
  })

  it('nel toolbar: la ricerca (SearchField, 34 px, «Cerca nei lavori») e a destra il selettore a segmenti (radiogroup «Filtro»: Tutti · Da te · Routine · Non riusciti, Tutti acceso)', () => {
    const root = renderAttività()
    const toolbar = slot(root, 'toolbar')
    const input = first(toolbar, (n) => n.tag === 'input')
    expect(input.attrs.placeholder).toBe('Cerca nei lavori')
    expectHasAll(input, ['text-body', 'outline-none'])
    expectHasAll(input.parent!, ['h-row-side', 'rounded-field', 'border-input', 'bg-popover', 'flex-1'])
    expect(has(first(toolbar, (n) => n.tag === 'svg'), 'size-4')).toBe(true)
    const seg = byTestid(toolbar, 'activity-filter')
    expect(seg.attrs.role).toBe('radiogroup')
    expect(seg.attrs['aria-label']).toBe('Filtro')
    expectHasAll(seg, ['h-row-side', 'rounded-segment', 'p-seg-pad', 'border-input'])
    const voci = all(seg, (n) => n.tag === 'button')
    expect(voci.map((v) => textOf(v))).toEqual(['Tutti', 'Da te', 'Routine', 'Non riusciti'])
    expect(voci.map((v) => v.attrs['aria-checked'])).toEqual(['true', 'false', 'false', 'false'])
    for (const [i, v] of voci.entries()) {
      expectHasAll(v, ['h-full', 'rounded-control', 'px-3', 'text-body'])
      expect(v.attrs['data-testid']).toBe(`activity-filter-${['all', 'mine', 'routines', 'failed'][i]}`)
      if (i === 0) expectHasAll(v, ['bg-secondary'])
      else expect(has(v, 'bg-secondary')).toBe(false)
    }
    // la ricerca cresce e i segmenti stanno a destra: nella barra (PageToolbar) la vista è l'ultimo elemento
    const barra = first(toolbar, (n) => has(n, 'min-h-control') && has(n, 'w-full'))
    expectHasAll(barra.children.at(-1)!, ['ml-auto'])
    expect(first(barra.children.at(-1)!, (n) => n.attrs['data-testid'] === 'activity-filter')).toBeDefined()
  })

  it('i gruppi nell\'ordine dei mockup (Aspetta te · In corso · Oggi), il titolo semplice senza il conteggio; la riga è ListRow: il volto da 24 col nome del bot, il titolo in evidenza media, sotto l\'esito in 14/20, a destra l\'ora', () => {
    const root = renderAttività(ATTIVITÀ())
    const corpo = slot(root, 'scroll')
    const titoli = all(corpo, (n) => n.tag === 'h3')
    // in cima chi aspetta e chi lavora; poi i giorni (il lavoro di un'ora fa è «Oggi», o «Ieri» se è mezzanotte passata da poco)
    expect(titoli.slice(0, 2).map(textOf)).toEqual(['Aspetta te', 'In corso'])
    for (const giorno of titoli.slice(2)) expect(['Oggi', 'Ieri']).toContain(textOf(giorno))
    for (const titolo of titoli) {
      expectHasAll(titolo, ['text-label', 'text-muted-foreground', 'px-3'])
      expect(textOf(titolo)).not.toMatch(/\d/)
    }
    const righe = all(corpo, (n) => n.tag === 'div' && n.attrs.role === 'button')
    // l'ordine è quello del modello (activityRows): chi aspetta te, chi lavora, poi per data
    expect(righe.map((r) => textOf(first(r, (n) => has(n, 'font-medium'))))).toEqual(['Attesa', 'Fatture ottobre', 'Avviso Bitcoin', 'Rassegna stampa'])
    for (const r of righe) {
      expectHasAll(r, ['flex', 'w-full', 'items-center', 'gap-row-gap', 'py-item-pad', 'px-3', 'rounded-field', 'cursor-pointer'])
      expectHasAll(r.children[0]!, ['grid', 'min-w-6', 'place-items-center'])
    }
    // il volto: 24, col nome accessibile e col testo al passaggio
    const volto = first(righe[1]!, (n) => n.tag === 'div' && n.attrs.role === 'img')
    expect(first(volto, (n) => n.tag === 'svg').attrs.width).toBe('24')
    expect(String(volto.attrs['aria-label'])).toContain('Lavoro')
    expect(volto.parent!.attrs.title).toBe('Lavoro')
    // il titolo del lavoro in evidenza media; chi non ha titolo (aspetta te) dice il nome del bot
    expectHasAll(ofText(righe[1]!, 'Fatture ottobre'), ['text-chat', 'font-medium', 'truncate'])
    // l'esito in 14/20: grigio, color attesa se aspetta te, rosso se non riuscito; una routine dice «Routine, completata»
    expectHasAll(ofText(righe[1]!, 'Al lavoro').parent!, ['text-body', 'truncate'])
    expectHasAll(ofText(righe[1]!, 'Al lavoro'), ['text-muted-foreground'])
    expectHasAll(ofText(righe[0]!, 'Ha bisogno di te'), ['text-waiting'])
    expectHasAll(ofText(righe[2]!, 'Non riuscito'), ['text-destructive'])
    expectHasAll(ofText(righe[3]!, 'Routine, completata'), ['text-muted-foreground'])
    // a destra l'ora in text-small grigio; chi aspetta te dice «adesso»
    expectHasAll(ofText(righe[0]!, 'adesso'), ['text-small', 'text-muted-foreground'])
    expect(ofText(righe[3]!, 'Routine, completata').parent!.attrs.class).not.toContain('text-small')
    // il clic sulla riga NON apre più la chat: sceglie la riga (la pagina resta aperta, nessun lavoro si apre)
    ;(nativeDivOf(root, (n) => textOf(n).includes('Fatture ottobre')).onClick as () => void)()
    expect(useStore.getState().openTask).not.toHaveBeenCalled()
    expect(useStore.getState().activityOpen).toBe(true)
    expect(byTestid(root, 'activity-detail')).toBeUndefined()
  })

  it('la colonna a destra (DetailColumn): la riga dei 46 «colonna» col titolo del lavoro e la ✕ «Chiudi la colonna», chi (volto e nome), il riassunto intero, i fatti (Inizio · Durata); «Apri la chat» chiama chi apre la chat del bot sul lavoro', async () => {
    const { ActivityColumn } = await import('../components/ActivityPanel')
    const { activityRows } = await import('../lib/activity-rows')
    const now = Date.now()
    const righe = activityRows({
      tasks: [{ id: 7, agentId: 'a-fatto', title: 'Confronto dei tre listini', status: 'done', automatic: 0, createdAt: now - 4 * 60_000, updatedAt: now - 60_000, summary: 'Per la farina conviene Rossi, 18,40 €. Per l’olio Bianchi, 36,80 €.' }],
      runs: [], waiting: []
    }, 'all', '')
    setStoreStateForRender(useStore, { activityOpen: true, agents: [agente('a-fatto', 'Fatto')] })
    const apri = vi.fn()
    const colonna = parseHtml(renderHtml(createElement(ActivityColumn, { row: righe[0]!, onClose: vi.fn(), onOpenChat: apri } as never)))
    const aside = byTestid(colonna, 'activity-detail')
    expect(aside.tag).toBe('aside')
    expect(aside.attrs['aria-label']).toBe('Confronto dei tre listini')
    expectHasAll(aside, ['page-panel', 'flex-col', 'border-l', 'border-border', 'bg-background', 'text-body'])
    const testa = first(colonna, isColHead)
    expectHasAll(testa, ['drag-region', 'h-col-head', 'shrink-0'])
    expect(testa.attrs['data-col-head']).toBe('colonna')
    expect(textOf(first(testa, (n) => n.tag === 'span'))).toBe('Confronto dei tre listini')
    const chiudi = first(testa, (n) => n.tag === 'button')
    expect(chiudi.attrs['aria-label']).toBe('Chiudi la colonna')
    expectHasAll(chiudi, ['no-drag', 'h-control-sm', 'w-control-sm'])
    // chi: il volto (nome accessibile e al passaggio) e il nome del bot
    const volto = first(aside, (n) => n.tag === 'div' && n.attrs.role === 'img')
    expect(first(volto, (n) => n.tag === 'svg').attrs.width).toBe('24')
    expect(String(volto.attrs['aria-label'])).toContain('Fatto')
    expect(volto.parent!.attrs.title).toBe('Fatto')
    expect(ofText(aside, 'Fatto')).toBeDefined()
    // il riassunto INTERO (non troncato) in 15/22
    expectHasAll(ofText(aside, 'Per la farina conviene Rossi, 18,40 €. Per l’olio Bianchi, 36,80 €.'), ['text-chat'])
    // il corpo scorre alle linee del pannello
    const corpo = first(aside, (n) => n.attrs['data-detail-column'] === 'scroll')
    expectHasAll(corpo, ['min-h-0', 'flex-1', 'overflow-y-auto'])
    expectHasAll(first(corpo, isContent), ['pt-4', 'pb-6'])
    expect(first(corpo, (n) => 'data-page-gutter' in n.attrs).attrs.class).toContain('panel-edge-scroll')
    // i fatti: Inizio · Durata (la definizione è il pezzo del catalogo); il costo non c'è: il motore non lo manda
    const dl = first(aside, (n) => n.tag === 'dl')
    expect(all(dl, (n) => n.tag === 'dt').map(textOf)).toEqual(['Inizio', 'Durata'])
    expect(all(dl, (n) => n.tag === 'dd').map(textOf)[1]).toBe('3 minuti')
    // «Apri la chat» è un Button secondario e chiama chi apre la chat sul lavoro
    const bottone = first(aside, (n) => n.tag === 'button' && textOf(n) === 'Apri la chat')
    expectHasAll(bottone, ['h-control-sm', 'border-input'])
    ;(nativeOf(colonna, (n) => n.tag === 'button' && textOf(n) === 'Apri la chat').onClick as () => void)()
    expect(apri).toHaveBeenCalledWith(righe[0])
  })

  it('con una colonna aperta la pagina le cede il posto: la radice è in riga, il corpo della pagina prende il resto e la colonna sta a destra; senza, la radice resta la colonna di sempre', async () => {
    const { ListPage } = await import('../components/ui/list-page')
    const pannello = createElement('aside', { 'data-testid': 'galleria-colonna' }, 'il dettaglio')
    const aperta = parseHtml(renderHtml(createElement(ListPage, { titolo: 'Attività', testId: 'lista-con-colonna', panel: pannello, children: 'il corpo' } as never)))
    const radice = byTestid(aperta, 'lista-con-colonna')
    expect(has(radice, 'flex-col')).toBe(false)
    expect(radice.children.map((c) => c.tag)).toEqual(['div', 'aside'])
    expectHasAll(radice.children[0]!, ['flex', 'flex-col', 'flex-1', 'min-w-0'])
    expect(slot(aperta, 'scroll').parent).toBe(radice.children[0]!)
    expect(radice.children[1]!.attrs['data-testid']).toBe('galleria-colonna')
  })

  it('senza lavori lo dice coi mockup (EmptyState: «Ancora nessun lavoro» e la sua frase; nel corpo nessuna riga, i bottoni restano quelli del toolbar); finché carica lo dice', () => {
    const vuota = renderAttività({ tasks: [], runs: [], waiting: [] })
    expect(all(slot(vuota, 'scroll'), (n) => n.tag === 'div' && n.attrs.role === 'button')).toHaveLength(0)
    expect(all(slot(vuota, 'toolbar'), (n) => n.tag === 'button')).toHaveLength(4)
    const vuoto = byTestid(vuota, 'activity-empty')
    expect(vuoto).toBeDefined()
    expectHasAll(vuoto, ['flex-col', 'items-center', 'py-empty', 'text-center'])
    expect(textOf(first(vuoto, (n) => n.tag === 'p'))).toBe('Ancora nessun lavoro')
    expect(textOf(vuoto)).toContain('I compiti dei bot e le loro routine finiscono qui.')
    expect(textOf(slot(renderAttività(), 'scroll'))).toContain('caricamento…')
  })
})

// ==================== il riquadro «+N altrove» ====================

describe('DS4: il riquadro «+N altrove» in cima alle chat', () => {
  const altrove = (n: number): ApprovalsCenterRow[] => Array.from({ length: n }, (_, i) => row({ approvalId: `ap-${i}`, squad: null, botId: 'a-altro', botName: 'Altro', when: i + 1 }))

  function renderRiquadro(approvalsAll: ApprovalsCenterRow[], excludeBotId?: string, patch: Record<string, unknown> = {}): string {
    capture.els.length = 0
    setStoreStateForRender(useStore, { approvalsAll, approvalsSnoozed: {}, approvalsOpen: false, openGroupId: null, ...patch })
    // `as never` come in approvals-registro.test.ts: createElement non inferisce le prop di un componente che le ha tutte facoltative
    return renderHtml(createElement(ApprovalsBannerElsewhere, excludeBotId === undefined ? null : ({ excludeBotId } as never)))
  }

  it('è una riga compatta (un Notice in text-body, dentro una Card: la superficie del catalogo) alla larghezza della colonna di lettura, con un\'azione Button; dentro approvals-banner c\'è un bottone (la sonda lo apre da lì)', () => {
    const root = parseHtml(renderRiquadro(altrove(2)))
    const riquadro = byTestid(root, 'approvals-banner')
    expectHasAll(riquadro, ['px-page-margin'])
    expect(first(riquadro, isContent).attrs.style).toBe('max-width:var(--w-reading)')
    const bottone = first(riquadro, (n) => n.tag === 'button')
    expect(textOf(bottone)).toBe('Apri «Da approvare»')
    expectHasAll(bottone, ['h-control-sm', 'border-input'])
    // K3 (fase conversione-chat): la superficie è Card (il catalogo: raggio di superficie, bordo, fondo card, respiro 16); dentro, il Notice in corpo e in peso 600
    const avviso = first(riquadro, (n) => 'data-notice' in n.attrs)
    expectHasAll(avviso.parent!, ['rounded-surface', 'border', 'bg-card', 'px-card-inset', 'py-4'])
    expectHasAll(avviso, ['text-body', 'text-waiting', 'font-semibold'])
    expect(textOf(avviso)).toBe('+2 altroveApri «Da approvare»')
    // l'icona: 16 px, nello slot di Notice
    expect(has(first(avviso, (n) => n.tag === 'svg'), 'size-4')).toBe(true)
  })

  it('il clic apre il centro; senza richieste altrove (o solo rinviate, o quelle del bot aperto) il riquadro non c\'è', () => {
    const root = parseHtml(renderRiquadro(altrove(3)))
    ;(nativeOf(root, (n) => n.tag === 'button').onClick as () => void)()
    expect(useStore.getState().approvalsOpen).toBe(true)
    expect(renderRiquadro(altrove(1))).not.toBe('')
    expect(renderRiquadro([])).toBe('')
    expect(renderRiquadro(altrove(1), undefined, { approvalsSnoozed: { 'ap-0': Date.now() + 60_000 } })).toBe('')
    expect(renderRiquadro(altrove(1), 'a-altro')).toBe('')
  })
})

// ==================== le classi: nessuna muta ====================

describe('DS4: le classi scritte nei file di queste pagine', () => {
  // Include the surfaces and controls that now own the page styles.
  const FILES = [
    'components/ApprovalsCenter.tsx', 'components/ApprovalsQueue.tsx', 'components/ApprovalsBanner.tsx', 'components/ActivityPanel.tsx',
    'components/ui/card.tsx', 'components/ui/select.tsx', 'components/ui/empty-state.tsx', 'components/settings/SettingsRow.tsx',
    'components/ui/detail-column.tsx', 'components/ui/list-row.tsx', 'components/ui/list-group.tsx'
  ]

  it('nessuna classe morta: ogni classe genera la sua regola nel CSS compilato da styles.css (in node un nome sbagliato tace)', async () => {
    const tokens = new Set<string>()
    for (const f of FILES) {
      const source = readFileSync(fileURLToPath(new URL(`../${f}`, import.meta.url)), 'utf8')
      // le liste di classi lette dall'AST (la stessa lettura della guardia): i commenti non contano
      for (const value of stringsOf(source)) {
        if (!isClassList(value)) continue
        for (const token of value.split(/\s+/)) if (token !== '') tokens.add(token)
      }
    }
    expect(tokens.size).toBeGreaterThan(60)
    const css = await compileRenderer([...tokens])
    expect(deadClasses(css, tokens)).toEqual([])
    // il controllo non è vuoto: un nome sbagliato lo vede
    expect(deadClasses(css, [...tokens, 'h-controlsm'])).toEqual(['h-controlsm'])
  })
})
