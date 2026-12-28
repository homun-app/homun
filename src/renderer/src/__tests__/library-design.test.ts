import './render-helper-install'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { createElement, type ComponentType } from 'react'
import { renderHtml, setStoreStateForRender, parseHtml, textOf, findAll, hasAncestor, dialogPassThroughMock, type HtmlNode } from './render-helper'
import { callsOf } from './render-helper-install'
import { compileRenderer, deadClasses, squashed } from './tailwind-compile'
import { stringsOf, isClassList } from './design-scan'
import type { LibraryPanelInitial } from '../components/LibraryPanel'
import type { LibraryItemInfo, LibraryContentInfo, Agent, TranscriptEntry } from '../../../shared/types'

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
// le finestre (conferma di Elimina, Rinomina) vivono in un Portal: passanti
vi.mock('../components/ui/dialog', () => dialogPassThroughMock())
// il menu si rende PASSANTE: il suo bottone sta nell'HTML statico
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

const { LibraryPanel } = await import('../components/LibraryPanel')
const { PageView } = await import('../components/PageView')
const { DocumentCard, SecureInputCard, ContactCard } = await import('../components/LibraryCards')
const { useStore } = await import('../store')

// ---- i modelli ----
const item = (id: string, over: Partial<LibraryItemInfo> = {}): LibraryItemInfo => ({
  id, kind: 'document', title: id, authorAgentId: 'bot', createdAt: 1, updatedAt: 3,
  pinned: false, tainted: false, currentVersion: 1, chartKind: null, fileName: null, fileSize: null, fileMime: null,
  archived: false,
  ...over
})
const DOC = item('lib_1', { title: 'Pastiera napoletana' })
const DOC2 = item('lib_2', { title: 'Ricettario — indice', pinned: true })
const CHART = item('lib_c', { kind: 'chart', title: 'Vendite Q1', chartKind: 'vega-lite' })
const FILE = item('lib_f', { kind: 'file', title: 'Grafico esportato', fileName: 'grafico.png', fileSize: 12 })
const BOT: Agent = { id: 'bot', name: 'Competitoor', description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1 } as Agent

const CONTENT: LibraryContentInfo = {
  kind: 'document', content: '# Pastiera napoletana\n\nGrano, ricotta, cidro.', svg: null,
  fileBase64: null, fileMime: null, versions: [1], authorName: 'Competitoor'
}
/** Un documento da 14 titoli: l'indice mostra i primi 12 e «Mostra tutti (14)». */
const MD_TOC = '# Pastiera napoletana\n\nGrano, ricotta, cidro.\n\n' + Array.from({ length: 14 }, (_, i) => `## Sezione ${i + 1}\n\ntesto ${i + 1}\n`).join('\n')

// ---- i render ----
function render(library = true, props: Record<string, unknown> = {}): { root: HtmlNode; html: string } {
  capture.els.length = 0
  setStoreStateForRender(useStore, {
    openLibraryId: library ? '' : null,
    openPageInfo: library ? null : { id: (props.initial as { id?: string } | undefined)?.id ?? 'lib_1', from: 'chat', title: '', version: 0 },
    agents: [BOT], activeId: 'bot'
  })
  const html = renderHtml(createElement(library ? LibraryPanel : PageView, props as never))
  return { root: parseHtml(html), html }
}
/** La Libreria (la lista). */
const renderLibrary = (initial: Record<string, unknown> = {}): { root: HtmlNode; html: string } => render(true, { initial })
/** La vista di UNA voce della Libreria. */
const renderItemView = (id: string, initial: LibraryPanelInitial = {}): { root: HtmlNode; html: string } => {
  capture.els.length = 0
  setStoreStateForRender(useStore, { openLibraryId: id, openPageInfo: null, agents: [BOT], activeId: 'bot' })
  const html = renderHtml(createElement(LibraryPanel, { initial }))
  return { root: parseHtml(html), html }
}
/** Il documento aperto, venendo dalla Libreria o dalla chat. */
const renderPage = (initial: Record<string, unknown> = {}, from: 'chat' | 'library' = 'library'): { root: HtmlNode; html: string } => {
  capture.els.length = 0
  setStoreStateForRender(useStore, {
    openPageInfo: { id: initial.id ?? 'lib_1', from, title: '', version: 0 }, openLibraryId: null, agents: [BOT], activeId: 'bot'
  })
  const html = renderHtml(createElement(PageView, { initial } as never))
  return { root: parseHtml(html), html }
}
/** Una card della chat (il messaggio del bot sta nel meta della entry). */
const renderCard = (card: ComponentType<{ entry: TranscriptEntry }>, message: unknown): { root: HtmlNode; html: string } => {
  capture.els.length = 0
  setStoreStateForRender(useStore, { openLibraryId: null, openPageInfo: null, agents: [BOT], activeId: 'bot' })
  const entry: TranscriptEntry = { id: 1, agentId: 'bot', kind: 'send-message', role: 'assistant', content: '', meta: { message }, createdAt: 1 }
  const html = renderHtml(createElement(card, { entry }))
  return { root: parseHtml(html), html }
}

