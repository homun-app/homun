// Fase design (DS4): il pannello del bot è una COLONNA del sistema. Qui il
// CONTRATTO del pannello reso in node (renderHtml / parseHtml: componente
// VERO, store VERO, handler VERI). La geometria la misura la sonda
// fase-design sull'app vera — in node non c'è DOM: qui si controlla che il
// sorgente non possa tornare indietro.
//   - la testata (DS3): la riga interna è larga quanto la testata (w-full) —
//     è figlia di un contenitore flex in RIGA: senza w-full è larga quanto il
//     suo contenuto, justify-end non ha spazio e la ✕ sta a SINISTRA;
//   - la radice è un contenitore (@container) e il corpo che scorre è un
//     figlio diretto della radice, largo quanto il pannello, col gutter della
//     barra su tutti e due i lati;
//   - fase aspetto (A3): tutto il contenuto sta sul bordo dei 20 px — 12 ai
//     lati (px-side-pad) dalla testa ferma al corpo, 8 di rientro
//     (px-row-inset) su schede, titoli e righe; la PageColumn da 24 non c'è più;
//   - fase aspetto (A3): testata senza nome, schede «quiet», riquadro di stato
//     senza bordo in due righe, sezioni con UNA anatomia (vuota = riassunto
//     sulla riga del titolo; con righe = freccetta dopo il titolo), righe a 32;
//   - i pezzi del sistema: UnderlineTabs per le schede, Section per i titoli,
//     FlatRow per le righe (dentro un <button>: le sonde di fase pagine le
//     cercano così), Button per le azioni;
//   - ciò che le sonde delle altre fasi cercano (testid, «button» col testo);
//   - nessuna classe dei file del pannello è morta nel CSS compilato (un nome
//     sbagliato sta nell'HTML e non fa nulla: lo dice solo l'output).
import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderHtml, setStoreStateForRender, parseHtml, findAll, textOf, hasAncestor, dialogPassThroughMock, type HtmlNode } from './render-helper'
import { compileRenderer, deadClasses } from './tailwind-compile'
import { SRC, isClassList, stringsOf } from './design-scan'

vi.mock('../components/ui/dialog', () => dialogPassThroughMock())
// il grafo del pannello porta il Computer (novnc/xterm toccano document
// all'import): File e Attività del computer si rendono da soli, qui sotto
vi.mock('../components/ComputerPanel', () => ({ ComputerPanel: () => null }))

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

const { RightPanel } = await import('../components/RightPanel')
const { ComputerPrepRow } = await import('../components/ComputerPrepRow')
const { ComputerActivity } = await import('../components/ComputerActivity')
const { ComputerFiles } = await import('../components/ComputerFiles')
const { MemoryPanel } = await import('../components/MemoryPanel')
const { useStore } = await import('../store')

const classes = (node: HtmlNode): string[] => (node.attrs.class ?? '').split(/\s+/).filter(Boolean)
const has = (node: HtmlNode, cls: string): boolean => classes(node).includes(cls)
const first = (root: HtmlNode, pred: (n: HtmlNode) => boolean): HtmlNode => findAll(root, pred)[0]!
const byTestid = (root: HtmlNode, id: string): HtmlNode[] => findAll(root, (n) => n.attrs['data-testid'] === id)
const render = (element: React.ReactElement): HtmlNode => parseHtml(renderHtml(element))
/** La variante dell'anello che scatta ANCHE al clic (vietata: la regola di B5). */
const clickFocus = (node: HtmlNode): boolean => classes(node).some((c) => /^focus:(ring|outline)/.test(c))
/** Un margine esterno (m-…): le sezioni e i pezzi del pannello non ne hanno, le distanze le decide chi li elenca. */
const outerMargin = (node: HtmlNode): boolean => classes(node).some((c) => /^m[trblxy]?-/.test(c))
const guttersOf = (node: HtmlNode): HtmlNode[] => findAll(node, (n) => 'data-page-gutter' in n.attrs)

const LAYOUT = { sidebar: 'full' as const, sidebarWidth: 264, panel: 'docked' as const, panelWidth: 340 }
const OVERLAY = { sidebar: 'rail' as const, sidebarWidth: 76, panel: 'overlay' as const, panelWidth: 340 }
const agent = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'bot-1', name: 'Trello', description: '', providerId: null, model: null, status: 'offline', unread: 0, createdAt: 1, ...over
})
const STORE = {
  rightPanel: true, openGroupId: null, activeId: 'bot-1', agents: [agent()],
  providers: [{ id: 'p1', name: 'Anthropic', kind: 'anthropic', enabled: true }],
  mainModel: null, entries: [], tasks: [], groups: [],
  panelTab: 'activity', botSheetOpen: false, botSheetFocus: null, botModelOpen: false, computerPanel: { open: false, tab: 'activity' },
  botPanelTabRequest: null, openTaskId: null,
  // A3.5: lo stato aperto/chiuso dei gruppi vive nello store VERO — ogni render ricomincia da quello di serie
  summaryGroupsCollapsed: {},
  boxRuntime: null, boxInUse: false, boxSetup: null, screenStatus: {}, activity: {},
  memoryProgress: null, memoryFocusId: null
}
/** Una squadra aperta: due bot, il primo coordina. */
const GROUP = {
  id: 1, name: 'Weekend', description: '', createdBy: 'me', coordinatorId: 'bot-1', createdAt: 1, lastMessageAt: null, autonomy: 'ask',
  members: [{ agentId: 'bot-1', name: 'Trello', coordinator: true }, { agentId: 'bot-2', name: 'Capo', coordinator: false }]
}
const WITH_GROUP = { openGroupId: 1, groups: [GROUP], agents: [agent(), agent({ id: 'bot-2', name: 'Capo' })], groupOverview: { members: [], produced: [] } }

