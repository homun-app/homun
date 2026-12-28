// PP1 (fase plugin-pulita): la pagina Plugin scorre, e la scheda pure.
// jsdom non c'è e non fa layout: qui si verifica il CONTRATTO di scorribilità
// — il corpo che scorre (overflow-y-auto) figlio diretto della radice
// inchiodata (absolute inset-0) — e che lista, viste e scheda montino IL
// guscio (niente `absolute inset-0` scritto a mano in PluginPanel /
// PluginCard). La prova vera, misurata sul DOM vivo a 1200×800 e a 900×600, è
// la sonda (scripts/fase-plugin-pulita-probe.mjs).
//
// Fase design (DS4): il guscio è PageShell (components/ui/page-shell) —
// PluginShell non c'è più, e questo file ne tiene il posto. Cambia il
// contratto in due punti, e sono i due di DS2: il corpo che scorre è figlio
// DIRETTO della radice (prima c'era una colonna in mezzo: teneva la barra di
// scorrimento lontana dal bordo), e dentro il corpo il contenuto è centrato
// alla larghezza scelta (data-page-content: page, wide solo su «Collegati»).
// Il contratto del guscio in sé sta in ui-page-shell.test.ts: qui si guarda
// che la pagina lo usi, vista per vista. Mockup approvati (27 dicembre
// 2026): la lista è ListPage (larghezza page su ogni scheda), le pagine
// interne sono PageShell a larghezza reading con la freccia «Torna ai
// plugin», la scheda del plugin è la DetailColumn a destra della pagina.
import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, parseHtml, textOf, findAll, hasAncestor, type HtmlNode } from './render-helper'
import { stubApiMethod } from './render-helper-install'
import type { McpServerInfo } from '../../../shared/types'

vi.mock('../components/ui/dialog', () => ({}) as never)

const PANEL = readFileSync(fileURLToPath(new URL('../components/PluginPanel.tsx', import.meta.url)), 'utf8')
const CARD = readFileSync(fileURLToPath(new URL('../components/PluginCard.tsx', import.meta.url)), 'utf8')

const has = (node: HtmlNode, cls: string): boolean => (node.attrs.class ?? '').split(/\s+/).includes(cls)
const slot = (node: HtmlNode): string => `<${node.tag} data-page-shell="${node.attrs['data-page-shell'] ?? ''}">`
const isSlot = (name: string) => (n: HtmlNode): boolean => n.attrs['data-page-shell'] === name
const isContent = (n: HtmlNode): boolean => 'data-page-content' in n.attrs

/**
 * PURA: i problemi del contratto di scorribilità in un HTML reso. La radice
 * (il testid) è inchiodata al contenitore (absolute inset-0, colonna flex); il
 * corpo che scorre è suo FIGLIO DIRETTO — la barra di scorrimento sta sul
 * bordo dell'area — ed è lo scorribile che prende lo spazio che resta
 * (min-h-0 flex-1: senza, la colonna cresce quanto il contenuto e l'overflow
 * non scorre mai: la causa di PP1). Esattamente UNO per vista: se ce ne fossero
 * due annidati, la sonda misurerebbe il primo.
 */
export function shellProblems(html: string, testId: string): string[] {
  const tree = parseHtml(html)
  const roots = findAll(tree, (n) => n.attrs['data-testid'] === testId)
  if (roots.length !== 1) return [`${roots.length} radici con testid ${testId} (attese 1)`]
  const root = roots[0]!
  const bodies = findAll(root, isSlot('scroll'))
  if (bodies.length !== 1) return [`${bodies.length} corpi data-page-shell="scroll" dentro ${testId} (attesi 1)`]
  const body = bodies[0]!
  const problems: string[] = []
  // il corpo: lo scorribile, che prende lo spazio che resta e non lo chiede
  for (const cls of ['overflow-y-auto', 'scroll-thin', 'min-h-0', 'flex-1']) if (!has(body, cls)) problems.push(`al corpo manca ${cls}`)
  // il corpo è figlio DIRETTO della radice: nessuna colonna in mezzo
  if (body.parent !== root) problems.push(`il corpo che scorre non è figlio diretto della radice ${testId} (è dentro ${describeAncestors(body, root)})`)
  for (const cls of ['flex', 'flex-col', 'absolute', 'inset-0']) if (!has(root, cls)) problems.push(`alla radice ${testId} manca ${cls}`)
  // testata, descrizione e barra degli strumenti non si accartocciano mai
  for (const part of ['header', 'description', 'toolbar']) {
    for (const n of findAll(root, isSlot(part))) {
      if (!has(n, 'shrink-0')) problems.push(`${part} senza shrink-0`)
      if (n.parent !== root) problems.push(`${part} non è figlio diretto della radice ${testId}`)
    }
  }
  return problems
}

