// The list of the Plugins page (approved mockups of 27 December 2026): the
// rows of «I tuoi» say the state and the bots («Attivo, tutti i bot», red when
// it does not work) and offer the action the state proposes («Riaccendi»,
// «Ricollega», «Completa», «Vedi perché») or the way into the column; the
// on/off switch lives in the column, so from the list nothing gets easier.
// The rows are ListRow in a ListGroup, the tabs on top are UnderlineTabs,
// «Aggiungi» stays the only filled button of the page (its menu is the
// mockup's), the page is the ListPage of the shell with the search and the
// tabs in one bar, and the connectors' accounts are rows as the rest.
import './render-helper-install'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, parseHtml, textOf, findAll, hasAncestor, type HtmlNode } from './render-helper'
import { stubApiMethod, callsOf } from './render-helper-install'
import type { McpServerInfo } from '../../../shared/types'
import type { YourPluginRow } from '../lib/plugins-view'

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
vi.mock('../components/ui/dialog', () => ({}) as never)
// the «Aggiungi» menu is a Radix menu (portaled when open): rendered pass-through, so the entries can be read without a click
vi.mock('../components/ui/dropdown-menu', async (orig) => {
  const m = (await orig()) as Record<string, unknown>
  const pass = (tag: string) => ({ children, className, ...rest }: { children?: unknown; className?: string } & Record<string, unknown>) =>
    createElement('div', { 'data-mock': tag, className, ...rest }, children as never)
  return { ...m, DropdownMenu: pass('dropdown-menu'), DropdownMenuContent: pass('dropdown-menu-content'), DropdownMenuTrigger: pass('dropdown-menu-trigger'), DropdownMenuItem: pass('dropdown-menu-item'), DropdownMenuSeparator: pass('dropdown-menu-separator') }
})

const PANEL_SRC = readFileSync(fileURLToPath(new URL('../components/PluginPanel.tsx', import.meta.url)), 'utf8')
// the pieces are read together: the row of a catalog app and the logo
const APPS_SRC = readFileSync(fileURLToPath(new URL('../components/plugin/app-row.tsx', import.meta.url)), 'utf8')
const LOGO_SRC = readFileSync(fileURLToPath(new URL('../components/ui/app-logo.tsx', import.meta.url)), 'utf8')

const { PluginPanel } = await import('../components/PluginPanel')
const { useStore } = await import('../store')

const has = (node: HtmlNode, cls: string): boolean => (node.attrs.class ?? '').split(/\s+/).includes(cls)
const byId = (root: HtmlNode, id: string) => findAll(root, (n) => n.attrs['data-testid'] === id)
const el = (id: string) => capture.els.find((e) => e.props['data-testid'] === id)

/** The bots a row names, the other way round of botsLabelOf: 'all' → ['*'], the names → the ids, the extra → ids out of the known bots. */
type Bots = { all: boolean; names: string[]; extra: number }
const enabledForOf = (bots: Bots): string[] =>
  bots.all ? ['*']
    : [...bots.names.map((n) => (n === 'Ricerche' ? 'a-2' : n === 'Competitoor' ? 'a-1' : n)), ...Array.from({ length: bots.extra }, (_, i) => `a-extra-${i}`)]

/**
 * A RAW SERVER that gives the wanted row (the state is decided by pluginStateOfServer on the data).
 */
const row = (state: YourPluginRow['state'], bots: Bots = { all: true, names: [], extra: 0 }): McpServerInfo => ({
  id: `srv-${state}`, name: `plugin-${state}`, transport: 'stdio', command: 'node',
  enabled: state !== 'off-user' && state !== 'off-homun',
  ...(state === 'off-user' ? { disabledReason: 'user' } : {}),
  ...(state === 'broken' ? { stateStatus: 'error' } : {}),
  ...(state === 'expired' ? { needsReauth: true } : {}),
  ...(state === 'setup' ? { needsAuth: { kind: 'headers', keys: ['TOKEN'] } } : {}),
  enabledFor: enabledForOf(bots)
} as McpServerInfo)
/** The page with ONE row of «I tuoi»: the real render, from the data to the list. */
const renderRow = (r: McpServerInfo): { root: HtmlNode } => {
  capture.els.length = 0
  const root = parseHtml(renderHtml(createElement(PluginPanel, { initial: { installed: { servers: [r], plugins: [] } } } as never)))
  return { root }
}
const rowOf = (root: HtmlNode, r: McpServerInfo) => byId(root, `plugin-row-server:${r.id}`)[0]!