// ---- le domande sull'HTML ----
const has = (node: HtmlNode, token: string): boolean => (node.attrs.class ?? '').split(/\s+/).includes(token)
/** Il nodo porta TUTTE queste classi (il messaggio dice quale manca). */
const hasAll = (node: HtmlNode, tokens: string[]): void => {
  for (const token of tokens) expect(has(node, token), `«${token}» manca in «${node.attrs.class ?? ''}»`).toBe(true)
}
const byId = (root: HtmlNode, id: string): HtmlNode[] => findAll(root, (n) => n.attrs['data-testid'] === id)
const bySlot = (root: HtmlNode, slot: string): HtmlNode[] => findAll(root, (n) => n.attrs['data-page-shell'] === slot)
const buttonsIn = (node: HtmlNode): HtmlNode[] => findAll(node, (n) => n.tag === 'button')
const svgsIn = (node: HtmlNode): HtmlNode[] => findAll(node, (n) => n.tag === 'svg')
/** La testata della pagina (la riga dei 46 che la sonda riconosce da data-col-head). */
const head = (root: HtmlNode): HtmlNode => findAll(root, (n) => n.attrs['data-col-head'] === 'pagina')[0]!
/** Le colonne del contenuto dentro un contenitore che scorre: UNA per scorrimento (la sonda la trova da data-page-content). */
const columnsOf = (scroller: HtmlNode): HtmlNode[] => findAll(scroller, (n) => 'data-page-content' in n.attrs)
/** Il bottone che apre una voce, dentro la sua scheda o riga. */
const openButtonIn = (node: HtmlNode): HtmlNode => findAll(node, (n) => (n.attrs['data-testid'] ?? '').startsWith('library-open-'))[0]!
const el = (id: string) => capture.els.find((e) => e.props['data-testid'] === id)
const click = async (id: string): Promise<void> => {
  const props = el(id)?.props
  expect(props, `elemento con data-testid="${id}"`).toBeTruthy()
  ;(props!.onClick as (e?: unknown) => unknown)({ preventDefault() {}, stopPropagation() {} })
  await new Promise((r) => setTimeout(r, 0))
}

beforeEach(() => { capture.els.length = 0 })

describe('DS4 Libreria: il guscio (PageShell, larghezza «wide»)', () => {
  it('la radice è il guscio: il testid resta su di lei, sta sopra la chat (z-20) ed è no-drag', () => {
    const { root } = renderLibrary({ items: [DOC] })
    const shell = byId(root, 'library-panel')[0]!
    expect(shell.attrs['data-page-shell']).toBe('root')
    hasAll(shell, ['no-drag', 'absolute', 'inset-0', 'z-20', 'bg-background'])
    // UNA radice sola con quel testid (lo cerca la sonda per misurare l'area)
    expect(byId(root, 'library-panel')).toHaveLength(1)
  })

  it('il corpo scorre sotto la testata e contiene una colonna centrata con i margini della Libreria', () => {
    const { root } = renderLibrary({ items: [DOC] })
    const shell = byId(root, 'library-panel')[0]!
    const area = shell.children[0]!
    expect(area.children.map((c) => c.attrs['data-page-shell'])).toEqual(['header', 'scroll'])
    const scroll = bySlot(root, 'scroll')[0]!
    expect(scroll.parent).toBe(area)
    hasAll(scroll, ['flex-1', 'min-h-0', 'overflow-y-auto'])
    const columns = columnsOf(scroll)
    expect(columns).toHaveLength(1)
    hasAll(columns[0]!, ['mx-auto', 'w-full', 'flex', 'flex-col', 'gap-5', 'pt-5', 'pb-10'])
    expect(columns[0]!.attrs.style).toContain('max-width:var(--w-wide)')
    hasAll(columns[0]!.parent!, ['w-full', 'min-w-0', 'px-page-margin', '@max-[900px]:px-page-margin-narrow'])
  })

  it('la vista di una voce (un grafico, un file, lo storico di un documento) è lo stesso guscio, con lo stesso testid alla radice', () => {
    const { root } = renderItemView('lib_c')
    const shell = byId(root, 'library-panel')[0]!
    expect(shell.attrs['data-page-shell']).toBe('root')
    hasAll(shell, ['no-drag', 'absolute', 'inset-0', 'z-20'])
    expect(columnsOf(bySlot(root, 'scroll')[0]!)[0]!.attrs.style).toContain('max-width:var(--w-wide)')
  })
})