/** Dall'elemento alla radice (esclusa): i contenitori che ha sopra, il più vicino prima. */
function describeAncestors(node: HtmlNode, root: HtmlNode): string {
  const out: string[] = []
  for (let a = node.parent; a && a !== root; a = a.parent) out.push(`<${a.tag}${a.attrs['data-page-shell'] ? ` data-page-shell="${a.attrs['data-page-shell']}"` : ''}>`)
  return out.join(' dentro ') || 'niente'
}

/** Il codice di PluginPanel / PluginCard senza i commenti (che possono citare i pezzi). */
const code = (text: string): string => text.replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '')

describe('PP1: il contratto di scorribilità', () => {
  it('il contratto BLOCCA lo schema di prima (PluginShell): il corpo dentro una colonna intermedia tiene la barra di scorrimento lontana dal bordo', () => {
    // com'era PluginShell: la radice, poi LA COLONNA centrata (mx-auto), e dentro di lei il corpo
    const prima = '<div data-testid="pagina" class="no-drag absolute inset-0 z-20 flex flex-col bg-background">' +
      '<div data-page-shell="colonna" class="mx-auto flex min-h-0 w-full flex-col gap-3">' +
      '<div data-page-shell="header" class="shrink-0"><div data-page-shell="testata">testata</div></div>' +
      '<div data-page-shell="scroll" class="min-h-0 flex-1 overflow-y-auto scroll-thin">corpo</div>' +
      '</div></div>'
    expect(shellProblems(prima, 'pagina')).toEqual(['il corpo che scorre non è figlio diretto della radice pagina (è dentro <div data-page-shell="colonna">)', 'header non è figlio diretto della radice pagina'])
  })

  it('e blocca anche il corpo che non scorre (senza overflow-y-auto) o due corpi nella stessa vista', () => {
    const senzaScroll = '<div data-testid="pagina" class="absolute inset-0 flex flex-col"><div data-page-shell="scroll" class="scroll-thin min-h-0 flex-1">corpo</div></div>'
    expect(shellProblems(senzaScroll, 'pagina')).toEqual(['al corpo manca overflow-y-auto'])
    const due = '<div data-testid="pagina" class="absolute inset-0 flex flex-col"><div data-page-shell="scroll" class="scroll-thin min-h-0 flex-1 overflow-y-auto"><div data-page-shell="scroll" class="overflow-y-auto">corpo</div></div></div>'
    expect(shellProblems(due, 'pagina')).toEqual(['2 corpi data-page-shell="scroll" dentro pagina (attesi 1)'])
  })
})