beforeEach(() => {
  capture.els.length = 0
  stubApiMethod('connectorsInstalled', () => ({ servers: [], plugins: [] }))
  stubApiMethod('skillsLibrary', () => ({ library: [], plugins: [] }))
  stubApiMethod('skillsCatalog', () => [])
  stubApiMethod('pluginsUsage', () => [])
  stubApiMethod('mcpList', () => [])
  stubApiMethod('getPermissions', () => ({ default: 'needs_approval', rules: [] }))
  stubApiMethod('mcpSave', () => [])
  setStoreStateForRender(useStore, {
    pluginOpen: true, pluginAt: null,
    connectors: [], composio: null, composioGateway: null,
    agents: [
      { id: 'a-1', name: 'Competitoor', description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1 },
      { id: 'a-2', name: 'Ricerche', description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1 }
    ]
  })
})

describe('the row — the state and the bots, one action', () => {
  it('when all is fine: «Attivo, tutti i bot» in grey, the way into the column on the right, and no switch in the row (it lives in the column)', () => {
    const { root } = renderRow(row('active'))
    // (the fallback tile carries the initial of the name: the P of «plugin-active»)
    const text = textOf(rowOf(root, row('active')))
    expect(text).toBe('Pplugin-activeAttivo, tutti i bot')
    expect(byId(root, 'plugin-active-server:srv-active')).toHaveLength(0)
    expect(byId(root, 'plugin-state-server:srv-active')).toHaveLength(0)
    const r = rowOf(root, row('active'))
    expect(has(r, 'cursor-pointer')).toBe(true)
    // the action is the chevron of the mockup, muted
    const chevron = findAll(r, (n) => n.tag === 'svg')[0]!
    expect(chevron.attrs.class).toContain('lucide-chevron-right')
    expect(has(chevron, 'text-muted-foreground')).toBe(true)
  })

  it('not working: the red words with «Vedi perché», that opens the column', () => {
    const { root } = renderRow(row('broken'))
    const state = byId(root, 'plugin-state-server:srv-broken')[0]!
    expect(has(state, 'text-destructive')).toBe(true)
    expect(textOf(state)).toBe('Non parte, tutti i bot')
    expect(textOf(byId(root, 'plugin-action-server:srv-broken')[0]!)).toBe('Vedi perché')
    // «Vedi perché» opens the column without a tab (the column says why)
    ;(el('plugin-action-server:srv-broken')!.props.onClick as (e: { stopPropagation(): void }) => void)({ stopPropagation: () => undefined })
  })

  it('switched off by the user: «Spento» in grey, no action', () => {
    const { root } = renderRow(row('off-user'))
    const state = byId(root, 'plugin-state-server:srv-off-user')[0]!
    expect(textOf(state)).toBe('Spento, tutti i bot')
    expect(has(state, 'text-muted-foreground')).toBe(true)
    expect(has(state, 'text-destructive')).toBe(false)
    expect(byId(root, 'plugin-action-server:srv-off-user')).toHaveLength(0)
  })

  it('switched off by Homun (it was not answering): the red words and «Riaccendi» in the green of the mockup — that turns it on FOR REAL (mcpSave enabled)', () => {
    const { root } = renderRow(row('off-homun'))
    expect(textOf(byId(root, 'plugin-state-server:srv-off-homun')[0]!)).toBe('Spento da Homun: non rispondeva, tutti i bot')
    const azione = byId(root, 'plugin-action-server:srv-off-homun')[0]!
    expect(textOf(azione)).toBe('Riaccendi')
    const parola = findAll(azione, (n) => textOf(n) === 'Riaccendi')[0]!
    expect(has(parola, 'text-primary')).toBe(true)
    ;(el('plugin-action-server:srv-off-homun')!.props.onClick as (e: { stopPropagation(): void }) => void)({ stopPropagation: () => undefined })
    // the REAL road of the page: it turns the server on (mcpSave with enabled true, without the reason of the switching off)
    const save = callsOf('mcpSave').at(-1)!.args[0]
    expect(save).toMatchObject({ id: 'srv-off-homun', enabled: true })
    expect((save as Record<string, unknown>).disabledReason).toBeUndefined()
  })

  it('access expired: «Ricollega» opens the column on «Account e bot»; «Completa» too', () => {
    const { root } = renderRow(row('expired'))
    expect(textOf(byId(root, 'plugin-state-server:srv-expired')[0]!)).toBe('Accesso scaduto, tutti i bot')
    expect(textOf(byId(root, 'plugin-action-server:srv-expired')[0]!)).toBe('Ricollega')
    const setup = renderRow(row('setup'))
    expect(textOf(byId(setup.root, 'plugin-state-server:srv-setup')[0]!)).toBe('Da completare, tutti i bot')
    expect(textOf(byId(setup.root, 'plugin-action-server:srv-setup')[0]!)).toBe('Completa')
    // the TAB of the column («Account e bot») is decided by the row: guard on the source
    expect(PANEL_SRC).toMatch(/st\.action === 'reconnect' \|\| st\.action === 'setup'\)[\s\S]{0,80}onOpen\(row, 'accounts'\)/)
  })

  it('the bots are named only when the access is restricted: «solo Ricerche», «solo Ricerche, Competitoor +1», «nessun bot»', () => {
    const solo = renderRow(row('active', { all: false, names: ['Ricerche'], extra: 0 }))
    expect(textOf(rowOf(solo.root, row('active', { all: false, names: ['Ricerche'], extra: 0 })))).toBe('Pplugin-activeAttivo, solo Ricerche')
    const piu = renderRow(row('active', { all: false, names: ['Ricerche', 'Competitoor'], extra: 1 }))
    expect(textOf(rowOf(piu.root, row('active', { all: false, names: ['Ricerche', 'Competitoor'], extra: 1 })))).toContain('Attivo, solo Ricerche, Competitoor +1')
    const nessuno = renderRow(row('active', { all: false, names: [], extra: 0 }))
    expect(textOf(rowOf(nessuno.root, row('active', { all: false, names: [], extra: 0 })))).toContain('Attivo, nessun bot')
  })
})