describe('DS4 Libreria: la testata', () => {
  it('è la testata di PageHeader sulla riga dei 46 (la fascia che trascina la finestra), larga quanto l’area: il titolo a sinistra, le azioni al bordo destro', () => {
    const { root } = renderLibrary({ items: [DOC] })
    const h = head(root)
    hasAll(h, ['drag-region', 'h-col-head', 'shrink-0', 'items-center'])
    // la testata sta nello slot «header» del guscio (fra lei e lo slot, la radice di PageHeader)
    expect(h.parent!.parent!.attrs['data-page-shell']).toBe('header')
    // nessuna colonna centrata dentro: la riga è la testata stessa, larga quanto l'area, col filetto sotto
    expect(findAll(h, (n) => 'data-page-gutter' in n.attrs)).toHaveLength(0)
    hasAll(h, ['flex', 'border-b', 'border-border', 'pl-5', 'pr-3'])
    hasAll(findAll(h, (n) => n.tag === 'h1')[0]!, ['min-w-0', 'flex-1'])
  })

  it('mostra il ritorno alla chat, il titolo e Archiviati nella fascia trascinabile', () => {
    const { root } = renderLibrary({ items: [DOC] })
    const h = head(root)
    const buttons = buttonsIn(h)
    expect(buttons.map((b) => b.attrs['aria-label'] ?? textOf(b))).toEqual(['Torna alla chat', 'Archiviati'])
    expect(buttonsIn(root)[0]).toBe(buttons[0])
    hasAll(buttons[0]!, ['h-control-sm', 'no-drag'])
    hasAll(buttons[1]!, ['h-control', 'no-drag', 'rounded-button'])
    expect(buttons[1]!.attrs['aria-pressed']).toBe('false')
    expect(svgsIn(h).filter((n) => !hasAncestor(n, (p) => p.tag === 'button'))).toHaveLength(0)
    const titles = findAll(h, (n) => n.tag === 'h1')
    expect(titles.map(textOf)).toEqual(['Libreria'])
    hasAll(titles[0]!, ['text-chat', 'font-medium'])
    expect(findAll(h, (n) => n.tag === 'select' || n.tag === 'input')).toHaveLength(0)
    const back = capture.els.find((e) => e.type === 'button' && e.props['aria-label'] === 'Torna alla chat')!
    ;(back.props.onClick as () => void)()
    expect(useStore.getState().openLibraryId).toBeNull()
  })
})

describe('Libreria, ricerca e filtri', () => {
  it('mantiene i file delle altre chat dopo i documenti e riusa quello della squadra giusta', () => {
    const file = { group: 7, root: 91, index: 2, team: 'Acquisti', createdAt: 1, file: { name: 'Listino.pdf', size: 12 } }
    const { root } = renderLibrary({ items: [DOC], uploads: [file] })
    const column = columnsOf(bySlot(root, 'scroll')[0]!)[0]!
    const files = column.children.at(-1)!
    expect(files.attrs['aria-label']).toBe('File della chat')
    expect(textOf(files)).toContain('Acquisti')
    expect(textOf(files)).toContain('Listino.pdf')
    expect(textOf(files)).toContain('Vai al messaggio')
    const reuse = capture.els.find((e) => e.type === 'button' && e.props['aria-label'] === 'Riusa nella chat · Listino.pdf')!
    ;(reuse.props.onClick as () => void)()
    expect(useStore.getState().openGroupId).toBe(file.group)
    expect(useStore.getState().openLibraryId).toBeNull()
    expect(useStore.getState().fileIntent).toEqual({ file, action: 'reuse' })
    setStoreStateForRender(useStore, { openGroupId: null, fileIntent: undefined })
  })

  it('la ricerca, i due filtri e la vista sono in ordine sopra le voci e scorrono insieme', () => {
    for (const view of ['grid', 'list']) {
      const { root } = renderLibrary({ items: [DOC], view })
      const column = columnsOf(bySlot(root, 'scroll')[0]!)[0]!
      const bar = column.children[0]!
      hasAll(bar, ['flex', 'gap-2', 'flex-wrap', 'items-center'])
      const [field, bot, kind, toggle] = bar.children
      expect(bar.children).toHaveLength(4)
      expect(byId(field!, 'library-search')[0]!.attrs.placeholder).toBe('Cerca per titolo')
      hasAll(field!, ['flex-1', 'min-w-45', 'h-row-side', 'rounded-field', 'border-input', 'bg-popover'])
      hasAll(svgsIn(field!)[0]!, ['size-4'])
      expect([bot, kind].map((n) => n!.tag)).toEqual(['select', 'select'])
      expect([bot, kind].map((n) => n!.attrs['aria-label'])).toEqual(['Bot', 'Tipo'])
      expect(bot!.children.map(textOf)).toEqual(['Tutti i bot', 'Competitoor'])
      expect(kind!.children.map(textOf)).toEqual(['Tutti i tipi', 'Pagine', 'Grafici', 'File'])
      for (const menu of [bot, kind]) hasAll(menu!, ['w-auto', 'h-control', 'rounded-button', 'border-input'])
      expect(toggle!.attrs['aria-label']).toBe('Vista')
      hasAll(toggle!, ['rounded-segment', 'p-seg-pad', 'h-row-side'])
      expect(buttonsIn(toggle!).map(textOf)).toEqual(['Griglia', 'Elenco'])
      expect(buttonsIn(toggle!).filter((b) => b.attrs['aria-checked'] === 'true').map(textOf)).toEqual([view === 'grid' ? 'Griglia' : 'Elenco'])
      for (const mode of ['grid', 'list']) expect(el('library-' + mode)!.props.onClick).toBeTypeOf('function')
      expect(openButtonIn(column.children[1]!).attrs['data-testid']).toBe('library-open-lib_1')
    }
  })

  it('distingue il caricamento, il primo avvio, la ricerca senza risultati e gli archivi vuoti', () => {
    const loading = renderLibrary().root
    expect(textOf(loading)).toContain('Caricamento…')
    expect(textOf(loading)).not.toContain('Ancora nessun documento')
    const empty = renderLibrary({ items: [] }).root
    expect(textOf(bySlot(empty, 'scroll')[0]!)).toContain('Ancora nessun documento')
    expect(textOf(empty)).toContain('Quello che i bot scrivono per te arriva qui.')
    expect(byId(empty, 'library-search')).toHaveLength(0)
    expect(byId(empty, 'library-filter-archived')).toHaveLength(1)
    const noMatches = renderLibrary({ items: [], query: 'xyz' }).root
    expect(textOf(noMatches)).toContain('Nessun risultato')
    expect(textOf(noMatches)).not.toContain('Ancora nessun documento')
    expect(byId(noMatches, 'library-search')[0]!.attrs.value).toBe('xyz')
    expect(textOf(renderLibrary({ items: [], archived: true }).root)).toContain('Nessun documento archiviato.')
  })
})