/** Il pannello a destra (del bot, o dei Membri con una squadra aperta) con lo store del caso. */
const panel = (over: Record<string, unknown> = {}, layout: Record<string, unknown> = LAYOUT): HtmlNode => {
  capture.els.length = 0
  setStoreStateForRender(useStore, { ...STORE, ...over })
  return render(createElement(RightPanel, { layout: layout as never }))
}
const asideOf = (root: HtmlNode): HtmlNode => byTestid(root, 'bot-panel')[0]!
const scrollerOf = (root: HtmlNode): HtmlNode | undefined => byTestid(root, 'bot-panel-scroll')[0]
const tabsOf = (root: HtmlNode): HtmlNode[] => findAll(root, (n) => n.attrs.role === 'tab')
/** L'elemento reso col testid, come lo ha creato React: le sue props VERE (handler compreso). */
const rendered = (testid: string): { type: unknown; props: Record<string, unknown> } => {
  const el = capture.els.find((e) => e.props['data-testid'] === testid)
  expect(el, `l'elemento reso «${testid}»`).toBeTruthy()
  return el!
}
/** La posizione di un nodo nell'ordine del documento (per controllare che uno sta sopra l'altro). */
const documentIndex = (root: HtmlNode): (n: HtmlNode) => number => {
  const all = findAll(root, () => true)
  return (n) => all.indexOf(n)
}

describe('DS4/CD1 · il pannello del bot: la testata di una riga (DS3)', () => {
  it('la riga interna della testata è larga quanto la testata (w-full) e porta i controlli no-drag inclusa la ✕', () => {
    const roots = [panel(), panel({}, OVERLAY), panel(WITH_GROUP)]
    expect(roots.map((r) => findAll(r, (n) => n.attrs['data-col-head'] === 'pannello').length)).toEqual([1, 1, 1])
    for (const root of roots) {
      const head = first(root, (n) => n.attrs['data-col-head'] === 'pannello')
      expect(head.children).toHaveLength(1)
      const row = head.children[0]!
      for (const cls of ['flex', 'h-full', 'w-full', 'items-center']) expect(has(row, cls), `riga interna: ${cls}`).toBe(true)
      const close = byTestid(row, 'bot-panel-close')[0]!
      expect(close.attrs['aria-label']).toBe('Chiudi il pannello')
      expect(close.attrs['title']).toBe('Chiudi il pannello')
      for (const cls of ['h-control-sm', 'w-control-sm', 'rounded-control', 'no-drag']) expect(has(close, cls), cls).toBe(true)
    }
  })
})

describe('DS4 · il pannello del bot: una colonna larga quanto il pannello, col margine dentro', () => {
  it('la radice è un contenitore (@container): il margine delle colonne dipende dalla larghezza del PANNELLO, non della finestra', () => {
    for (const layout of [LAYOUT, OVERLAY]) {
      const aside = asideOf(panel({}, layout))
      expect(has(aside, '@container')).toBe(true)
      expect(has(aside, 'flex-col')).toBe(true)
    }
  })

  it('il corpo che scorre è un figlio diretto della radice, largo quanto il pannello, col gutter della barra su tutti e due i lati — e senza margine suo', () => {
    for (const panelTab of ['activity', 'library']) {
      const aside = asideOf(panel({ panelTab }))
      const scroller = scrollerOf(aside)!
      expect(scroller.parent).toBe(aside)
      // A3.3: il gutter della barra SOLO a destra (stable, non both-edges): a sinistra sposterebbe il contenuto fuori dal bordo dei 20
      for (const cls of ['scroll-thin', 'min-h-0', 'flex-1', 'overflow-y-auto', 'overflow-x-hidden', '[scrollbar-gutter:stable]']) {
        expect(has(scroller, cls), cls).toBe(true)
      }
      // il margine sta DENTRO: nessun padding né margine sullo scorrimento
      expect(classes(scroller).some((c) => /^-?([pm][xytrbl]?|gap)-/.test(c))).toBe(false)
    }
  })

  it('G1: tutto il contenuto del pannello sta sulle linee L e R (--spacing-panel-edge = 20 px) — testa ferma con panel-edge, corpo scorrevole con panel-edge-scroll', () => {
    for (const panelTab of ['activity', 'library']) {
      const aside = asideOf(panel({ panelTab }))
      const scroller = scrollerOf(aside)!
      // nella radice: la testata (assoluta), la testa ferma, il corpo
      const headWrap = aside.children[aside.children.indexOf(scroller) - 1]!
      expect(headWrap.parent).toBe(aside)
      for (const cls of ['shrink-0', 'panel-edge', 'pt-12']) expect(has(headWrap, cls), cls).toBe(true)
      expect(guttersOf(aside)).toHaveLength(0)
      // le schede: l'involucro è w-full dentro panel-edge (il nome della prima sta su L = 20)
      const tabs = first(aside, (n) => n.attrs.role === 'tablist')!.parent!
      expect(has(tabs, 'w-full')).toBe(true)
      // il corpo che scorre: un figlio solo, panel-edge-scroll (L = 20, R = -20 con barra 6 px), Riepilogo pt-4 / Libreria pt-3
      expect(scroller.children).toHaveLength(1)
      const body = scroller.children[0]!
      for (const cls of ['flex', 'flex-col', 'panel-edge-scroll', panelTab === 'library' ? 'pt-3' : 'pt-4', 'pb-6']) expect(has(body, cls), cls).toBe(true)
      expect(classes(body).some((c) => c.startsWith('gap-'))).toBe(false)
    }
  })

  it('sulla scheda Computer non c\'è lo scorrimento di colonna: il pannello del computer è un figlio diretto della radice; la scheda Computer è scelta', () => {
    const aside = asideOf(panel({ panelTab: 'computer' }, { ...LAYOUT, panelWidth: 560 }))
    expect(scrollerOf(aside)).toBeUndefined()
    expect(tabsOf(aside).map((t) => t.attrs['aria-selected'])).toEqual(['false', 'true', 'false'])
    expect(byTestid(aside, 'bot-tab-activity')).toHaveLength(1)
    expect(byTestid(aside, 'bot-tab-computer')).toHaveLength(1)
    expect(byTestid(aside, 'bot-tab-library')).toHaveLength(1)
  })

  it('anche il pannello dei Membri (CD4) è la stessa colonna: testata 1 riga col nome del team, scorrimento largo quanto il pannello, 12 px di margine DENTRO (A3.3)', () => {
    const root = panel(WITH_GROUP)
    const aside = byTestid(root, 'members-panel')[0]!
    expect(has(aside, '@container')).toBe(true)
    const head = first(aside, (n) => n.attrs['data-col-head'] === 'pannello')
    const title = byTestid(head, 'team-panel-name')[0]!
    expect(textOf(title)).toBe('Weekend')
    expect(byTestid(head, 'team-panel-menu')).toHaveLength(1)
    const scroller = aside.children[aside.children.length - 1]!
    expect(has(scroller, '[scrollbar-gutter:stable]')).toBe(true)
    expect(has(scroller, 'overflow-y-auto')).toBe(true)
    expect(guttersOf(scroller)).toHaveLength(0)
    // il corpo: panel-edge-scroll (L/R = 20 px), sotto la testata sospesa da 48 px (pt-12), senza gap
    expect(scroller.children).toHaveLength(1)
    const body = scroller.children[0]!
    for (const cls of ['flex', 'flex-col', 'panel-edge-scroll', 'pt-12', 'pb-6']) expect(has(body, cls), cls).toBe(true)
    expect(classes(body).some((c) => c.startsWith('gap-'))).toBe(false)
  })
})

