// The plugin's column (mockups approved on 29 December 2026): what opens on the right of the Plugins page.
// Whose account it is and the switch; under them what is wrong, with its command; then «Panoramica · Permessi ·
// Account e bot», which stay while the tab scrolls. Where it comes from and where the data go are under «Dettagli».
import './render-helper-install'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, parseHtml, textOf, findAll, hasAncestor, type HtmlNode } from './render-helper'
import { stubApiMethod, callsOf } from './render-helper-install'
import type { McpServerInfo, PermissionsConfig } from '../../../shared/types'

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
// the ⋯ menu is a Radix menu (portaled when open): rendered pass-through, so the entries can be read without a click
vi.mock('../components/ui/dropdown-menu', async (orig) => {
  const m = (await orig()) as Record<string, unknown>
  const pass = (tag: string) => ({ children, className, ...rest }: { children?: unknown; className?: string } & Record<string, unknown>) =>
    createElement('div', { 'data-mock': tag, className, ...rest }, children as never)
  return { ...m, DropdownMenu: pass('dropdown-menu'), DropdownMenuContent: pass('dropdown-menu-content'), DropdownMenuTrigger: pass('dropdown-menu-trigger'), DropdownMenuItem: pass('dropdown-menu-item') }
})

const CARD_SRC = readFileSync(fileURLToPath(new URL('../components/PluginCard.tsx', import.meta.url)), 'utf8')
const ROWS_SRC = readFileSync(fileURLToPath(new URL('../components/plugin/ServerSecretRows.tsx', import.meta.url)), 'utf8')

const { PluginCard } = await import('../components/PluginCard')
const { useStore } = await import('../store')

const SERVER: McpServerInfo = {
  id: 'srv-ufficio', name: 'ufficio', transport: 'stdio', command: 'node', args: ['ufficio-mcp.mjs'],
  enabled: true, enabledFor: ['*'], source: { kind: 'registry', name: 'ufficio' }
}
const HTTP: McpServerInfo = { id: 'srv-http', name: 'ufficio', transport: 'http', url: 'https://mcp.ufficio.example/mcp', enabled: true, enabledFor: ['*'] }
const TOOLS = [
  { name: 'search_emails', description: 'Cerca nella posta', annotations: { readOnlyHint: true } },
  { name: 'read_email', description: 'Legge un messaggio', annotations: { readOnlyHint: true } },
  { name: 'create_draft', description: 'Prepara una bozza' },
  { name: 'send_email', description: 'Invia un messaggio' },
  { name: 'delete_email', description: 'Cestina', annotations: { destructiveHint: true } }
]
const PERMS: PermissionsConfig = { default: 'needs_approval', rules: [{ tool: 'mcp__*', pattern: '*', mode: 'needs_approval' }] }

beforeEach(() => {
  capture.els.length = 0
  stubApiMethod('getPermissions', () => PERMS)
  stubApiMethod('changePermissions', () => ({ default: 'needs_approval', rules: [] }))
  stubApiMethod('connectorsSetEnabledFor', () => ({ ok: true }))
  stubApiMethod('mcpDelete', () => undefined)
  stubApiMethod('mcpTest', () => ({ ok: true, tools: ['mcp__ufficio__search_emails', 'mcp__ufficio__read_email'] }))
  setStoreStateForRender(useStore, {
    agents: [
      { id: 'a-1', name: 'Competitoor', description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1 },
      { id: 'a-2', name: 'Ricerche', description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1 }
    ],
    connectors: [], composio: null, composioGateway: null
  })
})

