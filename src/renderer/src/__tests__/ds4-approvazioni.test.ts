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
const { useStore } = await import('../store')

// ---- come si guarda l'albero ----

const classes = (node: HtmlNode): string[] => (node.attrs.class ?? '').split(/\s+/).filter((c) => c !== '')
const has = (node: HtmlNode, cls: string): boolean => classes(node).includes(cls)
const all = (root: HtmlNode, pred: (n: HtmlNode) => boolean): HtmlNode[] => findAll(root, pred)
const first = (root: HtmlNode, pred: (n: HtmlNode) => boolean): HtmlNode => all(root, pred)[0]!
const byTestid = (root: HtmlNode, id: string): HtmlNode => first(root, (n) => n.attrs['data-testid'] === id)
const withTestid = (root: HtmlNode, id: string): HtmlNode[] => all(root, (n) => n.attrs['data-testid'] === id)
/** Il nodo porta TUTTE queste classi; se mancano, il messaggio dice quali e dove. */
function expectHasAll(node: HtmlNode, list: string[]): void {
  const missing = list.filter((c) => !has(node, c))
  expect(missing, `a <${node.tag} class="${node.attrs.class ?? ''}"> mancano:`).toEqual([])
}
const isContent = (n: HtmlNode): boolean => 'data-page-content' in n.attrs
const isColHead = (n: HtmlNode): boolean => 'data-col-head' in n.attrs
const slot = (root: HtmlNode, name: string): HtmlNode => first(root, (n) => n.attrs['data-page-shell'] === name)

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

function renderCenter(patch: Record<string, unknown> = {}): HtmlNode {
  capture.els.length = 0
  setStoreStateForRender(useStore, {
    approvalsAll: [] as ApprovalsCenterRow[], approvalsSnoozed: {}, approvalsOpen: true, approvalsFocusId: null, approvalsView: 'richieste',
    approvalsBannerCollapsed: false, agents: [], entries: [], activeId: 'a-turismo', groups: [], openGroupId: null,
    openLibraryId: null, approvalsQueueOpen: false, ...patch
  })
  return parseHtml(renderHtml(createElement(ApprovalsCenter)))
}