describe('DS4/CD1–CD4 · il pannello del bot: i pezzi del sistema', () => {
  it('le schede Riepilogo · Computer · Libreria sono UnderlineTabs compatte e «quiet» (A3.2): una tablist che non va mai a capo, senza pillola e SENZA sottolineatura', () => {
    const root = panel()
    const list = first(root, (n) => n.attrs.role === 'tablist')
    for (const cls of ['flex-nowrap', 'overflow-x-auto', '[scrollbar-width:none]']) expect(has(list, cls), cls).toBe(true)
    const wrap = list.parent!
    expect(has(wrap, 'w-full')).toBe(true)
    // quiet: niente filetto di base sull'involucro
    expect(classes(wrap).some((c) => c.startsWith('border-'))).toBe(false)
    const tabs = tabsOf(root)
    expect(tabs.map(textOf)).toEqual(['Riepilogo', 'Computer', 'Libreria'])
    for (const t of tabs) {
      expect(t.tag).toBe('button')
      expect(has(t, 'whitespace-nowrap')).toBe(true)
      expect(has(t, 'text-body')).toBe(true)
      expect(has(t, 'h-control')).toBe(true)
      expect(classes(t).filter((c) => /^font-/.test(c)), 'lo stesso peso per tutte').toEqual([])
      // solo la scheda scelta ha un bordo che si vede
      expect(classes(t).filter((c) => c.startsWith('border-')), `bordo: ${textOf(t)}`).toEqual([t.attrs['aria-selected'] === 'true' ? 'border-input' : 'border-transparent'])
      expect(classes(t).some((c) => /^bg-/.test(c))).toBe(false)
      expect(clickFocus(t)).toBe(false)
      // l'attiva in primary, le altre grigie (tutte body/500 — G2)
      const active = t.attrs['aria-selected'] === 'true'
      expect(has(t, 'text-foreground'), `primo piano: ${textOf(t)}`).toBe(active)
      expect(has(t, 'text-muted-foreground'), `grigia: ${textOf(t)}`).toBe(!active)
    }
  })

  it('i testid delle tre schede (bot-tab-activity, bot-tab-computer, bot-tab-library) stanno dentro i bottoni; la scheda scelta è quella dello store', () => {
    const library = panel({ panelTab: 'library' })
    const tabs = tabsOf(library)
    expect(tabs.map((t) => t.attrs['aria-selected'])).toEqual(['false', 'false', 'true'])
    expect(tabs.map((t) => t.attrs.tabindex)).toEqual(['-1', '-1', '0'])
    expect(byTestid(tabs[0]!, 'bot-tab-activity')).toHaveLength(1)
    expect(byTestid(tabs[1]!, 'bot-tab-computer')).toHaveLength(1)
    expect(byTestid(tabs[2]!, 'bot-tab-library')).toHaveLength(1)
    const label = byTestid(library, 'bot-tab-library')[0]!
    expect(textOf(label)).toBe('Libreria')
    expect(label.parent).toBe(tabs[2])
  })

  it('A3.1: la testata contiene la mascotte (16 px, FERMA, mai in un riquadro) e la pillola del modello INTERA — nessun nome del bot: resta come aria-label del pannello — prima delle schede', () => {
    const root = panel()
    const trigger = byTestid(root, 'bot-settings-trigger')[0]!
    expect(trigger.tag).toBe('button')
    expect(trigger.attrs['aria-label']).toBe('Impostazioni del bot')
    expect(trigger.attrs.title).toBe('Impostazioni del bot')
    expect(has(trigger, 'no-drag')).toBe(true)
    expect(clickFocus(trigger)).toBe(false)
    // il bottone della mascotte è un'icona tonda da 36 (md) con mascotte da 20 (G2) e -ml-row-inset per allineare la mascotte su L
    for (const cls of ['h-control', 'w-control', 'rounded-control', '-ml-row-inset']) expect(has(trigger, cls), cls).toBe(true)
    expect(classes(trigger).filter((c) => /^(bg|border)-/.test(c))).toEqual(['border-transparent'])
    // la mascotte: da 20, ferma (stato idle, senza traccia del puntatore), decorativa — e dentro .bot-ferma .panel-mascot
    const bot = first(trigger, (n) => classes(n).includes('bot'))
    expect(classes(bot)).toContain('bot--idle')
    expect(bot.attrs.style).toMatch(/width:\s*20px/)
    expect(bot.attrs.style).toMatch(/height:\s*20px/)
    expect(bot.attrs['aria-hidden']).toBe('true')
    expect(hasAncestor(bot, (n) => has(n, 'bot-ferma'))).toBe(true)
    // il nome del bot non si vede più in testata
    expect(byTestid(root, 'bot-panel-name')).toHaveLength(0)
    const head = first(root, (n) => n.attrs['data-col-head'] === 'pannello')
    expect(findAll(head, (n) => textOf(n) === 'Trello')).toHaveLength(0)
    expect(asideOf(root).attrs['aria-label']).toBe('Trello')
    // il clic sulla mascotte apre il foglio «Impostazioni del bot»
    ;(capture.els.find((e) => e.props['data-testid'] === 'bot-settings-trigger')!.props.onClick as () => void)()
    expect(useStore.getState().botSheetOpen).toBe(true)
    // la pillola del modello: intera (nessun troncamento), e non si stringe
    const model = byTestid(root, 'bot-model-pill')[0]!
    expect(model.tag).toBe('button')
    // G7.1: la pillola è il trigger del popover dello STESSO ModelSelect (non più un DropdownMenu): lo dice agli aid
    expect(model.attrs['data-slot']).toBe('button')
    expect(model.attrs['aria-haspopup']).toBe('listbox')
    expect(model.attrs['aria-expanded']).toBe('false')
    for (const cls of ['rounded-button', 'h-control-sm', 'no-drag', 'shrink-0']) expect(has(model, cls), cls).toBe(true)
    expect(has(model.children[0]!, 'truncate')).toBe(false)
    const at = documentIndex(root)
    expect(at(trigger)).toBeLessThan(at(model))
    expect(at(model)).toBeLessThan(at(first(root, (n) => n.attrs.role === 'tablist')))
  })

  it('«Nessun modello» resta in colore d\'avviso nella pillola; con modello proprio mostra nome corto senza prefisso provider', () => {
    const none = byTestid(panel(), 'bot-model-pill')[0]!
    expect(textOf(none)).toContain('Nessun modello')
    expect(has(none.children[0]!, 'text-waiting')).toBe(true)
    const own = byTestid(panel({ agents: [agent({ providerId: 'p1', model: 'anthropic/claude-4-5:cloud' })] }), 'bot-model-pill')[0]!
    expect(textOf(own)).toContain('claude-4-5')
    expect(textOf(own)).not.toContain('Anthropic')
    expect(has(own.children[0]!, 'text-waiting')).toBe(false)
    expect(has(own.children[0]!, 'text-muted-foreground')).toBe(true)
  })

  it('Riepilogo (CD3): riquadro di stato in cima e gruppi richiudibili (Comandi, Computer, Routine, Lavori di oggi)', () => {
    const root = panel()
    expect(byTestid(root, 'bot-status-box')).toHaveLength(1)
    const groups = byTestid(root, 'cd-group').map((g) => g.attrs['data-group'])
    expect(groups).toEqual(['commands', 'computer', 'routines', 'tasks'])
    // con Routine aperte esplicitamente nello store, «Tutte ›» apre il foglio routine
    panel({ summaryGroupsCollapsed: { routines: false } })
    ;(rendered('cd-routines-all').props.onClick as () => void)()
    expect(useStore.getState().botSheetOpen).toBe(true)
    expect(useStore.getState().botSheetFocus).toBe('routines')
  })

it('A3.4: il riquadro di stato è SENZA bordo, in due righe — «In pausa — nessun lavoro in corso» e l\'ora in caption — e dice alla prima sezione di stare a 20', () => {
    const root = panel()
    const box = byTestid(root, 'bot-status-box')[0]!
    expect(box.attrs['data-side-block']).toBe('open')
    expect(box.attrs['data-status-tone']).toBe('idle')
    expect(classes(box).some((c) => c.startsWith('border'))).toBe(false)
    expect(has(box, 'bg-muted/50')).toBe(true)
    expect(textOf(byTestid(box, 'bot-status-text')[0]!)).toBe('In pausa — nessun lavoro in corso')
    expect(byTestid(box, 'bot-status-header')).toHaveLength(0)
    // l'ora: caption grigia, con l'ora sola (mai «Fermo · …» in testa)
    const time = byTestid(box, 'bot-status-time')[0]!
    expect(textOf(time)).toMatch(/^(aggiornato|ultimo lavoro alle) \d{1,2}:\d{2}$/)
    expect(has(time, 'text-caption')).toBe(true)
    expect(has(time, 'text-muted-foreground')).toBe(true)
    // da fermo nessun punto d'attesa
    expect(findAll(box, (n) => classes(n).includes('state-slot-dot')).length).toBe(0)
    // nel Riepilogo nessuna parola sola «Online» come testo
    expect(findAll(byTestid(root, 'riepilogo-root')[0]!, (n) => n.children.length === 0 && textOf(n).trim() === 'Online').length).toBe(0)
  })

  it('A3.5: le sezioni VUOTE hanno UNA riga — il titolo `label` alto 32 col riassunto a destra — niente freccetta, niente riga sotto, niente frase a sé; ogni gruppo dice al titolo che segue quanto spazio lasciare', () => {
    const root = panel()
    // nel render statico gli effetti non girano: le Routine restano «caricamento…» — anche lei una sezione vuota
    const vuote: Array<[string, string, string]> = [['commands', 'Comandi', 'nessuno recente'], ['routines', 'Routine', 'caricamento…'], ['tasks', 'Lavori di oggi', 'ancora niente']]
    for (const [id, titolo, riassunto] of vuote) {
      const g = byTestid(root, 'cd-group').find((n) => n.attrs['data-group'] === id)!
      expect(g.children, id).toHaveLength(1)
      const head = g.children[0]!
      for (const cls of ['h-row-side', 'w-full', 'items-center']) expect(has(head, cls), `${id}: ${cls}`).toBe(true)
      const title = byTestid(head, `cd-group-title-${id}`)[0]!
      expect(textOf(title), id).toBe(titolo)
      expect(has(title, 'text-label'), id).toBe(true)
      expect(has(title, 'text-muted-foreground'), id).toBe(true)
      expect(textOf(byTestid(head, `cd-group-empty-${id}`)[0]!), id).toBe(riassunto)
      expect(findAll(head, (n) => n.tag === 'svg').length, id).toBe(0)
      expect(byTestid(g, 'cd-group-row').length, id).toBe(0)
      expect(byTestid(g, `cd-group-toggle-${id}`).length, id).toBe(0)
      expect(g.attrs['data-side-block'], id).toBe('closed')
    }
    // le frasi a sé di prima non ci sono più
    expect(textOf(root)).not.toContain('Nessun comando recente.')
    expect(textOf(root)).not.toContain('Oggi ancora niente.')
    // dall'alto in basso: riquadro di stato (aperto), poi i gruppi — alla prima sezione 20 px
    const blocks = byTestid(root, 'riepilogo-root')[0]!.children.filter((n) => 'data-side-block' in n.attrs)
    expect(blocks.map((n) => n.attrs['data-testid'])).toEqual(['bot-status-box', 'cd-group', 'cd-group', 'cd-group', 'cd-group'])
    expect(blocks[0]!.attrs['data-side-block']).toBe('open')
  })

  it('A3.5: la sezione CON RIGHE ha la freccetta DOPO il titolo, le righe sotto; da chiusa niente righe — ed è «aperta» per il titolo che segue solo quando mostra le righe', () => {
    const root = panel()
    const g = byTestid(root, 'cd-group').find((n) => n.attrs['data-group'] === 'computer')!
    expect(g.attrs['data-side-block']).toBe('open')
    expect(g.children).toHaveLength(2)
    const head = g.children[0]!
    for (const cls of ['h-row-side', '-mx-row-inset', 'pr-row-inset']) expect(has(head, cls), cls).toBe(true)
    const toggle = byTestid(head, 'cd-group-toggle-computer')[0]!
    expect(toggle.tag).toBe('button')
    expect(toggle.attrs['aria-expanded']).toBe('true')
    for (const cls of ['h-row-side', 'px-row-inset', 'justify-start']) expect(has(toggle, cls), cls).toBe(true)
    expect(textOf(byTestid(toggle, 'section-title-text')[0]!)).toBe('Computer')
    // la freccetta sta DOPO il nome e gira nella sua casella da 12 (side-chevron)
    expect(toggle.children.map((c) => (c.attrs['data-testid'] === 'section-title-text' ? 'nome' : classes(c).includes('side-chevron') ? 'freccetta' : '?'))).toEqual(['nome', 'freccetta'])
    expect(findAll(toggle, (n) => n.tag === 'svg')).toHaveLength(1)
    // da chiusa (lo stato è nello store, per gruppo): niente righe, «chiusa» per il titolo che segue
    const chiusa = panel({ summaryGroupsCollapsed: { computer: true } })
    const gc = byTestid(chiusa, 'cd-group').find((n) => n.attrs['data-group'] === 'computer')!
    expect(gc.attrs['data-side-block']).toBe('closed')
    expect(gc.children).toHaveLength(1)
    expect(byTestid(gc, 'cd-group-toggle-computer')[0]!.attrs['aria-expanded']).toBe('false')
  })

  it('Riepilogo (CD3): i lavori di oggi sono FlatRow compatte (32 px, col rientro di 8: A3.7) e il clic VERO apre il task; con le righe la sezione non è più vuota', () => {
    const root = panel({
      tasks: [
        { id: 7, agentId: 'bot-1', title: 'Riepilogo del mese', status: 'done', createdAt: Date.now(), updatedAt: Date.now() },
        { id: 8, agentId: 'bot-1', title: 'Brief', status: 'working', createdAt: Date.now(), updatedAt: Date.now() }
      ]
    })
    const grp = findAll(root, (n) => n.attrs['data-group'] === 'tasks')[0]!
    const rows = byTestid(grp, 'cd-group-row')
    expect(rows.map(textOf)).toEqual(['Briefin corso', 'Riepilogo del mesecompletato'])
    for (const row of rows) {
      expect(row.attrs['data-flat-row']).toBe('compact')
      expect(has(row, 'h-row-nav')).toBe(true)
      // il contenuto sta su L/R (20 px); il fondo del passaggio sporge di 8 px (px-row-inset)
      for (const cls of ['px-row-inset', 'rounded-control']) expect(has(row, cls), cls).toBe(true)
    }
    // con le righe: freccetta dopo il titolo, nessun riassunto, «aperta» per il titolo che segue
    expect(grp.attrs['data-side-block']).toBe('open')
    expect(byTestid(grp, 'cd-group-toggle-tasks')).toHaveLength(1)
    expect(byTestid(grp, 'cd-group-empty-tasks')).toHaveLength(0)
    // e l'ora del riquadro di stato, sopra, dice l'ultimo lavoro
    expect(textOf(byTestid(root, 'bot-status-time')[0]!)).toMatch(/^ultimo lavoro alle \d{1,2}:\d{2}$/)
    const el = capture.els.find((e) => e.props.testId === 'cd-group-row' && e.props.title === 'Riepilogo del mese' && typeof e.props.onClick === 'function')
    expect(el).toBeTruthy()
    ;(el!.props.onClick as () => void)()
    expect(useStore.getState().openTaskId).toBe(7)
  })

  it('A3.6/A3.7: il Computer è UNA riga da 32 — icona · lo stato detto dalla parola (niente pallino) · «Apri ›» — e la riga della preparazione c\'è SOLO mentre prepara (mai da pronta)', () => {
    const setup = { phase: 'downloading', bytes: 250, total: 1000, buildPhase: null, error: null, startedAt: null, skipped: [], phaseStartedAt: null, neededBytes: 1 }
    const rootPrep = panel({ boxSetup: setup, boxInUse: false })
    const cardPrep = byTestid(rootPrep, 'bot-computer-card')[0]!
    const block = cardPrep.parent!
    expect(has(block, 'gap-1')).toBe(true)
    expect(textOf(block)).toContain('In preparazione… 25%')
    const root = panel({ boxSetup: null, boxInUse: false })
    const card = byTestid(root, 'bot-computer-card')[0]!
    const status = byTestid(card, 'bot-computer-status')[0]!
    expect(textOf(status)).toBe('Non in uso')
    // lo stato lo dice la parola: nessun pallino colorato davanti
    expect(findAll(card, (n) => classes(n).includes('rounded-full')).length).toBe(0)
    const row = byTestid(card, 'cd-group-row')[0]!
    expect(row.attrs['data-flat-row']).toBe('compact')
    for (const cls of ['h-row-nav', 'px-row-inset', 'rounded-control']) expect(has(row, cls), cls).toBe(true)
    expect(textOf(card)).toContain('Apri ›')
    ;(rendered('bot-computer-card').props.onClick as () => void)()
    expect(useStore.getState().botPanelTabRequest).toBe('computer')
    // computer PRONTO: nessuna riga di preparazione — nel gruppo una riga sola
    for (const boxSetupNow of [null, { ...setup, phase: 'ready', bytes: 1000 }]) {
      const pronto = panel({ boxSetup: boxSetupNow, boxInUse: true })
      const gruppo = byTestid(pronto, 'cd-group').find((n) => n.attrs['data-group'] === 'computer')!
      expect(byTestid(pronto, 'bot-prep-row').length).toBe(0)
      expect(byTestid(gruppo, 'cd-group-row')).toHaveLength(1)
    }
  })

  it('Libreria: i filtri Tutti · Pagine · Media sono FilterChipsRow + FilterChipsScelta quiet, figli diretti (la sonda li prende in ordine: button:nth-child)', () => {
    const root = panel({ panelTab: 'library' })
    const filters = byTestid(root, 'bot-library-filters')[0]!
    const buttons = filters.children
    expect(buttons.map((b) => b.tag)).toEqual(['button', 'button', 'button'])
    expect(buttons.map(textOf)).toEqual(['Tutti', 'Pagine', 'Media'])
    // la scelta ha il fondo («secondary»), le altre no («ghost»), con aria-pressed e data-active
    expect(buttons.map((b) => classes(b).includes('border-input'))).toEqual([true, false, false])
    expect(buttons.map((b) => b.attrs['aria-pressed'])).toEqual(['true', 'false', 'false'])
    expect(buttons.map((b) => b.attrs['data-active'])).toEqual(['true', undefined, undefined])
    for (const b of buttons) for (const cls of ['rounded-button', 'h-control-sm', 'text-body', 'px-nav-inset']) expect(has(b, cls), cls).toBe(true)
    // e tutto sta dentro il contenitore che la sonda legge (bot-library)
    expect(hasAncestor(filters, (n) => n.attrs['data-testid'] === 'bot-library')).toBe(true)
  })

  it('L3: le righe cliccabili del pannello (RowButton in Membri/Libreria, Comandi e File) hanno hover rientrato di 8 px (px-row-inset) e angoli rounded-control', () => {
    const membersRoot = panel({
      ...WITH_GROUP,
      groupOverview: {
        members: [],
        produced: [{ kind: 'document', id: 'doc-1', title: 'Piano Torino', authorName: 'Bot' }]
      }
    })
    const prod = byTestid(membersRoot, 'team-produced')[0]!
    const prodBtn = first(prod, (n) => n.tag === 'button')
    for (const cls of ['rounded-control', 'px-row-inset', 'my-px']) expect(has(prodBtn, cls), `RowButton: ${cls}`).toBe(true)
    // il bottone sta in un contenitore proprio così divide-y resta fuori dall'hover
    expect(prodBtn.parent!.tag).toBe('div')
    expect(prodBtn.parent!.parent).toBe(prod)
    // FlatRow dentro RowButton non raddoppia px-row-inset
    expect(has(prodBtn.children[0]!, 'px-row-inset')).toBe(false)

    // ComputerActivity e ComputerFiles: FlatList bleed (-mx-row-inset) e FlatRow inset (rounded-control px-row-inset)
    const activitySrc = readFileSync(join(SRC, 'components/ComputerActivity.tsx'), 'utf8')
    const filesSrc = readFileSync(join(SRC, 'components/ComputerFiles.tsx'), 'utf8')
    for (const [name, src] of [['ComputerActivity', activitySrc], ['ComputerFiles', filesSrc]] as const) {
      expect(src, name).toContain('<FlatList bleed>')
      expect(src, name).toContain('inset')
    }
  })

  it('Membri: le righe sono FlatRow, «Togli» è un <button> col solo testo, e i testid che la sonda di fase squadra clicca restano sui bottoni', () => {
    const root = panel(WITH_GROUP)
    // la vista del team sta in una sezione del pannello (A3.5: figlia diretta della sezione, che si dice «aperta» al titolo che segue)
    const overview = byTestid(root, 'team-overview')
    expect(overview).toHaveLength(1)
    expect(overview[0]!.parent!.tag).toBe('section')
    expect(overview[0]!.parent!.attrs['data-side-block']).toBe('open')
    // il principale coordina: nessun «Togli»; l'altro sì
    const togli = findAll(root, (n) => n.tag === 'button' && textOf(n) === 'Togli')
    expect(togli).toHaveLength(1)
    // il bottone sta nello slot di destra della riga; la riga è quella a filo del sistema
    const row = togli[0]!.parent!.parent!
    for (const cls of ['flex', 'w-full', 'items-center', 'h-row-nav', 'gap-2', 'px-row-inset', 'rounded-control']) expect(has(row, cls), cls).toBe(true)
    expect(row.attrs['data-flat-row']).toBe('compact')
    expect(textOf(row)).toBe('CapoTogli')
    // i testid che la sonda di fase squadra clicca: «button», così il clic della sonda (el.click()) li prende
    for (const testid of ['team-autonomy-open', 'team-archive']) {
      const el = byTestid(root, testid)
      expect(el).toHaveLength(1)
      expect(el[0]!.tag, testid).toBe('button')
    }
  })
})