describe('Libreria, griglia', () => {
  it('ordina i fissati per primi e dispone le schede su colonne da almeno 200 px', async () => {
    const { root } = renderLibrary({ items: [DOC, DOC2] })
    const cards = byId(root, 'library-card')
    expect(cards.map((c) => c.attrs['data-id'])).toEqual(['lib_2', 'lib_1'])
    const grid = cards[0]!.parent!
    hasAll(grid, ['grid', 'gap-side-group'])
    const css = squashed(await compileRenderer(grid.attrs.class!.split(' ')))
    expect(css).toContain('--spacing: 0.25rem;')
    expect(css).toContain('--spacing-side-group: 14px;')
    expect(css).toContain('--w-wide: 924px;')
    expect(css).toMatch(/grid-template-columns: repeat\(auto-fill,\s*minmax\(min\(100%,\s*calc\(var\(--spacing\)\s*\*\s*50\)\),\s*1fr\)\)/)
    for (const card of cards) {
      hasAll(card, ['relative', 'flex', 'flex-col', 'rounded-menu'])
      const open = openButtonIn(card)
      expect(open.tag).toBe('button')
      expect(open.parent).toBe(card)
      hasAll(open, ['flex-col', 'w-full', 'text-start', 'border-input', 'rounded-menu', 'p-0', 'overflow-hidden'])
    }
  })

  it('mostra il foglio, poi il titolo su una riga e il bot con la data', () => {
    const { root } = renderLibrary({ items: [{ ...DOC2, updatedAt: Date.now() }] })
    const open = byId(root, 'library-open-lib_2')[0]!
    expect(open.children).toHaveLength(2)
    const [preview, caption] = open.children
    expect(svgsIn(preview!)[0]!.attrs.viewBox).toBe('0 0 140 84')
    hasAll(caption!, ['border-t', 'px-3', 'py-item-pad'])
    const [title, meta] = caption!.children
    hasAll(title!, ['text-body', 'font-medium'])
    const label = title!.children.at(-1)!
    hasAll(label, ['truncate'])
    expect(textOf(label)).toBe(DOC2.title)
    expect(label.attrs.title).toBe(DOC2.title)
    expect(textOf(meta!)).toBe('Competitoor, oggi')
    hasAll(meta!, ['text-small', 'text-muted-foreground'])
  })

  it('la stella compare solo sul fissato e gli avvisi hanno icone', () => {
    const { root, html } = renderLibrary({ items: [{ ...DOC2, tainted: true }, DOC] })
    expect(html).not.toMatch(/[★⚠↩]/)
    const stars = svgsIn(root).filter((n) => n.attrs['aria-label'] === 'Fissato')
    expect(stars).toHaveLength(1)
    expect(hasAncestor(stars[0]!, (n) => n.attrs['data-testid'] === 'library-open-lib_2')).toBe(true)
    hasAll(stars[0]!, ['size-4', 'fill-current', 'text-muted-foreground'])
  })

  it('il «⋯» della scheda è il bottone tondo da 32 di Button, no-drag, in alto a destra — e senza ombra (dopo un clic del mouse nessun anello)', () => {
    const { root } = renderLibrary({ items: [DOC] })
    const trigger = byId(root, 'library-menu-grid-lib_1')[0]!
    hasAll(trigger, ['h-control-sm', 'w-control-sm', 'rounded-control', 'no-drag'])
    // il contenitore del menu (sopra il bottone e il menu passante dei test) è quello inchiodato all'angolo della scheda
    hasAll(trigger.parent!.parent!.parent!, ['absolute', 'top-2', 'right-2'])
    expect((trigger.attrs.class ?? '').split(/\s+/).filter((c) => /^(shadow|ring)/.test(c))).toEqual([])
  })
})