const has = (node: HtmlNode, cls: string): boolean => (node.attrs.class ?? '').split(/\s+/).includes(cls)
const bgTokens = (node: HtmlNode): string[] => (node.attrs.class ?? '').split(/\s+/).filter((c) => c.startsWith('bg-') && !c.startsWith('hover:'))
const byId = (root: HtmlNode, id: string) => findAll(root, (n) => n.attrs['data-testid'] === id)
const el = (id: string) => capture.els.find((e) => e.props['data-testid'] === id)
/** How many calls to an api method from here on (the registry of the fake api lasts for the whole file). */
const counter = (method: string): (() => unknown[][]) => {
  const from = callsOf(method).length
  return () => callsOf(method).slice(from).map((c) => c.args)
}
/** The column of a server, with the initial data of the tests (without effects). */
const render = (server: McpServerInfo = SERVER, initial: Record<string, unknown> = {}, handlers: Record<string, unknown> = {}): HtmlNode => {
  capture.els.length = 0
  return parseHtml(renderHtml(createElement(PluginCard, {
    server,
    initial: { tools: TOOLS, permissions: PERMS, ...initial },
    onClose: () => undefined,
    onChanged: () => undefined,
    ...handlers
  } as never)))
}
/** The lines of Panoramica: the labels, in order. */
const factLabels = (overview: HtmlNode): string[] => findAll(overview, (n) => n.tag === 'dt').map((d) => textOf(d))
const factValue = (overview: HtmlNode, label: string): string => {
  const dt = findAll(overview, (n) => n.tag === 'dt' && textOf(n) === label)[0]!
  return textOf(dt.parent!.children[dt.parent!.children.indexOf(dt) + 1]!)
}

describe('the column — the head', () => {
  it('named after the plugin; the sign at 20, one grey line that says the kind and where it runs, the switch WITHOUT a word next to it, the ⋯ beside the ✕', () => {
    const root = render()
    const card = byId(root, 'plugin-card')[0]!
    expect(card.tag).toBe('aside')
    expect(card.attrs['aria-label']).toBe('ufficio')
    const head = byId(root, 'plugin-card-head')[0]!
    expect(textOf(head)).toBe('Server MCP, sul tuo Mac')
    expect(el('plugin-card-active')!.props['aria-label']).toBe('Acceso')
    expect(findAll(head, (n) => has(n, 'size-5'))).toHaveLength(1)
    const menu = byId(root, 'plugin-card-menu-trigger')[0]!
    expect(hasAncestor(menu, (n) => n.attrs['data-col-head'] !== undefined)).toBe(true)
  })

  it('the grey line says whose account it is, when there is one', () => {
    expect(textOf(byId(render({ ...HTTP, auth: { kind: 'oauth' } }), 'plugin-card-gray')[0]!)).toBe('Server MCP, con il tuo account')
    expect(textOf(byId(render({ ...SERVER, source: { kind: 'npm', package: 'x', version: '1' } }), 'plugin-card-gray')[0]!)).toBe('Server MCP, nel computer isolato')
  })

  it('no words when all is well or you switched it off; broken in red with the reason and «Riprova»; expired with «Ricollega»', () => {
    expect(byId(render(), 'plugin-card-state')).toHaveLength(0)
    expect(byId(render({ ...SERVER, enabled: false, disabledReason: 'user' }), 'plugin-card-state')).toHaveLength(0)
    expect(el('plugin-card-active')!.props['aria-checked']).toBe(false)
    const rotto = render({ ...SERVER, stateStatus: 'error', stateError: 'spawn node ENOENT' })
    const stato = byId(rotto, 'plugin-card-state')[0]!
    expect(stato.attrs.role).toBe('alert')
    expect(textOf(stato)).toContain('Non parte')
    expect(textOf(byId(rotto, 'plugin-card-why')[0]!)).toBe('spawn node ENOENT')
    expect(byId(rotto, 'plugin-card-retry')).toHaveLength(1)
    const scaduto = render({ ...HTTP, auth: { kind: 'oauth' }, needsReauth: true })
    expect(textOf(byId(scaduto, 'plugin-card-state')[0]!)).toContain('Il collegamento è scaduto')
    const reconnects = counter('connectorsReconnectServer')
    ;(el('plugin-card-reconnect-now')!.props.onClick as () => void)()
    expect(reconnects()).toEqual([['srv-http']])
  })

  it('switched off by Homun: «Riaccendi» IN PLACE OF the switch, and it turns it on (mcpSave enabled true without a reason)', () => {
    const root = render({ ...SERVER, enabled: false, firstOkAt: 1 })
    expect(byId(root, 'plugin-card-active')).toHaveLength(0)
    expect(textOf(byId(root, 'plugin-card-state')[0]!)).toContain('Spento da Homun: non rispondeva')
    ;(el('plugin-card-reenable')!.props.onClick as () => void)()
    const saved = callsOf('mcpSave').slice(-1)[0]!.args[0] as { enabled: boolean; disabledReason?: string }
    expect(saved.enabled).toBe(true)
    expect(saved.disabledReason).toBeUndefined()
  })
})