describe('DS4 · il computer del bot', () => {
  const setup = (patch: Record<string, unknown>): Record<string, unknown> => ({
    phase: 'idle', bytes: null, total: null, buildPhase: null, error: null, startedAt: null, skipped: [], phaseStartedAt: null, neededBytes: 1, ...patch
  })
  const prep = (boxSetup: unknown, boxInUse: unknown = null): HtmlNode => {
    setStoreStateForRender(useStore, { boxSetup, boxInUse })
    return render(createElement(ComputerPrepRow))
  }

  it('la riga della preparazione è una Notice dentro la sua superficie, SENZA margine esterno (la distanza dalla riga la decide il pannello) — mentre prepara e anche quando è fallita (A3.6)', () => {
    for (const state of [setup({ phase: 'downloading', bytes: 250, total: 1000 }), setup({ phase: 'awaiting-installer' }), setup({ phase: 'error', error: { phase: 'downloading', code: 'net', message: 'Rete assente' } })]) {
      const rows = byTestid(prep(state), 'bot-prep-row')
      expect(rows).toHaveLength(1)
      expect(has(rows[0]!, 'rounded-surface')).toBe(true)
      expect(outerMargin(rows[0]!)).toBe(false)
      expect(findAll(rows[0]!, (n) => 'data-notice' in n.attrs)).toHaveLength(1)
    }
  })

  it('A3.6: da PRONTA la riga non c\'è più (niente doppio «In attesa» / «Pronto»); da FALLITA è un avviso — icona lucide da 16, l\'errore in parole, «Riprova»', () => {
    for (const boxInUse of [null, true, false]) {
      expect(byTestid(prep(setup({ phase: 'ready' }), boxInUse), 'bot-prep-row'), `boxInUse ${String(boxInUse)}`).toHaveLength(0)
    }
    const failed = byTestid(prep(setup({ phase: 'error', error: { phase: 'downloading', code: 'net', message: 'Rete assente' } })), 'bot-prep-row')[0]!
    expect(failed.attrs['data-prep-state']).toBe('failed')
    expect(textOf(failed)).toContain('Rete assente')
    expect(textOf(failed)).toContain('Riprova')
    const icons = findAll(failed, (n) => n.tag === 'svg')
    expect(icons).toHaveLength(1)
    expect(has(icons[0]!, 'lucide')).toBe(true)
    expect(has(icons[0]!, 'size-4')).toBe(true)
    // niente rotella: non sta preparando
    expect(findAll(failed, (n) => classes(n).includes('animate-spin')).length).toBe(0)
    // MB4 vale anche per l'errore: computer del bot non in uso → niente riga
    expect(byTestid(prep(setup({ phase: 'error', error: { phase: 'downloading', code: 'net', message: 'Rete assente' } }), false), 'bot-prep-row')).toHaveLength(0)
  })

  it('File e Attività del computer: l\'elenco che scorre è largo quanto il pannello (gutter solo a destra) col margine DENTRO sulle linee L e R (G1)', () => {
    const files = render(createElement(ComputerFiles, { agentId: 'bot-1', active: true }))
    // la barra del percorso, ferma: PageColumn inset="panel" (panel-edge)
    const bar = first(files, (n) => n.tag === 'nav').parent!.parent!.parent!
    expect(has(bar, 'shrink-0')).toBe(true)
    expect(has(bar, 'px-1.5')).toBe(false)
    expect(guttersOf(bar)).toHaveLength(1)
    expect(has(guttersOf(bar)[0]!, 'panel-edge')).toBe(true)
    const list = files.children[0]!.children[files.children[0]!.children.length - 1]!.children[0]!
    for (const cls of ['overflow-y-auto', '[scrollbar-gutter:stable]']) expect(has(list, cls), cls).toBe(true)
    expect(classes(list).some((c) => /^-?([pm][xytrbl]?|gap)-/.test(c))).toBe(false)
    const gutter = guttersOf(list)
    expect(gutter).toHaveLength(1)
    expect(gutter[0]!.parent).toBe(list)
    expect(has(gutter[0]!, 'panel-edge-scroll')).toBe(true)

    // C8.3: il filtro lo tiene ComputerPanel (interruttore «Errori» nella riga delle sotto-schede)
    const activity = render(createElement(ComputerActivity, { agentId: 'bot-1', active: true, filter: 'all', onErrorCountChange: () => undefined }))
    const feed = activity.children[0]!.children[0]!
    for (const cls of ['overflow-y-auto', '[scrollbar-gutter:stable]']) expect(has(feed, cls), cls).toBe(true)
    const g = guttersOf(feed)
    expect(g).toHaveLength(1)
    expect(g[0]!.parent).toBe(feed)
    expect(has(g[0]!, 'panel-edge-scroll')).toBe(true)
  })
})