describe('DS4 Libreria: la lista', () => {
  it('le righe hanno il foglio da 48 px, titolo, bot e data a destra', () => {
    const { root } = renderLibrary({ items: [DOC, CHART, FILE], view: 'list' })
    const rows = byId(root, 'library-row')
    expect(rows.map((r) => r.attrs['data-id'])).toEqual(['lib_1', 'lib_c', 'lib_f'])
    hasAll(rows[0]!.parent!, ['flex-col', 'gap-1'])
    for (const [index, row] of rows.entries()) {
      const open = openButtonIn(row)
      expect(open.tag).toBe('button')
      hasAll(open, ['w-full', 'items-center', 'gap-row-gap', 'px-3', 'py-item-pad', 'rounded-field'])
      const [preview, text, date] = open.children
      hasAll(preview!, ['w-12', 'border-input', 'overflow-hidden'])
      hasAll(text!.children[0]!, ['text-chat', 'font-medium'])
      expect(textOf(text!.children[0]!)).toBe([DOC, CHART, FILE][index]!.title)
      hasAll(text!.children[1]!, ['truncate', 'text-body', 'text-muted-foreground'])
      expect(textOf(text!.children[1]!)).toBe('Competitoor')
      hasAll(date!, ['text-small', 'text-muted-foreground'])
      expect(textOf(date!)).toMatch(/^\d+ \w+$/)
    }
  })

  it('la casella di selezione e il «⋯» stanno FUORI dal bottone che apre; il bottone ha l\'evento del clic (⌘/Ctrl/Maiusc) e il mousedown della selezione', () => {
    const { root } = renderLibrary({ items: [DOC], view: 'list' })
    const row = byId(root, 'library-row')[0]!
    const open = byId(root, 'library-open-lib_1')[0]!
    expect(open.parent).toBe(row)
    expect(byId(root, 'library-select-lib_1')[0]!.parent).toBe(row)
    const menu = byId(root, 'library-menu-list-lib_1')[0]!
    // (un bottone dentro un altro non è HTML valido, e il clic sul menu aprirebbe la voce)
    expect(hasAncestor(menu, (n) => n === open)).toBe(false)
    expect(hasAncestor(menu, (n) => n === row)).toBe(true)
    const props = el('library-open-lib_1')!.props
    expect(props.onClick).toBeTypeOf('function')
    expect(props.onMouseDown).toBeTypeOf('function')
  })

  it('una voce che viene da dati esterni: l\'icona dell\'avviso al posto del «⚠», col testo «esterno» e il suggerimento di prima', () => {
    const { root, html } = renderLibrary({ items: [{ ...DOC, tainted: true, currentVersion: 3 }], view: 'list' })
    expect(html).not.toContain('⚠')
    const badge = findAll(root, (n) => n.attrs.title === 'Proveniente da dati esterni')[0]!
    expect(textOf(badge)).toBe('esterno')
    hasAll(badge, ['text-destructive'])
    hasAll(svgsIn(badge)[0]!, ['size-4'])
  })
})

describe('DS4 Libreria: i dialoghi', () => {
  it('la larghezza è quella del dialogo (niente più max-w-sm scritto a mano), il titolo usa DialogTitle così com\'è, il campo usa la misura dei campi, le azioni sono Button', () => {
    const conferma = renderLibrary({ items: [DOC], confirmDeleteId: 'lib_1' }).root
    const dialog = byId(conferma, 'library-delete-confirm')[0]!
    expect(dialog.attrs.class ?? '').not.toMatch(/max-w-/)
    const dialogTitle = findAll(dialog, (n) => n.attrs['data-mock'] === 'dialog-title')[0]!
    expect(dialogTitle).toBeDefined()
    expect(dialogTitle.attrs.class ?? '').not.toMatch(/\b(font-display|text-(?:page|title))\b/)
    // Annulla è secondario, Elimina distruttivo (pieno: è l'azione che non si annulla)
    hasAll(byId(conferma, 'library-delete-confirm-cancel')[0]!, ['h-control', 'rounded-button', 'border-input'])
    hasAll(byId(conferma, 'library-delete-confirm-ok')[0]!, ['h-control', 'border-input', 'text-destructive'])

    const rinomina = renderLibrary({ items: [DOC], rename: { id: 'lib_1', title: 'Pastiera della domenica' } }).root
    hasAll(byId(rinomina, 'library-rename-input')[0]!, ['h-field', 'w-full', 'rounded-field', 'text-body'])
    hasAll(byId(rinomina, 'library-rename-cancel')[0]!, ['border-input'])
    // Salva è l'azione principale: una pillola
    hasAll(byId(rinomina, 'library-rename-save')[0]!, ['rounded-button', 'bg-primary'])
  })
})