describe('the inner tabs stay while the tab scrolls', () => {
  it('one tablist: Panoramica · Permessi · Account e bot, aria-selected on the active one, pinned at the top of the scroll', () => {
    const root = render()
    const list = byId(root, 'plugin-card-tabs')[0]!
    expect(list.attrs.role).toBe('tablist')
    const tabs = findAll(list, (n) => n.attrs.role === 'tab')
    expect(tabs.map((x) => textOf(x))).toEqual(['Panoramica', 'Permessi', 'Account e bot'])
    expect(tabs.map((x) => x.attrs['aria-selected'])).toEqual(['true', 'false', 'false'])
    expect(tabs.map((x) => x.attrs.tabindex)).toEqual(['0', '-1', '-1'])
    const pin = list.parent!
    for (const cls of ['sticky', 'top-0', 'bg-background']) expect(has(pin, cls), cls).toBe(true)
    expect(byId(pin, 'plugin-card-head')).toHaveLength(1)
    expect(hasAncestor(list, (n) => n.attrs['data-detail-column'] === 'scroll')).toBe(true)
  })
})

describe('Panoramica: what it is, whose account, who uses it, since when', () => {
  it('«Tipo» · «Account» · «Bot» · «Collegato», the last one only when the data has it; the rest waits under «Dettagli»', () => {
    const overview = byId(render({ ...HTTP, enabledFor: ['a-2'], firstOkAt: new Date(new Date().getFullYear(), 11, 20).getTime() }), 'plugin-overview')[0]!
    expect(factLabels(overview)).toEqual(['Tipo', 'Account', 'Bot', 'Collegato'])
    expect(factValue(overview, 'Tipo')).toBe('Server MCP')
    expect(factValue(overview, 'Account')).toBe('Nessun account')
    expect(factValue(overview, 'Bot')).toBe('Ricerche')
    expect(factValue(overview, 'Collegato')).toBe('dal 20 dicembre')
    const plain = byId(render(), 'plugin-overview')[0]!
    expect(factLabels(plain)).toEqual(['Tipo', 'Account', 'Bot'])
    expect(factValue(plain, 'Bot')).toBe('Tutti')
    expect(findAll(plain, (n) => n.attrs['aria-expanded'] === 'false').map(textOf)).toEqual(['Dettagli'])
  })

  it('«Dettagli»: where it comes from, where it runs and where the data go; a command as it is written, and no line without a fact', () => {
    const http = byId(render(HTTP, { details: true }), 'plugin-overview-details')[0]!
    expect(factLabels(http)).toEqual(['Da dove viene', 'Sicurezza', 'Comando', 'Dati'])
    expect(factValue(http, 'Da dove viene')).toBe('Sul tuo Mac')
    expect(factValue(http, 'Sicurezza')).toBe('Gira sul tuo Mac, le chiavi stanno cifrate sul tuo Mac')
    expect(factValue(http, 'Comando')).toBe('https://mcp.ufficio.example/mcp')
    expect(factValue(http, 'Dati')).toBe('I dati vanno a mcp.ufficio.example')
    const stdio = byId(render(SERVER, { details: true }), 'plugin-overview-details')[0]!
    expect(factLabels(stdio)).toEqual(['Da dove viene', 'Sicurezza', 'Comando'])
    expect(factValue(stdio, 'Da dove viene')).toBe('Il server del fornitore · ufficio')
    expect(factValue(stdio, 'Comando')).toBe('node ufficio-mcp.mjs')
  })
})