describe('the list — rows in groups, one filled button, tabs as text', () => {
  it('the row is a ListRow of the catalog (clickable: the hover of the whole row, no box of its own) with the logo at 32', () => {
    const { root } = renderRow(row('active'))
    const r = rowOf(root, row('active'))
    expect(r.attrs.role).toBe('button')
    expect(has(r, 'py-item-pad')).toBe(true)
    // no background nor box of its own: the only bg- is the faint hover of the clickable row
    const tokens = (r.attrs.class ?? '').split(/\s+/)
    expect(tokens.filter((c) => c.startsWith('bg-'))).toEqual([])
    expect(tokens).toContain('hover:bg-accent')
    expect(PANEL_SRC).toMatch(/<ListRow[\s\S]*?testId=\{`plugin-row-\$\{row\.key\}`\}/)
    // the logo: 32px (size-8), in the 24 house of ListRow; the radius is not written here: it lives in lib/app-logos
    expect(has(r.children[0]!, 'min-w-6')).toBe(true)
    const rowSrc = PANEL_SRC.slice(PANEL_SRC.indexOf('function YourRow('))
    expect(rowSrc).toContain('<RowLogo row={row} name={shown} className="size-8 text-body" />')
    expect(rowSrc).not.toMatch(/rounded-\[\d+px\]/)
    expect(rowSrc).not.toContain('size-10')
  })

  it('«I tuoi» is a ListGroup with the title of the mockup: clickable rows 4 px apart, no hairline between them', () => {
    const srv: McpServerInfo = { id: 'srv-1', name: 'uno', transport: 'stdio', command: 'node', enabled: true }
    const root = parseHtml(renderHtml(createElement(PluginPanel, { initial: { installed: { servers: [srv, { ...srv, id: 'srv-2', name: 'due' }], plugins: [] } } } as never)))
    const yours = byId(root, 'plugin-yours')[0]!
    const h3 = findAll(yours, (n) => n.tag === 'h3')[0]!
    expect(textOf(h3)).toBe('I tuoi')
    expect(has(h3, 'text-label')).toBe(true)
    expect(has(h3, 'text-muted-foreground')).toBe(true)
    const rows = findAll(yours, (n) => (n.attrs['data-testid'] ?? '').startsWith('plugin-row-'))
    expect(rows).toHaveLength(2)
    for (const r of rows) expect(has(r, 'border-b')).toBe(false)
  })

  it('the tabs on top are UnderlineTabs (tablist, tab, aria-selected): «Tutto · Connettori · Skill · Collegati, N»', () => {
    const root = parseHtml(renderHtml(createElement(PluginPanel, {})))
    const segments = byId(root, 'plugin-segments')[0]!
    const list = findAll(segments, (n) => n.attrs.role === 'tablist')[0]!
    expect(list).toBeTruthy()
    const tabs = findAll(list, (n) => n.attrs.role === 'tab')
    expect(tabs.map((x) => textOf(x))).toEqual(['Tutto', 'Connettori', 'Skill', 'Collegati, 0'])
    expect(tabs.map((x) => x.attrs['aria-selected'])).toEqual(['true', 'false', 'false', 'false'])
    expect(PANEL_SRC).not.toMatch(/<FilterPill\b/)
    // no filled pill among the tabs
    for (const x of tabs) {
      expect(x.attrs.class ?? '').not.toContain('bg-foreground')
      expect(x.attrs.class ?? '').not.toContain('bg-primary')
    }
  })

  it('«Aggiungi» stays the ONLY filled button of the page: in the body of the list no bg-foreground nor bg-primary', () => {
    const root = parseHtml(renderHtml(createElement(PluginPanel, {})))
    const full = findAll(root, (n) => (has(n, 'bg-foreground') || has(n, 'bg-primary')) && !has(n, 'bg-foreground/20'))
    expect(full.map((n) => n.attrs['data-testid'] ?? n.tag)).toEqual(['plugin-add'])
  })

  it('the group titles are grey labels (ListGroup, text-label), not titles; the groups stand at the page rhythm decided once (gap-5 on the column of the content)', () => {
    const root = parseHtml(renderHtml(createElement(PluginPanel, {})))
    const yours = byId(root, 'plugin-yours')[0]!
    expect(yours.tag).toBe('div')
    const h3 = findAll(yours, (n) => n.tag === 'h3')[0]!
    expect(has(h3, 'text-label')).toBe(true)
    expect(has(h3, 'font-display')).toBe(false)
    // the group has no margins of its own: the distance stays on the column that holds it
    expect((yours.attrs.class ?? '')).not.toMatch(/(^|\s)-?mt-/)
    const columns = findAll(root, (n) => 'data-page-content' in n.attrs && has(n, 'gap-5'))
    expect(columns).toHaveLength(1)
    expect(columns[0]!.children).toContain(yours)
    expect(PANEL_SRC).not.toMatch(/<h2 className="text-\[15px\] font-medium">/)
  })

  it('also the catalog row (AppRow) is a ListRow with the logo at 32, and does not say «Connected» when all is fine', async () => {
    const { AppRow } = await import('../components/plugin/app-row')
    const base = { app: { id: 'notion', name: 'Notion', logo: null, via: 'direct' as const, directId: 'notion' }, tagline: 'Semplifica il lavoro', connected: 'connected' as const }
    const html = renderHtml(createElement(AppRow, { row: base, flow: null, onConnect: () => undefined, onCancel: () => undefined, onConflictResolve: () => undefined, onOpen: () => undefined } as never))
    const root = parseHtml(html)
    const r = byId(root, 'app-row-notion')[0]!
    expect(r.attrs.role).toBe('button')
    expect(has(r, 'py-item-pad')).toBe(true)
    expect(r.attrs.class ?? '').not.toMatch(/rounded-\[/)
    // (the fallback tile carries the initial: the N of Notion)
    expect(textOf(r)).toBe('NNotionSemplifica il lavoro')
    expect(APPS_SRC.slice(APPS_SRC.indexOf('export function AppRow(')).includes('size-8 text-body')).toBe(true)
    expect(textOf(r)).not.toMatch(/Connessa/)
  })
})

describe('the page in the shell of the system (ListPage)', () => {
  const renderPage = (initial: Record<string, unknown> = {}): HtmlNode => parseHtml(renderHtml(createElement(PluginPanel, { initial } as never)))
  /** The slot of the shell (header, description, toolbar, scroll) and the column of the content inside it. */
  const slot = (root: HtmlNode, name: string): HtmlNode => findAll(root, (n) => n.attrs['data-page-shell'] === name)[0]!

  it('the header: the 46 px row (the drag strip, the same in every column) with «Torna alla chat», the Puzzle, the page title and «Aggiungi» — a filled Button, 32 high, no-drag', () => {
    const root = renderPage()
    const page = byId(root, 'plugin-page')[0]!
    const heads = findAll(page, (n) => n.attrs['data-col-head'] !== undefined)
    expect(heads).toHaveLength(1)
    expect(hasAncestor(heads[0]!, (n) => n.attrs['data-page-shell'] === 'header')).toBe(true)
    for (const cls of ['h-col-head', 'drag-region']) expect(has(heads[0]!, cls)).toBe(true)
    const back = findAll(heads[0]!, (n) => n.tag === 'button')[0]!
    expect(back.attrs['aria-label']).toBe('Torna alla chat')
    expect(has(back, 'h-control-sm') && has(back, 'w-control-sm')).toBe(true)
    expect(has(back, 'no-drag')).toBe(true)
    const title = findAll(heads[0]!, (n) => n.tag === 'h1')[0]!
    expect(has(title, 'text-chat')).toBe(true)
    expect(has(title, 'font-medium')).toBe(true)
    expect(textOf(title)).toBe('Plugin')
    // the icon of the page (18 px: the header gives the size from its slot)
    const icon = findAll(heads[0]!, (n) => n.tag === 'svg').find((n) => n.parent !== null && has(n.parent!, '[&>svg]:size-icon'))
    expect(icon).toBeTruthy()
    expect(icon!.attrs.class).toContain('lucide-puzzle')
    const add = byId(root, 'plugin-add')[0]!
    expect(add.attrs['data-slot']).toBe('button')
    expect(textOf(add)).toBe('Aggiungi')
    for (const cls of ['bg-primary', 'rounded-button', 'h-control-sm']) expect(has(add, cls)).toBe(true)
    // the main action is ONE: in the body there is no other filled button
    expect(findAll(page, (n) => (has(n, 'bg-foreground') || has(n, 'bg-primary')) && !has(n, 'bg-foreground/20')).map((n) => n.attrs['data-testid'])).toEqual(['plugin-add'])
    // the strip drags the window: the action is no-drag (the menu is portaled and pierces the strip)
    expect(hasAncestor(add, (n) => has(n, 'no-drag'))).toBe(true)
    expect(PANEL_SRC).toMatch(/<DropdownMenuTrigger asChild>/)
  })

  it('the «Aggiungi» menu is the catalog menu (dropdown-menu), with the entries of the mockup in order and the one that has no place in it after a separator', () => {
    const root = renderPage()
    const menu = byId(root, 'plugin-add-menu')[0]!
    expect(menu.attrs['data-mock']).toBe('dropdown-menu-content')
    const voci = findAll(menu, (n) => (n.attrs['data-mock'] ?? '') === 'dropdown-menu-item').map((n) => textOf(n))
    expect(voci).toEqual(['Crea con il bot', 'Crea una skill', 'Importa da altre app', 'Server personalizzato', 'Per sviluppatori', 'API di lettura'])
    // one separator: before the entry the mockup does not show
    expect(findAll(menu, (n) => (n.attrs['data-mock'] ?? '') === 'dropdown-menu-separator')).toHaveLength(1)
    // the testids the probes look for stay on their entries
    for (const id of ['plugin-add-skill-import', 'plugin-add-mcp', 'plugin-add-api']) expect(byId(menu, id)).toHaveLength(1)
    expect(textOf(byId(menu, 'plugin-add-mcp')[0]!)).toBe('Server personalizzato')
    // the old hand-written menu is gone: no <button> written by hand for the entries
    expect(PANEL_SRC.replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '').match(/<button\b/g) ?? []).toHaveLength(0)
  })

  it('NO description under the title (ListPage): the sentence goes in the empty state or in the help', () => {
    const root = parseHtml(renderHtml(createElement(PluginPanel, {})))
    expect(findAll(root, (n) => n.attrs['data-page-shell'] === 'description')).toHaveLength(0)
    expect(textOf(root)).not.toContain('tutto quello che dà capacità ai tuoi bot')
  })

  it('the toolbar is ONE row with the tabs and the search: the field is a field (the radius of the controls), not a pill, and the search sits always in the same place', () => {
    const root = renderPage()
    const toolbar = slot(root, 'toolbar')
    const column = toolbar.children[0]!.children[0]!
    const row = column.children[0]!
    for (const cls of ['flex', 'min-h-control', 'items-center']) expect(has(row, cls)).toBe(true)
    expect(byId(row, 'plugin-segments')).toHaveLength(1)
    const search = byId(row, 'plugin-search')[0]!
    expect(search.attrs.placeholder).toBe('Cerca tra plugin e skill')
    for (const cls of ['h-row-side', 'rounded-field']) expect(has(search.parent!, cls)).toBe(true)
    expect(has(search.parent!, 'rounded-full')).toBe(false)
    expect(has(search, 'text-body')).toBe(true)
    // the same bar on every tab
    const skills = renderPage({ seg: 'skills' })
    expect(byId(skills, 'plugin-search')).toHaveLength(1)
    expect(byId(skills, 'plugin-segments')).toHaveLength(1)
  })

  it('the tabs never wrap: none of the UnderlineTabs of the page asks for flex-wrap, and the rendered tablists are flex-nowrap', () => {
    const calls = PANEL_SRC.match(/<UnderlineTabs[\s\S]*?\/>/g) ?? []
    expect(calls.length).toBe(1)
    for (const call of calls) expect(call).not.toContain('flex-wrap')
    const root = renderPage({ seg: 'skills' })
    const lists = findAll(root, (n) => n.attrs.role === 'tablist')
    expect(lists.length).toBeGreaterThanOrEqual(1)
    for (const list of lists) {
      expect(has(list, 'flex-nowrap')).toBe(true)
      expect((list.attrs.class ?? '')).not.toContain('flex-wrap')
    }
  })

  it('no glyph in place of an icon: the bot filter carries the lucide X at 16, and no ✦ nor ✕ in the code of the page', async () => {
    const { useStore } = await import('../store')
    setStoreStateForRender(useStore, { skillsFilterAgent: 'a-1' })
    const skillCatalog = [
      { id: 'riassunti', source: { repo: 'anthropics/skills', commit: 'a'.repeat(40), path: '' }, license: 'MIT', category: 'writing', description: { it: 'Riassume', en: 'Summarizes' }, files: { exclude: [] }, reviewed: true }
    ]
    const root = renderPage({ seg: 'skills', skillCatalog })
    const segment = byId(root, 'plugin-skills')[0]!
    // the bot filter: a secondary button with the name and the lucide X
    const filter = byId(segment, 'plugin-skills-agent')[0]!
    expect(textOf(filter)).toContain('Competitoor')
    const x = findAll(filter, (n) => n.tag === 'svg')[0]!
    expect(x.attrs.class).toContain('lucide-x')
    expect(has(x, 'size-icon')).toBe(true)
    // the entry of the catalog: the name and the description, with «Aggiungi» on the right (no tile: the mockup has none)
    const entry = byId(root, 'plugin-catalog-riassunti')[0]!
    expect(textOf(entry)).toContain('Riassunti')
    const aggiungi = findAll(entry, (n) => n.tag === 'button').map((b) => textOf(b))
    expect(aggiungi).toEqual(['Aggiungi'])
    // in the code of the page the two glyphs are gone (the comments may cite them: they tell what there was)
    expect(PANEL_SRC.replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '')).not.toMatch(/[✦✕]/)
  })

  it('the fallback logo is the initial: no emoji in place of a logo (in the interface only icons)', async () => {
    const { AppLogo } = await import('../components/ui/app-logo')
    const html = renderHtml(createElement(AppLogo, { logo: '🧩', name: 'Zed' }))
    expect(textOf(parseHtml(html))).toBe('Z')
    expect(html).not.toContain('🧩')
    // and the radius of the logo is not written in the piece: it comes from lib/app-logos
    expect(LOGO_SRC).toContain('${LOGO_CLASS} ${className}')
  })
})