describe('Libreria, colonna del documento', () => {
  it('esporta la versione in lettura e permette di ripristinarla senza sovrascrivere la nuova', async () => {
    const { root } = renderItemView(DOC.id, {
      items: [{ ...DOC, currentVersion: 2 }],
      content: { ...CONTENT, versions: [1, 2] }, version: 1
    })
    const panel = byId(root, 'page-view')[0]!
    expect(textOf(byId(panel, 'page-version')[0]!)).toBe('Versione 1 di Competitoor')
    expect(buttonsIn(panel).filter((b) => b.attrs['aria-pressed'] === 'true').map(textOf)).toEqual(['v1'])
    expect(buttonsIn(panel).map(textOf)).toContain('Ripristina v1 come nuova versione')
    const before = callsOf('libraryRestoreVersion').length
    await click('library-view-export-pdf')
    expect(callsOf('libraryExport').at(-1)!.args).toEqual([DOC.id, 'pdf', 1])
    expect(callsOf('libraryRestoreVersion')).toHaveLength(before)
  })

  it('mantiene la Libreria accanto alla colonna e chiude solo il documento', () => {
    const { root } = renderItemView('lib_c')
    const shell = byId(root, 'library-panel')[0]!
    const panel = byId(root, 'page-view')[0]!
    expect(panel.tag).toBe('aside')
    expect(shell.children[1]).toBe(panel)
    hasAll(panel, ['page-panel', 'border-l', 'flex-col'])
    expect(textOf(head(root))).toContain('Libreria')
    const close = buttonsIn(panel).find((b) => b.attrs['aria-label'] === 'Chiudi il pannello')!
    hasAll(close, ['h-control-sm', 'w-control-sm', 'no-drag'])
    expect(textOf(panel)).toContain('Caricamento…')
    const button = capture.els.find((e) => e.type === 'button' && e.props['aria-label'] === 'Chiudi il pannello')!
    ;(button.props.onClick as () => void)()
    expect(useStore.getState().openLibraryId).toBe('')
  })

  it('mostra una sola copia del titolo nel corpo, la versione, il documento e la richiesta al bot', () => {
    const { root } = renderItemView(DOC.id, { items: [DOC], view: 'list', content: CONTENT })
    const panel = byId(root, 'page-view')[0]!
    expect(byId(root, 'library-open-lib_1')[0]!.attrs['aria-expanded']).toBe('true')
    const h = findAll(panel, (n) => n.attrs['data-col-head'] === 'colonna')[0]!
    expect(textOf(byId(h, 'page-title-pill')[0]!)).toBe(DOC.title)
    expect(buttonsIn(h).map((b) => b.attrs['aria-label'])).toEqual(['Esporta', 'Altre azioni', 'Chiudi il pannello'])
    const scroll = findAll(panel, (n) => n.attrs['data-detail-column'] === 'scroll')[0]!
    expect(textOf(scroll).split(DOC.title)).toHaveLength(2)
    hasAll(byId(scroll, 'page-title')[0]!, ['text-title', 'font-semibold'])
    expect(textOf(byId(scroll, 'page-version')[0]!)).toMatch(/^Versione 1, aggiornata il \d+ \w+ da Competitoor$/)
    expect(textOf(scroll)).toContain('Grano, ricotta, cidro.')
    expect(byId(scroll, 'library-request')[0]!.attrs.placeholder).toBe('Chiedi a Competitoor di cambiarlo')
    const send = byId(scroll, 'library-send')[0]!
    expect(send.attrs['aria-label']).toBe('Invia')
    // the one of the chat: round, and grey until something is written
    expect(send.attrs.disabled).toBeDefined()
    hasAll(send, ['rounded-full', 'disabled:bg-border'])
  })
})