describe('Permessi: a section per kind, a choice per tool', () => {
  it('the title «name · N» with the choice for all on the right, one line per tool with its own; the F8 sentence at the bottom', () => {
    const root = render()
    const read = byId(root, 'plugin-group-read')[0]!
    expect(textOf(byId(root, 'plugin-group-head-read')[0]!)).toBe('Sola lettura · 2')
    expect(findAll(read, (n) => n.tag === 'select').map((n) => n.attrs['aria-label'])).toEqual(['Sola lettura', 'Search emails', 'Read email'])
    const tool = byId(root, 'plugin-tool-search_emails')[0]!
    // what it does, in the words of who made it, under the pointer
    expect(findAll(tool, (n) => n.attrs.title === 'search_emails: Cerca nella posta')).toHaveLength(1)
    expect(textOf(byId(root, 'plugin-permissions')[0]!)).toMatch(/Dopo che un bot ha letto contenuti non fidati, le azioni di scrittura tornano a chiedere anche se le hai consentite\.$/)
  })

  it('a connector without a list of its own says so instead of loading for ever', () => {
    const app = { row: { app: { id: 'gmail', name: 'Gmail', logo: null, via: 'composio', composioSlug: 'gmail' }, tagline: null, connected: 'connected' } } as never
    const root = parseHtml(renderHtml(createElement(PluginCard, { app, server: undefined, initial: { tools: [], permissions: PERMS }, onClose: () => undefined, onChanged: () => undefined } as never)))
    expect(textOf(byId(root, 'plugin-permissions')[0]!)).toBe('Nessuno strumento elencato.')
  })
})

describe('Account e bot', () => {
  it('«Chi lo usa»: «Tutti i bot» with the switch, then ONE BOT PER ROW (the name on the left, the switch on the right)', () => {
    const root = render()
    const accounts = byId(root, 'plugin-accounts')[0]!
    const list = byId(root, 'plugin-card-bots')[0]!
    const rows = list.children.slice(1)
    expect(rows.map((r) => textOf(r))).toEqual(['Tutti i bot', 'Competitoor', 'Ricerche'])
    for (const r of rows) expect(findAll(r, (n) => n.attrs.role === 'switch')).toHaveLength(1)
    expect(textOf(accounts)).toContain('Account')
    expect(textOf(accounts)).toContain('Nessun account')
  })

  it('the switch of a bot writes enabledFor: from «all», switching one off keeps ALL THE OTHERS', async () => {
    render()
    const switches = capture.els.filter((e) => e.type === 'button' && e.props.role === 'switch')
    const competitoor = switches.find((e) => e.props['aria-label'] === 'Competitoor')!
    ;(competitoor.props.onClick as () => void)()
    await new Promise((r) => setTimeout(r, 0))
    expect(callsOf('connectorsSetEnabledFor').slice(-1)[0]!.args).toEqual(['server', 'srv-ufficio', ['a-2']])
  })

  it('«Rimuovi» at the bottom is the red word: it asks, then «Rimuovi davvero» calls the right RPC, updates and closes', async () => {
    const deletes = counter('mcpDelete')
    const uninstalls = counter('connectorsUninstallServer')
    const root = render()
    const rimuovi = byId(root, 'plugin-card-remove-bottom')[0]!
    expect(textOf(rimuovi)).toBe('Rimuovi')
    expect(has(rimuovi, 'text-destructive')).toBe(true)
    expect(has(rimuovi, 'bg-primary')).toBe(false)
    ;(el('plugin-card-remove-bottom')!.props.onClick as () => void)()
    expect(deletes()).toHaveLength(0)
    expect(uninstalls()).toHaveLength(0)
    // with the confirmation open (initial state, for the render without re-render) the button says «Rimuovi davvero»
    const onChanged = vi.fn()
    const onClose = vi.fn()
    const open = render(SERVER, { confirmRemove: true }, { onClose, onChanged })
    expect(textOf(byId(open, 'plugin-card-remove-bottom')[0]!)).toBe('Rimuovi davvero')
    ;(el('plugin-card-remove-bottom')!.props.onClick as () => Promise<void>)()
    await new Promise((r) => setTimeout(r, 0))
    // this server comes from the registry: the right road is the uninstall (the secrets follow the server)
    expect(uninstalls()).toEqual([['srv-ufficio']])
    expect(onChanged).toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })
})