describe('DS4 · la memoria del bot', () => {
  const memory = (): HtmlNode => {
    setStoreStateForRender(useStore, { memoryProgress: null, memoryFocusId: null })
    return render(createElement(MemoryPanel, { agentId: 'bot-1', onClose: () => undefined }))
  }

  it('il titolo non ha più l\'emoji: un\'icona lucide da 16 davanti a «Memoria di questo bot»; e nessun testo dell\'interfaccia porta emoji', () => {
    const root = memory()
    const h2 = first(root, (n) => n.tag === 'h2')
    expect(textOf(h2)).toBe('Memoria di questo bot')
    const icon = first(h2, (n) => n.tag === 'svg')
    expect(has(icon, 'lucide')).toBe(true)
    expect(has(icon, 'size-4')).toBe(true)
    const emoji = /[\p{Extended_Pictographic}]/u
    expect(findAll(root, (n) => emoji.test(n.text)).map((n) => n.text)).toEqual([])
    expect(findAll(root, (n) => Object.values(n.attrs).some((v) => emoji.test(v))).length).toBe(0)
  })

  it('il «✕» della memoria (che aveva per nome accessibile il solo segno) è un bottone d\'icona con il suo nome; la chiusura è quella VERA', () => {
    capture.els.length = 0
    let closed = 0
    setStoreStateForRender(useStore, { memoryProgress: null, memoryFocusId: null })
    const root = render(createElement(MemoryPanel, { agentId: 'bot-1', onClose: () => { closed += 1 } }))
    const close = first(root, (n) => n.tag === 'button' && n.attrs['aria-label'] === 'Chiudi la memoria')
    expect(close).toBeTruthy()
    expect(close.attrs['title']).toBe('Chiudi la memoria')
    expect(has(close, 'w-control-sm')).toBe(true)
    // il bottone d'icona è quadrato (32 × 32) con l'icona da 16 dentro
    const icon = first(close, (n) => n.tag === 'svg')
    expect(has(icon, 'size-4')).toBe(true)
    const el = capture.els.find((e) => e.props['aria-label'] === 'Chiudi la memoria')!
    ;(el.props.onClick as () => void)()
    expect(closed).toBe(1)
  })

  it('i filtri restano <button> col testo esatto (la sonda di fase memoria cerca «eliminate» così), e sono i bottoni del sistema', () => {
    const root = memory()
    const texts = findAll(root, (n) => n.tag === 'button').map(textOf)
    for (const label of ['del bot', 'condivise', 'tutte', 'core', 'log', 'attive', 'in attesa di conferma', 'eliminate', 'Cerca']) {
      expect(texts, `il bottone «${label}»`).toContain(label)
    }
    const filters = findAll(root, (n) => n.tag === 'button' && ['del bot', 'eliminate'].includes(textOf(n)))
    for (const b of filters) for (const cls of ['rounded-button', 'h-control-sm']) expect(has(b, cls), cls).toBe(true)
    // «del bot» è la scelta (fondo), «eliminate» no
    expect(classes(filters[0]!).includes('border-input')).toBe(true)
    expect(classes(filters[1]!).includes('border-input')).toBe(false)
  })

  it('i testi ai token: la descrizione e gli stati in text-small, il campo di ricerca alto 32 con il raggio dei campi', () => {
    const root = memory()
    const description = first(root, (n) => textOf(n).startsWith('Fatti e regole che il bot ricorda'))
    for (const cls of ['text-small', 'text-muted-foreground']) expect(has(description, cls), cls).toBe(true)
    // C4: la ricerca è SearchField — la casa porta h-control-sm (la classe che il pannello le dà), raggio dei controlli e testo del corpo
    const input = first(root, (n) => n.tag === 'input')
    for (const cls of ['h-control-sm', 'rounded-field', 'border-input', 'bg-popover']) expect(has(input.parent!, cls), cls).toBe(true)
    expect(clickFocus(input.parent!)).toBe(false)
  })
})