describe('DS4 il documento aperto: il guscio e la testata', () => {
  it('PageShell alla larghezza «reading», sopra la chat (z-20), col testid sulla radice e UNA colonna centrata da 720: via max-w-[720px] e pt-[76px] scritti a mano', () => {
    const { root, html } = renderPage({ content: CONTENT, item: DOC })
    const shell = byId(root, 'page-view')[0]!
    expect(shell.attrs['data-page-shell']).toBe('root')
    hasAll(shell, ['absolute', 'inset-0', 'z-20', 'no-drag'])
    expect(shell.children.map((c) => c.attrs['data-page-shell'])).toEqual(['header', 'scroll'])
    const columns = columnsOf(bySlot(root, 'scroll')[0]!)
    expect(columns).toHaveLength(1)
    expect(columns[0]!.attrs.style).toContain('max-width:var(--w-reading)')
    hasAll(columns[0]!, ['mx-auto', 'flex', 'flex-col', 'gap-block'])
    for (const gone of ['max-w-[720px]', 'pt-[76px]']) expect(html).not.toContain(gone)
  })

  it('DS3 — la testata va da bordo a bordo: il titolo parte da sinistra e «Esporta» e il «⋯» arrivano al bordo destro', () => {
    const { root } = renderPage({ content: CONTENT, item: DOC })
    const h = head(root)
    hasAll(h, ['drag-region', 'h-col-head'])
    expect(findAll(h, (n) => 'data-page-gutter' in n.attrs)).toHaveLength(0)
    const row = h
    // in fondo alla riga: il titolo che prende lo spazio, poi le azioni — che così restano attaccate al bordo destro
    const actions = row.children[row.children.length - 1]!
    expect(has(actions, 'shrink-0') && actions.children.length >= 2).toBe(true)
    expect(has(row.children[row.children.length - 2]!, 'flex-1')).toBe(true)
    // e le azioni sono «Esporta» e il «⋯», in quest'ordine
    expect(buttonsIn(actions).map((b) => b.attrs['data-testid'])).toEqual(['page-export', 'library-menu-page-lib_1'])
  })

  it('indietro è il PRIMO bottone (page-close, l\'aria-label di oggi secondo da dove si viene, da 32, no-drag); poi il titolo del documento nella pillola delle sonde; a destra «Esporta» e il «⋯», da 32', () => {
    const casi: Array<[ReturnType<typeof renderPage>, string]> = [
      [renderPage({ content: CONTENT, item: DOC }, 'library'), 'Torna alla libreria'],
      [renderPage({ content: CONTENT, item: DOC }, 'chat'), 'Torna alla chat']
    ]
    for (const [{ root }, label] of casi) {
      const h = head(root)
      const [back, ...rest] = buttonsIn(h)
      expect(back!.attrs['data-testid']).toBe('page-close')
      expect(back!.attrs['aria-label']).toBe(label)
      // il primo bottone della pagina: lo preme la sonda (e una sonda di squadra: page-view button)
      expect(buttonsIn(root)[0]).toBe(back)
      for (const b of buttonsIn(h)) {
        expect(has(b, 'no-drag'), `no-drag su «${b!.attrs['data-testid'] ?? ''}»`).toBe(true)
        expect(has(b, 'h-control-sm'), `32 px su «${b!.attrs['data-testid'] ?? ''}»`).toBe(true)
      }
      expect(rest.map((b) => b.attrs['data-testid'])).toEqual(['page-export', 'library-menu-page-lib_1'])
      const pill = byId(root, 'page-title-pill')[0]!
      expect(textOf(pill)).toBe('Pastiera napoletana')
      expect(hasAncestor(pill, (n) => n.tag === 'h1')).toBe(true)
    }
  })

  it('«indietro» torna da dove si veniva: in Libreria se veniva di lì, in chat altrimenti', async () => {
    renderPage({ content: CONTENT, item: DOC }, 'library')
    await click('page-close')
    expect(useStore.getState().openPageInfo).toBeNull()
    expect(useStore.getState().openLibraryId).toBe('')
    renderPage({ content: CONTENT, item: DOC }, 'chat')
    await click('page-close')
    expect(useStore.getState().openPageInfo).toBeNull()
    expect(useStore.getState().openLibraryId).toBeNull()
  })
})

describe('DS4 il documento aperto: il corpo', () => {
  it('il titolo del documento in h1 (font-display, text-page, semibold), la riga della versione text-caption grigia, l\'indice in una scheda rounded-surface con le voci text-body', () => {
    const { root } = renderPage({ content: { ...CONTENT, content: MD_TOC }, item: DOC })
    const h1 = byId(root, 'page-title')[0]!
    expect(h1.tag).toBe('h1')
    expect(textOf(h1)).toBe('Pastiera napoletana')
    hasAll(h1, ['font-display', 'text-page', 'font-semibold'])
    const version = byId(root, 'page-version')[0]!
    expect(version.tag).toBe('button')
    expect(textOf(version)).toContain('versione 1')
    hasAll(version, ['text-caption', 'text-muted-foreground'])
    const toc = byId(root, 'page-toc')[0]!
    expect(toc.tag).toBe('nav')
    hasAll(toc, ['rounded-surface'])
    const items = byId(root, 'page-toc-item')
    expect(items).toHaveLength(12)
    for (const item of items) {
      expect(item.tag).toBe('button')
      hasAll(item, ['text-body'])
    }
    hasAll(byId(root, 'page-toc-all')[0]!, ['text-small'])
    expect(textOf(byId(root, 'page-toc-all')[0]!)).toBe('Mostra tutti (14)')
  })

  it('gli avvisi sono righe con un\'ICONA lucide (16 px) al posto del «⚠»: la pagina da dati esterni (rossa, text-small) e quella archiviata, con «Ripristina»', async () => {
    const { root, html } = renderPage({ content: CONTENT, item: { ...DOC, tainted: true, archived: true } })
    expect(html).not.toContain('⚠')
    const tainted = byId(root, 'page-tainted')[0]!
    expect(textOf(tainted)).toBe('Proveniente da dati esterni')
    hasAll(tainted, ['text-small', 'text-destructive'])
    hasAll(svgsIn(tainted)[0]!, ['size-4'])
    const archived = byId(root, 'page-archived-notice')[0]!
    expect(textOf(archived)).toContain('Archiviata')
    hasAll(archived, ['text-small'])
    hasAll(svgsIn(archived)[0]!, ['size-4'])
    expect(byId(root, 'page-restore')[0]!.tag).toBe('button')
    await click('page-restore')
    expect(callsOf('libraryArchive').at(-1)!.args).toEqual(['lib_1', false])
    // senza avvisi non c'è nessuna riga
    const pulita = renderPage({ content: CONTENT, item: DOC }).root
    for (const id of ['page-tainted', 'page-archived-notice', 'page-restore']) expect(byId(pulita, id), id).toHaveLength(0)
  })
})