describe('the page, its inner pages and the column use the shell of the catalog', () => {
  it('neither PluginPanel nor PluginCard writes `absolute inset-0` by hand: the scheme lives in the pieces (PageShell, ListPage, DetailColumn)', () => {
    expect(code(PANEL)).not.toContain('absolute inset-0')
    expect(code(CARD)).not.toContain('absolute inset-0')
    // the list is the ListPage of the shell; the inner pages are PageShell with the header of every page
    expect(PANEL).toMatch(/import \{ ListPage \} from '\.\/ui\/list-page'/)
    expect(PANEL).toMatch(/import \{ PageShell \} from '\.\/ui\/page-shell'/)
    expect(PANEL).toMatch(/import \{ PageHeader \} from '\.\/ui\/page-header'/)
    expect(code(PANEL).match(/<PageShell\b/g) ?? []).toHaveLength(1)
    expect(code(PANEL).match(/<PageHeader\b/g) ?? []).toHaveLength(1)
    expect(code(PANEL).match(/<ListPage\b/g) ?? []).toHaveLength(1)
    // the card is the column on the right (DetailColumn): no shell of its own, no header of a page
    expect(CARD).toMatch(/import \{ DetailColumn \} from '\.\/ui\/detail-column'/)
    expect(code(CARD).match(/<DetailColumn\b/g) ?? []).toHaveLength(1)
    expect(code(CARD)).not.toMatch(/<PageShell\b|<PageHeader\b/)
    // PluginShell is gone (DS5): nobody imports it (the comments may cite it: they tell what there was)
    expect(code(PANEL)).not.toMatch(/\bPluginShell\b/)
    expect(code(CARD)).not.toMatch(/\bPluginShell\b/)
  })

  const quiet = async (): Promise<void> => {
    const { useStore } = await import('../store')
    stubApiMethod('connectorsInstalled', () => ({ servers: [], plugins: [] }))
    stubApiMethod('skillsLibrary', () => ({ library: [], plugins: [] }))
    stubApiMethod('skillsCatalog', () => [])
    stubApiMethod('pluginsUsage', () => [])
    stubApiMethod('mcpList', () => [])
    stubApiMethod('getPermissions', () => ({ default: 'needs_approval', rules: [] }))
    stubApiMethod('changePermissions', () => ({ default: 'needs_approval', rules: [] }))
    setStoreStateForRender(useStore, {
      pluginOpen: true, pluginAt: null,
      connectors: [], composio: null, composioGateway: null,
      agents: [{ id: 'a-1', name: 'Competitoor', description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1 }]
    })
  }

  /** The widths of the content of a view, in the order they come (toolbar, body). */
  const widthsOf = (root: HtmlNode, testId: string): Array<string | undefined> =>
    findAll(findAll(root, (n) => n.attrs['data-testid'] === testId)[0]!, isContent).map((n) => n.attrs.style)

  it('the list and the four inner pages (api-reads, mcp, skill-import, skill-new) have the body that scrolls as a direct child of the root and the 46 row on top; the list is at page width on every tab, the inner pages at the width of the settings', async () => {
    await quiet()
    const { PluginPanel } = await import('../components/PluginPanel')
    const views: Array<[string, Record<string, unknown>, number]> = [
      ['all', {}, 2],
      ['connectors', { seg: 'connectors' }, 2],
      ['skills', { seg: 'skills' }, 2],
      ['api-reads', { view: 'api-reads' }, 1],
      ['mcp', { view: 'mcp' }, 1],
      ['skill-import', { view: 'skill-import', importRows: [{ name: 'lavoro', description: 'Riassume le email', sources: ['claude'], valid: true, existing: false, files: ['a.txt'] }] }, 1],
      ['skill-new', { view: 'skill-new' }, 1]
    ]
    for (const [name, initial, columns] of views) {
      const html = renderHtml(createElement(PluginPanel, { initial } as never))
      expect(shellProblems(html, 'plugin-page'), name).toEqual([])
      const root = parseHtml(html)
      const page = findAll(root, (n) => n.attrs['data-testid'] === 'plugin-page')[0]!
      // on top ONE row, the 46 one (the drag strip): the header of every page
      const head = findAll(page, (n) => n.attrs['data-col-head'] !== undefined)
      expect(head, name).toHaveLength(1)
      expect(has(head[0]!, 'h-col-head'), name).toBe(true)
      expect(head[0]!.parent!.parent!.parent, name).toBe(page)
      const widths = widthsOf(root, 'plugin-page')
      expect(widths, name).toHaveLength(columns)
      // the list keeps ONE width whichever tab is chosen; the inner pages have the width of the settings (664)
      const width = columns === 2 ? 'max-width:var(--w-page)' : 'max-width:var(--w-settings)'
      for (const w of widths) expect(w, name).toBe(width)
    }
  }, 30_000) // seven renders of the page (it loads the app catalog): on the macOS runner it went beyond the 5 s of the default

  it('the inner pages carry the arrow that returns to the plugins («Torna ai plugin»); the list keeps the discreet way back to the chat', async () => {
    await quiet()
    const { PluginPanel } = await import('../components/PluginPanel')
    for (const view of ['api-reads', 'mcp', 'skill-import', 'skill-new'] as const) {
      const root = parseHtml(renderHtml(createElement(PluginPanel, { initial: { view } } as never)))
      const back = findAll(root, (n) => n.tag === 'button' && n.attrs['aria-label'] === 'Torna ai plugin')
      expect(back, view).toHaveLength(1)
      expect(hasAncestor(back[0]!, (n) => n.attrs['data-page-shell'] === 'header'), view).toBe(true)
    }
    const root = parseHtml(renderHtml(createElement(PluginPanel, {})))
    expect(findAll(root, (n) => n.tag === 'button' && n.attrs['aria-label'] === 'Torna alla chat')).toHaveLength(1)
  })

  it('the column of the plugin (DetailColumn) is the right panel of the page: its body that scrolls holds the three panels and «Rimuovi»; the tabs stay pinned on top of it; the page keeps its own body', async () => {
    await quiet()
    const server: McpServerInfo = { id: 'srv-1', name: 'ufficio', transport: 'stdio', command: 'node', enabled: true, enabledFor: ['*'] }
    const { PluginCard } = await import('../components/PluginCard')
    const html = renderHtml(createElement(PluginCard, {
      server,
      initial: { tools: Array.from({ length: 20 }, (_, i) => ({ name: `tool_${i}`, description: `Strumento ${i}` })), permissions: { default: 'needs_approval', rules: [] } },
      onClose: () => undefined,
      onChanged: () => undefined
    } as never))
    const root = parseHtml(html)
    const card = findAll(root, (n) => n.attrs['data-testid'] === 'plugin-card')[0]!
    expect(card.tag).toBe('aside')
    expect(has(card, 'page-panel')).toBe(true)
    // the column does not cover the page: it has no layer of its own above it
    expect(has(card, 'z-30')).toBe(false)
    expect(findAll(card, (n) => n.attrs['data-col-head'] !== undefined)).toHaveLength(1)
    // the body that scrolls is the one of the column (the DetailColumn's), and holds the three panels: the last action and «Rimuovi» are reached by scrolling
    const body = findAll(card, (n) => n.attrs['data-detail-column'] === 'scroll')[0]!
    for (const cls of ['overflow-y-auto', 'min-h-0', 'flex-1']) expect(has(body, cls)).toBe(true)
    expect(findAll(body, (n) => n.attrs['data-testid'] === 'plugin-permissions')).toHaveLength(1)
    expect(findAll(body, (n) => n.attrs['data-testid'] === 'plugin-accounts')).toHaveLength(1)
    expect(textOf(body)).toContain('Rimuovi')
    // the inner tabs stay in the body, pinned at its top (the mockup keeps them out of the scroll)
    const tabs = findAll(body, (n) => n.attrs['data-testid'] === 'plugin-card-tabs')[0]!
    const pin = tabs.parent!.parent!
    for (const cls of ['sticky', 'top-0']) expect(has(pin, cls)).toBe(true)
    // and the page, with the column open, keeps its own body that scrolls as a direct child of its area
    const { PluginPanel } = await import('../components/PluginPanel')
    const pageHtml = renderHtml(createElement(PluginPanel, { initial: { installed: { servers: [server], plugins: [] }, card: { serverId: 'srv-1' } } } as never))
    const page = parseHtml(pageHtml)
    expect(findAll(page, (n) => n.attrs['data-testid'] === 'plugin-card')).toHaveLength(1)
    const pageBody = findAll(page, (n) => n.attrs['data-page-shell'] === 'scroll')
    expect(pageBody).toHaveLength(1)
    expect(hasAncestor(pageBody[0]!, (n) => n.attrs['data-testid'] === 'plugin-page')).toBe(true)
    expect(hasAncestor(pageBody[0]!, (n) => n.attrs['data-testid'] === 'plugin-card')).toBe(false)
  })
})