describe('DS4 · le classi dei file del pannello, nel CSS vero compilato da Tailwind', () => {
  // i file con dell'interfaccia (screen-thumb.ts, bot-suggestions.ts e ipc-error.ts sono logica pura)
  const FILES = [
    'components/RightPanel.tsx', 'components/MemoryPanel.tsx', 'components/ComputerPanel.tsx', 'components/ComputerActivity.tsx',
    'components/ComputerFiles.tsx', 'components/ComputerTerminal.tsx', 'components/ComputerPrepRow.tsx', 'components/ScreenThumb.tsx',
    'lib/computer-card.ts'
  ]

  // i marcatori delle varianti (group-hover:, peer-…): una classe che non ha
  // una regola sua, serve ad accendere le varianti dei figli
  const NO_RULE = new Set(['group', 'peer'])
  // space-y-* e divide-* Tailwind li compila col selettore avvolto in
  // :where(…) — «:where(.divide-y > :not(:last-child)) {» — e deadClasses, che
  // cerca la riga che comincia col punto della classe, li leggerebbe come morti
  const wrappedSelector = (token: string): boolean => /^(space-[xy]-|divide-)/.test(token)

  it('nessuna è morta (un nome sbagliato sta nell\'HTML e non fa nulla: lo dice solo l\'output)', async () => {
    const tokens = new Set<string>()
    for (const file of FILES) {
      for (const value of stringsOf(readFileSync(join(SRC, file), 'utf8'))) {
        // le stesse stringhe che legge la guardia: le liste di classi (i commenti no)
        if (!isClassList(value)) continue
        for (const token of value.split(/\s+/)) if (token !== '' && !NO_RULE.has(token) && !wrappedSelector(token)) tokens.add(token)
      }
    }
    expect(tokens.size).toBeGreaterThan(100)
    const all = [...tokens]
    const css = await compileRenderer(all)
    expect(deadClasses(css, all)).toEqual([])
    // e il controllo vede davvero: un nome sbagliato è morto
    expect(deadClasses(css, [...all, 'h-controlsm', 'gap-row-gapp'])).toEqual(['h-controlsm', 'gap-row-gapp'])
  })
})

describe('who answers in a team', () => {
  const choices = (coordinatorId: string): string[] => {
    const member = (agentId: string, name: string) => ({ agentId, name, coordinator: agentId === coordinatorId })
    const group = { id: 7, name: 'Ufficio', description: '', createdBy: 'user', coordinatorId, members: [member('a', 'Anna'), member('b', 'Bruno'), member('c', 'Carla')], createdAt: 1, lastMessageAt: null, autonomy: 'box' }
    setStoreStateForRender(useStore, {
      ...STORE, openGroupId: 7, groups: [group], groupOverview: { members: [], produced: [] },
      agents: [agent({ id: 'a', name: 'Anna' }), agent({ id: 'b', name: 'Bruno', archivedAt: 5 }), agent({ id: 'c', name: 'Carla' })]
    } as never)
    return findAll(render(createElement(RightPanel, { layout: LAYOUT })), (n) => n.tag === 'option').map(textOf)
  }
  it('offers only the bots that can, without the archived ones', () => {
    expect(choices('a')).toEqual(['Anna', 'Carla'])
  })
  it('does not show another bot as chosen when the one in charge is archived', () => {
    expect(choices('b')).toEqual(['Scegli un bot', 'Anna', 'Carla'])
  })
})