describe('DS4 la scheda del documento in chat', () => {
  const openOf = (): { type: unknown; props: Record<string, unknown> } => capture.els.find((e) => e.type === 'button' && String(e.props.className ?? '').includes('rounded-surface'))!

  it('è LA STESSA scheda della Libreria: rounded-surface col bordo, il titolo in due righe, l\'anteprima in quattro, l\'etichetta in fondo — e il primo bottone della scheda apre la pagina dalla chat', () => {
    const { root, html } = renderCard(DocumentCard, { type: 'document', id: 'lib_1', title: 'Pastiera napoletana', version: 2 })
    const card = byId(root, 'page-card')[0]!
    // la larghezza la decide la colonna della chat: non più una max-w-3xl scritta qui
    expect(card.attrs.class ?? '').not.toMatch(/max-w-/)
    const open = buttonsIn(card)[0]!
    expect(buttonsIn(root)).toHaveLength(1)
    hasAll(open, ['flex', 'flex-col', 'rounded-surface', 'border', 'bg-card', 'p-4', 'text-left'])
    const title = findAll(open, (n) => has(n, 'line-clamp-2'))[0]!
    expect(textOf(title)).toBe('Pastiera napoletana')
    hasAll(title, ['text-body', 'font-medium'])
    // l'anteprima DENTRO la scheda (lo cerca così la sonda di fase pagine)
    const preview = byId(root, 'page-card-preview')[0]!
    expect(hasAncestor(preview, (n) => n === card)).toBe(true)
    hasAll(preview, ['line-clamp-4', 'text-small', 'text-muted-foreground'])
    const label = byId(root, 'page-card-label')[0]!
    hasAll(label, ['text-caption', 'text-muted-foreground'])
    expect(textOf(label)).toBe('Pagina · versione 2')
    // il clic apre la pagina DALLA CHAT (il VERO handler del bottone della scheda)
    const onClick = openOf().props.onClick as () => void
    onClick()
    expect(useStore.getState().openPageInfo).toMatchObject({ id: 'lib_1', from: 'chat' })
    // alla prima versione l'etichetta è sola («Pagina»: lo cerca così una sonda di fase pagine)
    expect(textOf(byId(renderCard(DocumentCard, { type: 'document', id: 'lib_9', title: 'T', version: 1 }).root, 'page-card-label')[0]!)).toBe('Pagina')
    // niente più misure scritte a mano nella scheda
    expect(html).not.toMatch(/(rounded|h|w|max-h|max-w)-\[/)
  })

  it('gli avvisi delle card (modulo sicuro, contatto): un\'icona lucide da 16 davanti a un testo text-small — più nessun «⚠»', () => {
    const modulo = renderCard(SecureInputCard, { type: 'secure-input', kind: 'login', origin: 'https://spa.example', label: 'Portale', reason: 'Serve la password.', untrusted: true })
    expect(modulo.html).not.toContain('⚠')
    const avviso = findAll(modulo.root, (n) => textOf(n).startsWith('Richiesta nata dopo contenuti letti dal web'))[0]!
    hasAll(avviso, ['text-small', 'text-destructive'])
    hasAll(svgsIn(avviso)[0]!, ['size-4'])

    const contatto = renderCard(ContactCard, { type: 'contact', name: 'Anna Rossi', emails: ['anna@example.com'], phones: [], untrusted: true })
    expect(contatto.html).not.toContain('⚠')
    const esterno = findAll(contatto.root, (n) => textOf(n).startsWith('dati letti da una fonte esterna'))[0]!
    hasAll(esterno, ['text-small'])
    hasAll(svgsIn(esterno)[0]!, ['size-4'])
  })

  it('i campi delle card sono il campo di DS1 (36 px, il raggio dei campi, text-body) e le azioni sono Button: la principale è una pillola', () => {
    const { root } = renderCard(SecureInputCard, { type: 'secure-input', kind: 'login', origin: 'https://spa.example', label: 'Portale', reason: 'Serve la password.' })
    const inputs = findAll(root, (n) => n.tag === 'input')
    expect(inputs).toHaveLength(5)
    for (const input of inputs) hasAll(input, ['h-control', 'rounded-control', 'text-body'])
    const buttons = buttonsIn(root)
    expect(buttons.map(textOf)).toEqual(['Salva nel vault', 'Annulla'])
    hasAll(buttons[0]!, ['rounded-button', 'bg-primary', 'h-control'])
  })
})

describe('DS4 Libreria: il CSS compilato', () => {
  it('ogni classe scritta nelle tre pagine genera la sua regola: una classe sbagliata tace, e non si vede finché non si guarda la pagina', async () => {
    const tokens = new Set<string>()
    for (const file of ['LibraryPanel', 'PageView', 'LibraryCards']) {
      const source = readFileSync(new URL(`../components/${file}.tsx`, import.meta.url), 'utf8')
      // le liste di classi lette dall'AST (la stessa lettura della guardia): i commenti non contano
      for (const value of stringsOf(source)) {
        if (!isClassList(value)) continue
        for (const token of value.split(/\s+/)) if (token !== '') tokens.add(token)
      }
    }
    expect(tokens.size).toBeGreaterThan(80)
    const css = await compileRenderer([...tokens])
    expect(deadClasses(css, tokens)).toEqual([])
  })
})