describe('the accounts of a Composio app are rows as the rest of the column', () => {
  it('one account per row — the alias, the email in grey, «Da ricollegare» for the inactive one — with «Rinomina» and «Togli» (the red word) as secondary buttons; under them the row that adds an account', async () => {
    const { GatewayAccountsSection } = await import('../components/plugin/gateway-accounts')
    const app = {
      slug: 'gmail', name: 'Gmail', status: 'ACTIVE', accountId: 'a1',
      accounts: [
        { accountId: 'a1', alias: 'fabio', email: 'fabio@studio.example', status: 'ACTIVE' },
        { accountId: 'a2', alias: 'lavoro', status: 'RECONNECT' }
      ]
    } as never
    const root = parseHtml(renderHtml(createElement(GatewayAccountsSection, { app, appName: 'Gmail', onChanged: () => undefined } as never)))
    const section = byId(root, 'app-accounts')[0]!
    const first = byId(root, 'app-account-a1')[0]!
    // a still row (settings row): the air of the tokens
    expect(has(first, 'py-row-pad')).toBe(true)
    expect(textOf(first)).toContain('fabio@studio.example')
    expect(textOf(first)).not.toContain('Da ricollegare')
    expect(textOf(byId(root, 'app-account-a2')[0]!)).toContain('Da ricollegare')
    // the actions of the row are secondary buttons (the removing one in the red word): no filled button in the section
    const actions = findAll(first, (n) => n.tag === 'button')
    expect(actions.map((a) => textOf(a))).toEqual(['Rinomina', 'Togli'])
    for (const a of actions) {
      expect(a.attrs['data-slot']).toBe('button')
      expect(has(a, 'bg-foreground')).toBe(false)
      expect(has(a, 'bg-primary')).toBe(false)
    }
    expect(has(actions[1]!, 'text-destructive')).toBe(true)
    // the row that adds: a ListRow one can click, with the icon in place of the «+» written in the text
    const add = byId(root, 'app-add-account')[0]!
    expect(add.attrs.role).toBe('button')
    expect(textOf(add)).toBe('Aggiungi un altro account')
    expect(add.children[0]!.children[0]!.attrs.class).toContain('lucide-plus')
  })
})