describe('DS4: «Da approvare»', () => {
  it('a named region with its title and three tabs; a click changes the tab', () => {
    const root = renderCenter({ approvalsAll: RIGHE() })
    const region = byTestid(root, 'approvals-center').parent!
    expect([region.tag, region.attrs['aria-label']]).toEqual(['section', 'Da approvare'])
    expect(textOf(first(root, (n) => n.tag === 'h1'))).toBe('Da approvare')
    const tabs = all(root, (n) => n.attrs.role === 'tab')
    expect(tabs.map((t) => [t.attrs['data-testid'], t.attrs['aria-selected']])).toEqual([['approvals-tab-richieste', 'true'], ['approvals-tab-registro', 'false'], ['approvals-tab-permessi', 'false']])
    ;(nativeOf(root, (n) => n.attrs['data-testid'] === 'approvals-tab-permessi').onClick as () => void)()
    expect(useStore.getState().approvalsView).toBe('permessi')
    expect(useStore.getState().approvalsOpen).toBe(true)
  })

  it('with nothing waiting it brings to what was decided', () => {
    const root = renderCenter()
    expect(textOf(byTestid(root, 'approvals-open-registro'))).toBe('Guarda le già decise')
    ;(nativeOf(root, (n) => n.attrs['data-testid'] === 'approvals-open-registro').onClick as () => void)()
    expect(useStore.getState().approvalsView).toBe('registro')
  })

  it('the name of the team in the card opens the team', () => {
    const root = renderCenter({ approvalsAll: RIGHE(), approvalsFocusId: 'ap-3' })
    const open = first(root, (n) => n.attrs['aria-label'] === 'Apri la squadra Fatture marzo')
    ;(nativeOf(root, (n) => n === open).onClick as () => void)()
    expect(useStore.getState().approvalsOpen).toBe(false)
    expect(useStore.getState().openGroupId).toBe(2)
  })

  it('the card: who, what and the answers in one line; amber only for what asks for attention', () => {
    const card = (id: string): HtmlNode => byTestid(renderCenter({ approvalsAll: RIGHE(), approvalsFocusId: id }), 'approvals-center-card')
    const mine = card('ap-1')
    expectHasAll(mine, ['rounded-surface', 'border', 'border-input', 'p-4', 'gap-3'])
    expect(withTestid(mine, 'approval-why')).toHaveLength(0)
    expectHasAll(byTestid(card('ap-2'), 'approval-why'), ['text-small', 'text-waiting'])
    const allow = byTestid(mine, 'approval-allow-once')
    expectHasAll(allow, ['bg-primary'])
    expect(allow.parent).toBe(mine.children.at(-1))
    expect(byTestid(mine, 'approval-deny').parent).toBe(allow.parent)
    expect(byTestid(mine, 'approval-snooze').attrs.title).toContain('Sparisce da qui')
    expectHasAll(byTestid(card('ap-3'), 'approval-draft-send'), ['bg-primary'])
    expect(textOf(renderCenter({ approvalsAll: RIGHE() }))).toContain('Nessuna richiesta di dati tuoi, pagamenti o invii passa senza di te.')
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
  it('è il guscio di DS2 (approvals-queue) largo come il centro, con la testata: indietro «Torna alla squadra» (approvals-back) e il titolo col nome della squadra', () => {
    const root = renderCoda([])
    expectGuscio(root, 'approvals-queue', 'page')
    const regione = byTestid(root, 'approvals-queue').parent!
    expect(regione.tag).toBe('section')
    expect(regione.attrs['aria-label']).toBe('Da approvare')
    const { head } = expectTestata(root, { testid: 'approvals-back', label: 'Torna alla squadra' })
    expect(textOf(first(head, (n) => n.tag === 'h1'))).toBe('Da approvare, Weekend Torino')
    // indietro chiude la coda
    ;(nativeOf(root, (n) => n.attrs['data-testid'] === 'approvals-back').onClick as () => void)()
    expect(useStore.getState().setApprovalsQueueOpen).toHaveBeenCalledWith(false)
  })

  it('le richieste sono le card del centro (approval-row), senza «Rimanda»; prima dei dettagli una scelta duratura non si offre; sotto, le due sezioni di quello che la squadra ha fatto', () => {
    const pending = [pendente(), pendente({ approvalId: 'ap-s', category: 'sito-interattivo', tool: 'browser_click', why: 'revisore', fromSubagent: true })]
    setStoreStateForRender(useStore, { approvalsAll: [] })
    const root = renderCoda(pending)
    expect(all(root, (n) => n.tag === 'h3').map((h) => textOf(h))).toEqual(['Fatto da soli, senza chiederti', 'Lasciato passare dal revisore'])
    const rows = withTestid(root, 'approval-row')
    expect(rows).toHaveLength(2)
    for (const r of rows) {
      const card = byTestid(r, 'approvals-center-card')
      expectHasAll(byTestid(card, 'approval-allow-once'), ['bg-primary'])
      expect(withTestid(card, 'approval-deny')).toHaveLength(1)
      expect(withTestid(card, 'approval-snooze')).toHaveLength(0)
      expect(withTestid(card, 'approval-altre-scelte')).toHaveLength(0)
    }
    expect(withTestid(rows[0]!, 'approval-why')).toHaveLength(0)
    expect(textOf(byTestid(rows[1]!, 'approval-why'))).toBe('Il revisore non è sicuro · tramite un sottoagente')
    // coi dettagli, per un sito e nel turno della squadra, la missione è tra le altre scelte
    setStoreStateForRender(useStore, { approvalsAll: [row({ approvalId: 'ap-s', category: 'sito-interattivo', tool: 'browser_click', why: null, meta: { squadId: 1 } })] })
    expect(withTestid(renderCoda([pending[1]!]), 'approval-choice-mission')).toHaveLength(1)
    // il clic decide per quel bot, una volta, e la riga esce subito
    setStoreStateForRender(useStore, { approvalsAll: [], resolveApproval: vi.fn() })
    const sola = renderCoda([pendente()])
    ;(nativeOf(sola, (n) => n.attrs['data-testid'] === 'approval-allow-once').onClick as () => void)()
    expect(useStore.getState().resolveApproval).toHaveBeenCalledWith('a2', 'ap-1', 'allow', 'once', 'center', undefined)
    expect(useStore.getState().groupPending).toEqual([])
  })

  it('K3: «Fatto da soli» e «Lasciato passare dal revisore» sono ListGroup con righe ListRow (il filetto del gruppo, il respiro e le misure della riga di elenco); l\'annullamento è il bottone della riga (secondary sm), come dice la regola del catalogo', async () => {
    const root = renderCoda([])
    // un gruppo per sezione: due gruppi, due contenitori col filetto
    expect(all(root, (n) => has(n, '[&>:not([role=button]):not(:last-child)]:border-b'))).toHaveLength(2)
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

describe('DS4: una pagina di elenco con la colonna a destra', () => {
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
    'components/ApprovalsCenter.tsx', 'components/CenterCard.tsx', 'components/Decisions.tsx', 'components/ui/request-card.tsx', 'components/ApprovalsQueue.tsx', 'components/ApprovalsBanner.tsx', 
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