describe('the ⋯ menu of the head', () => {
  const items = (root: HtmlNode): string[] => findAll(byId(root, 'plugin-card-menu')[0]!, (n) => (n.attrs['data-mock'] ?? '') === 'dropdown-menu-item').map((i) => textOf(i))

  it('for a server: «Prova la connessione», «Ricollega» only for OAuth, and «Rimuovi»; for a connector «Scollega», nothing when it is not connected', () => {
    expect(items(render())).toEqual(['Prova la connessione', 'Rimuovi'])
    expect(items(render({ ...HTTP, auth: { kind: 'oauth' } }))).toEqual(['Prova la connessione', 'Ricollega', 'Rimuovi'])
    expect(CARD_SRC).toContain('data-testid="plugin-card-menu"')
    const notion = (connected: string | null): HtmlNode => parseHtml(renderHtml(createElement(PluginCard, { app: { row: { app: { id: 'notion', name: 'Notion', logo: null, via: 'direct', directId: 'notion' }, tagline: null, connected } }, server: undefined, initial: { tools: [], permissions: PERMS }, onClose: () => undefined, onChanged: () => undefined } as never)))
    expect(items(notion('connected'))).toEqual(['Scollega'])
    expect(byId(notion(null), 'plugin-card-menu-trigger')).toHaveLength(0)
  })

  it('«Prova la connessione» calls mcpTest on the server; the outcome is written in the head (plugin-card-test-result) until the next one', async () => {
    render()
    ;(el('plugin-card-test')!.props.onSelect as () => void)()
    await new Promise((r) => setTimeout(r, 0))
    expect(callsOf('mcpTest').slice(-1)[0]!.args).toEqual(['srv-ufficio'])
    expect(CARD_SRC).toContain('testId="plugin-card-test-result"')
  })
})

describe('the column does not use SettingsGroup / SettingsRow', () => {
  it('neither PluginCard nor its secret rows import them; the ones of the Settings are not changed', () => {
    for (const src of [CARD_SRC, ROWS_SRC]) {
      expect(src).not.toMatch(/import \{ SettingsGroup \}/)
      expect(src).not.toMatch(/import \{ SettingsRow \}/)
      expect(src).not.toMatch(/<SettingsGroup\b|<SettingsRow\b/)
    }
    expect(ROWS_SRC).toMatch(/<PanelItem\b/)
    const row = readFileSync(fileURLToPath(new URL('../components/settings/SettingsRow.tsx', import.meta.url)), 'utf8')
    expect(row).toContain('@[420px]:flex-row')
  })
})

describe('the column is the DetailColumn of the catalog', () => {
  /** The 46 px row of the column: the one DetailColumn puts on top. */
  const row = (root: HtmlNode): HtmlNode => findAll(root, (n) => n.attrs['data-col-head'] !== undefined)[0]!

  it('the head is the 46 px row of every column (the drag strip, on top) with the name of the plugin as title and the ✕ that closes; the column is the right panel of the page', () => {
    const root = render()
    const card = byId(root, 'plugin-card')[0]!
    expect(has(card, 'page-panel')).toBe(true)
    const heads = findAll(card, (n) => n.attrs['data-col-head'] !== undefined)
    expect(heads).toHaveLength(1)
    for (const cls of ['h-col-head', 'drag-region']) expect(has(heads[0]!, cls)).toBe(true)
    expect(card.children[0]).toBe(heads[0])
    const title = findAll(row(root), (n) => has(n, 'font-medium'))[0]!
    expect(textOf(title)).toBe('ufficio')
    const close = findAll(row(root), (n) => n.tag === 'button').at(-1)!
    expect(close.attrs['aria-label']).toBe('Chiudi la colonna')
    expect(CARD_SRC).toMatch(/import \{ DetailColumn \} from '\.\/ui\/detail-column'/)
    expect(CARD_SRC).not.toMatch(/<PageShell\b|<PageHeader\b/)
  })

  it('the grey line, the state and the reason are UNDER the 46 row, in the head of the column: the row stays 46 in every state', () => {
    const ok = render()
    const gray = byId(ok, 'plugin-card-gray')[0]!
    expect(hasAncestor(gray, (n) => n.attrs['data-col-head'] !== undefined)).toBe(false)
    expect(hasAncestor(gray, (n) => n.attrs['data-detail-column'] === 'scroll')).toBe(true)
    const rotto = render({ ...SERVER, stateStatus: 'error', stateError: 'spawn node ENOENT' })
    const stato = byId(rotto, 'plugin-card-state')[0]!
    expect(hasAncestor(stato, (n) => n.attrs['data-col-head'] !== undefined)).toBe(false)
    expect(textOf(byId(rotto, 'plugin-card-why')[0]!)).toBe('spawn node ENOENT')
  })

  it('the controls of the head: the ⋯ is a Button icon only, out of the drag strip, the switch is the one of the catalog (36 × 22)', () => {
    const root = render()
    const trigger = byId(root, 'plugin-card-menu-trigger')[0]!
    expect(trigger.attrs['data-slot']).toBe('button')
    expect(trigger.attrs['aria-label']).toBe('Altre azioni')
    expect(has(trigger, 'no-drag')).toBe(true)
    const toggle = byId(root, 'plugin-card-active')[0]!
    expect(has(toggle, 'w-9')).toBe(true)
    expect(has(toggle, 'h-5.5')).toBe(true)
  })

  it('«Riaccendi» and «Connetti» are Buttons in tone (secondary): the filled action of the page is «Aggiungi» only', () => {
    const spento = render({ ...SERVER, enabled: false, firstOkAt: 1 })
    const riaccendi = byId(spento, 'plugin-card-reenable')[0]!
    expect(riaccendi.attrs['data-slot']).toBe('button')
    expect(has(riaccendi, 'border-input')).toBe(true)
    expect(has(riaccendi, 'bg-primary')).toBe(false)
    expect(has(riaccendi, 'h-chip')).toBe(true)
    // a connector not connected: «Connetti» in tone (secondary), with its testid
    capture.els.length = 0
    const app = { row: { app: { id: 'notion', name: 'Notion', logo: null, via: 'direct', directId: 'notion' }, tagline: null, connected: null } } as never
    const root = parseHtml(renderHtml(createElement(PluginCard, { app, server: undefined, initial: { tools: [], permissions: PERMS }, onConnect: () => undefined, onClose: () => undefined, onChanged: () => undefined } as never)))
    const connetti = byId(root, 'plugin-card-connect-notion')[0]!
    expect(connetti.attrs['data-slot']).toBe('button')
    expect(has(connetti, 'border-input')).toBe(true)
    expect(has(connetti, 'bg-foreground')).toBe(false)
    expect(has(connetti, 'bg-primary')).toBe(false)
  })

  it('the titles («Account», «Chi lo usa») are small and grey, and the panels stand 14 apart', () => {
    const root = render()
    const accounts = byId(root, 'plugin-accounts')[0]!
    expect(findAll(accounts, (n) => n.tag === 'h3').map((n) => textOf(n))).toEqual(['Account', 'Chi lo usa'])
    // the panels are siblings in the column of the content, 14 apart (gap-side-group)
    const content = accounts.parent!
    for (const cls of ['flex', 'flex-col', 'gap-side-group']) expect(has(content, cls)).toBe(true)
    expect(content.children.map((n) => n.attrs['data-testid'])).toEqual([undefined, 'plugin-overview', 'plugin-permissions', 'plugin-accounts'])
  })

  it('«Rimuovi» at the bottom is the red word: a Button destructive, red in the word and at the pointer', () => {
    const root = render()
    const rimuovi = byId(root, 'plugin-card-remove-bottom')[0]!
    expect(rimuovi.attrs['data-slot']).toBe('button')
    expect(has(rimuovi, 'text-destructive')).toBe(true)
    expect(has(rimuovi, 'border-input')).toBe(true)
    expect(has(rimuovi, 'bg-foreground')).toBe(false)
    expect(has(rimuovi, 'bg-primary')).toBe(false)
  })
})
