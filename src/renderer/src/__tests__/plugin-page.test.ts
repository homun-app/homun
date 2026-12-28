// Fase plugin (PL1): la voce «Plugin» nella barra e la casa unica (tavola 8).
// La voce fissa tra «Da approvare» e «Attività» (anche in rotaia); dal menu
// dell'account SPARISCONO «Collega app», «Skill» e «Server MCP»; i rimandi
// di oggi portano alla pagina Plugin nel punto giusto; la pagina occupa
// l'area centrale come Libreria e Attività (B1) con ricerca, le schede e il
// menu «Aggiungi». Aspetto dei mockup approvati (27 dicembre 2026): le
// schede «Tutto · Connettori · Skill · Collegati, N», le righe dicono lo
// stato coi bot, la tabella «Collegati» ha le colonne del mockup e la scheda
// di un plugin si apre nella colonna a destra. Senza DOM (niente jsdom):
// guardie sul sorgente + render vero del componente con l'api finta.
import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, parseHtml, textOf, findAll, dialogPassThroughMock, type HtmlNode } from './render-helper'
import { callsOf, stubApiMethod } from './render-helper-install'

vi.mock('../components/ui/dialog', () => dialogPassThroughMock())
// the «Aggiungi» menu is a Radix menu (portaled when open): here it is rendered pass-through, so the entries can be read without a click
vi.mock('../components/ui/dropdown-menu', async (orig) => {
  const m = (await orig()) as Record<string, unknown>
  const pass = (tag: string) => ({ children, className, ...rest }: { children?: unknown; className?: string } & Record<string, unknown>) =>
    createElement('div', { 'data-mock': tag, className, ...rest }, children as never)
  return { ...m, DropdownMenu: pass('dropdown-menu'), DropdownMenuContent: pass('dropdown-menu-content'), DropdownMenuTrigger: pass('dropdown-menu-trigger'), DropdownMenuItem: pass('dropdown-menu-item'), DropdownMenuSeparator: pass('dropdown-menu-separator') }
})

const SIDEBAR = fileURLToPath(new URL('../components/Sidebar.tsx', import.meta.url))
const APP = fileURLToPath(new URL('../App.tsx', import.meta.url))
const STORE = fileURLToPath(new URL('../store.ts', import.meta.url))
const CARDS = fileURLToPath(new URL('../components/ConnectorCards13.tsx', import.meta.url))
const SUGGESTIONS = fileURLToPath(new URL('../components/BotSuggestions.tsx', import.meta.url))
const BOT_PAGE = fileURLToPath(new URL('../components/settings/BotPage.tsx', import.meta.url))
const PANEL = fileURLToPath(new URL('../components/PluginPanel.tsx', import.meta.url))

const sidebarSrc = (): string => readFileSync(SIDEBAR, 'utf8')
const storeSrc = (): string => readFileSync(STORE, 'utf8')

/** Il blocco <nav> della barra: le voci fisse e, sotto, le chat che scorrono. */
function navBlock(): string {
  const src = sidebarSrc()
  const m = /<nav className="[^"]*">[\s\S]*?<\/nav>/.exec(src)
  if (!m) throw new Error('blocco <nav> non trovato in Sidebar.tsx')
  return m[0]!
}

const byId = (root: HtmlNode, id: string) => findAll(root, (n) => n.attrs['data-testid'] === id)
/** Il blocco di un componente della Sidebar (dalla `function Nome` alla successiva). */
function sidebarBlock(name: string): string {
  const src = sidebarSrc()
  const start = src.indexOf(`function ${name}(`)
  if (start < 0) throw new Error(`componente ${name} non trovato in Sidebar.tsx`)
  const next = src.indexOf('\nfunction ', start + 10)
  const nextExport = src.indexOf('\nexport function ', start + 10)
  const ends = [next, nextExport].filter((i) => i > 0)
  return src.slice(start, ends.length ? Math.min(...ends) : undefined)
}

describe('PL1: la voce «Plugin» nella barra', () => {
  it('sta tra «Da approvare» e «Attività» nella barra larga, con l\'icona della spina, e la apre', () => {
    const nav = navBlock()
    const approvals = nav.indexOf('<ApprovalsRow />')
    const plugin = nav.indexOf('<PluginRow />')
    const activity = nav.indexOf('<Trans>Attività</Trans>')
    expect(approvals).toBeGreaterThanOrEqual(0)
    expect(plugin).toBeGreaterThan(approvals)
    expect(activity).toBeGreaterThan(plugin)
    // la voce: testid per le sonde, l'icona del catalogo, apre con openPlugin
    const row = sidebarBlock('PluginRow')
    expect(row).toContain('data-testid="sidebar-plugin"')
    expect(row).toContain('icon={Plug}')
    expect(row).toMatch(/openPlugin\(\)/)
    expect(sidebarSrc()).toMatch(/import \{[^}]*\bPlug\b[^}]*\} from '\.\/ui\/glyphs'/)
  })

  it('niente vecchio bottone App né rail-plugin nella barra', () => {
    const src = sidebarSrc()
    expect(src).not.toContain('setAppsOpen(true)')
    expect(src).not.toContain('rail-plugin')
  })

  it('la voce apre la pagina e chiude le altre viste centrali (regola B1: un punto solo)', () => {
    const row = sidebarBlock('PluginRow')
    expect(row).toMatch(/openPlugin\(\)/)
    // lo stato attivo della voce segue pluginOpen
    expect(row).toContain('on={pluginOpen}')
  })
})

describe('PL1: in fondo alla barra le tre voci non ci sono', () => {
  it('«Collega app», «Skill» e «Server MCP» non ci sono più; resta Impostazioni e il tema si sceglie in Aspetto', () => {
    const menu = sidebarBlock('AccountRow')
    expect(menu).not.toContain('<Trans>Collega app</Trans>')
    expect(menu).not.toContain('<Trans>Skill</Trans>')
    expect(menu).not.toContain('<Trans>Server MCP</Trans>')
    expect(menu).not.toContain('setAppsOpen')
    expect(menu).not.toContain('setSkillsOpen')
    expect(menu).not.toContain('setMcpOpen')
    expect(menu).toContain('title={t`Impostazioni`}')
    expect(menu).not.toContain('<Trans>Tema</Trans>')
    const settings = readFileSync(new URL('../components/Settings.tsx', import.meta.url), 'utf8')
    expect(settings).toMatch(/<SettingsGroup label=\{<Trans>Aspetto<\/Trans>\}>\s*<SettingsRow\s+title=\{<Trans>Tema<\/Trans>\}/)
  })
})

describe('PL1: lo store — pluginOpen e la regola B1', () => {
  it('ha pluginOpen, openPlugin(at) e setPluginOpen', () => {
    const src = storeSrc()
    expect(src).toMatch(/pluginOpen: boolean/)
    expect(src).toMatch(/pluginOpen: false/)
    expect(src).toMatch(/openPlugin\(at\b/)
    expect(src).toMatch(/setPluginOpen\(v\)/)
  })

  it('openPlugin chiude Attività, Libreria e il centro; e le altre viste chiudono Plugin', async () => {
    const { useStore } = await import('../store')
    setStoreStateForRender(useStore, { activityOpen: true, openLibraryId: '', approvalsOpen: false })
    useStore.getState().openPlugin()
    const s = useStore.getState()
    expect(s.pluginOpen).toBe(true)
    expect(s.activityOpen).toBe(false)
    expect(s.openLibraryId).toBe(null)
    // il punto di arrivo si può chiedere (i rimandi)
    useStore.getState().openPlugin({ kind: 'mcp' })
    expect(useStore.getState().pluginAt).toEqual({ kind: 'mcp' })
    // le altre viste centrali chiudono la pagina Plugin
    useStore.getState().setActivityOpen(true)
    expect(useStore.getState().pluginOpen).toBe(false)
    useStore.getState().openPlugin()
    useStore.getState().openLibrary('')
    expect(useStore.getState().pluginOpen).toBe(false)
    useStore.getState().openPlugin()
    useStore.getState().setApprovalsOpen(true)
    expect(useStore.getState().pluginOpen).toBe(false)
    // chiuderla non tocca il punto (si consuma all'apertura)
    useStore.getState().openPlugin({ kind: 'mcp' })
    useStore.getState().setPluginOpen(false)
    expect(useStore.getState().pluginOpen).toBe(false)
    expect(useStore.getState().pluginAt).toEqual({ kind: 'mcp' })
  })

  it('scegliere un bot o aprire una squadra riporta alla chat: anche Plugin si chiude', async () => {
    const { useStore } = await import('../store')
    setStoreStateForRender(useStore, { pluginOpen: true })
    await useStore.getState().select('a-1')
    expect(useStore.getState().pluginOpen).toBe(false)
    setStoreStateForRender(useStore, { pluginOpen: true })
    useStore.getState().openGroup(3)
    expect(useStore.getState().pluginOpen).toBe(false)
  })
})

describe('PL1: App monta la pagina Plugin nell\'area centrale', () => {
  it('PluginPanel sta accanto a Libreria e Attività, quando pluginOpen', () => {
    const src = readFileSync(APP, 'utf8')
    expect(src).toMatch(/import \{ PluginPanel \} from '\.\/components\/PluginPanel'/)
    expect(src).toMatch(/\{pluginOpen && <PluginPanel \/>}/)
    // B1: il PUNTO che decide resta il render condizionale di App
    expect(src).toMatch(/\{approvalsOpen && <ApprovalsCenter \/>}/)
  })
})

describe('PL1: i rimandi di oggi portano alla pagina Plugin', () => {
  it('la card «Apri Server MCP» apre la pagina nel punto MCP (non la finestra)', () => {
    const src = readFileSync(CARDS, 'utf8')
    expect(src).not.toContain('setMcpOpen(true)')
    expect(src).toMatch(/openPlugin\(\{ kind: 'mcp' \}\)/)
  })

  it('il suggerimento «Collega <App>» del pannello apre la pagina su quell\'app', () => {
    const src = readFileSync(SUGGESTIONS, 'utf8')
    expect(src).not.toContain('openAppsOn(')
    expect(src).toMatch(/openPlugin\(\{ kind: 'app', appId: [^}]+ \}\)/)
  })

  it('la riga «Skill» della pagina del bot apre la pagina sul segmento Skill', () => {
    const src = readFileSync(BOT_PAGE, 'utf8')
    expect(src).not.toContain('setSkillsOpen(true)')
    expect(src).toMatch(/openPlugin\(\{ kind: 'segment', seg: 'skills'/)
  })
})

describe('PL3: la tabella «Collegati» (tavola 10)', () => {
  it('colonne, righe, permessi in breve, ultimo uso e «Da sistemare · N»', async () => {
    const { PluginPanel } = await import('../components/PluginPanel')
    const { useStore } = await import('../store')
    stubApiMethod('connectorsInstalled', () => ({ servers: [], plugins: [] }))
    stubApiMethod('skillsLibrary', () => ({ library: [], plugins: [] }))
    stubApiMethod('mcpList', () => [])
    setStoreStateForRender(useStore, {
      pluginOpen: true,
      connectors: [{
        id: 'notion', name: 'Notion', logo: 'notion.svg', mcpUrl: 'https://mcp.notion.com/mcp',
        clientRegistration: 'dynamic', docsUrl: '', notes: '',
        state: { status: 'connected', disabledTools: [], instructions: '' }, tools: []
      }],
      composio: null,
      composioGateway: { active: true, connected: [{ slug: 'trello', name: 'Trello', status: 'ACTIVE', accountId: 'x', accounts: [{ accountId: 'a1', alias: 'fabio', email: 'fabio@studio.example', status: 'ACTIVE' }] }], pending: null },
      agents: [{ id: 'a-1', name: 'Competitoor', description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1 }]
    })
    const out = renderHtml(createElement(PluginPanel, {
      initial: {
        installed: { servers: [{ id: 'srv-mm', name: 'Mattermost', transport: 'stdio', command: 'npx', args: ['@donach/mattermost-mcp'], enabled: true, enabledFor: ['*'], stateStatus: 'error', serverSlug: 'mattermost' }], plugins: [] },
        usage: [
          { tool: 'mcp__mattermost__post_message', last: Date.now() - 3 * 24 * 3600 * 1000, week: 4 },
          { tool: 'composio__trello__TRELLO_CREATE_CARD', last: Date.now() - 26 * 3600 * 1000, week: 31 }
        ],
        perms: { default: 'needs_approval', rules: [
          { tool: 'mcp__mattermost__post_message', pattern: '*', mode: 'blocked' },
          { tool: 'mcp__mattermost__read_channel', pattern: '*', mode: 'always_allow' }
        ] },
        skills: [],
        seg: 'connected'
      }
    } as never))
    const root = parseHtml(out)
    const texts = findAll(root, () => true).map((n) => textOf(n)).join('\n')
    // le righe della tabella: Notion (diretto del catalogo), Trello
    // (Composio del gateway) e Mattermost (server MCP manuale rotto)
    expect(texts).toContain('Collegati, 3')
    expect(texts).toContain('Da sistemare · 1')
    expect(texts).toContain('Mattermost')
    expect(texts).toContain('questa settimana')
    expect(texts).toContain('fabio')
    // lo store del file è condiviso: si ripulisce per i test dopo
    setStoreStateForRender(useStore, { connectors: [], composio: null, composioGateway: null })
    stubApiMethod('connectorsInstalled', () => ({ servers: [], plugins: [] }))
    stubApiMethod('skillsLibrary', () => ({ library: [], plugins: [] }))
  }, 20_000) // render pesante: sul runner macOS di CI ha superato i 5 s di default (build beta.18)
})

describe('PL5: le skill in pagina come le altre (libreria, plugin, catalogo)', () => {
  it('il segmento Skill mostra la skill della libreria e quella del plugin con la riga grigia, e il catalogo con le sue categorie', async () => {
    const { PluginPanel } = await import('../components/PluginPanel')
    const { useStore } = await import('../store')
    stubApiMethod('connectorsInstalled', () => ({ servers: [], plugins: [] }))
    stubApiMethod('skillsCatalog', () => [
      { id: 'descrizioni-di-job', source: { repo: 'anthropics/skills', commit: 'a'.repeat(40), path: '' }, license: 'MIT', category: 'writing', description: { it: 'Descrizioni di job', en: 'Job descriptions' }, files: { exclude: [] }, reviewed: true }
    ])
    setStoreStateForRender(useStore, {
      pluginOpen: true, connectors: [], composio: null, composioGateway: null,
      agents: [{ id: 'a-1', name: 'Competitoor', description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1 }]
    })
    const out = renderHtml(createElement(PluginPanel, {
      initial: {
        seg: 'skills',
        skills: [{ name: 'fatture', folder: 'fatture', description: 'Legge le fatture', enabledFor: ['*'], source: 'user', createdAt: 1, updatedAt: 1, files: ['esempio.xml'], valid: true, issues: [] }],
        pluginSkills: [{ plugin: 'rag-docs', skills: [{ name: 'rag', description: 'Ricerca nei documenti' }] }],
        skillCatalog: [
          { id: 'descrizioni-di-job', source: { repo: 'anthropics/skills', commit: 'a'.repeat(40), path: '' }, license: 'MIT', category: 'writing', description: { it: 'Descrizioni di job', en: 'Job descriptions' }, files: { exclude: [] }, reviewed: true }
        ]
      }
    } as never))
    const root = parseHtml(out)
    const texts = findAll(root, () => true).map((n) => textOf(n)).join('\n')
    // le skill della libreria (il nome si umanizza) e quelle dei plugin sono righe di «I tuoi» (il nome della libreria si umanizza)
    expect(texts).toContain('Fatture')
    expect(byId(root, 'plugin-row-skill:fatture')).toHaveLength(1)
    expect(byId(root, 'plugin-row-pluginskill:rag-docs/rag')).toHaveLength(1)
    expect(texts).toContain('I tuoi')
    // il catalogo con le sue categorie come segmenti (la ricerca in alto vale anche per le skill)
    expect(texts).toContain('Scrittura')
    expect(texts).toContain('Descrizioni di job')
    expect(findAll(root, (n) => n.attrs.role === 'radiogroup' && n.attrs['aria-label'] === 'Categorie').length).toBeGreaterThanOrEqual(1)
    setStoreStateForRender(useStore, { connectors: [], composio: null, composioGateway: null })
  })
})

describe('PL6: «Importa skill» da altre app', () => {
  it('NESSUNA lettura senza clic: la scansione parte solo dal menù «Importa skill»', async () => {
    const { PluginPanel } = await import('../components/PluginPanel')
    const { useStore } = await import('../store')
    stubApiMethod('connectorsInstalled', () => ({ servers: [], plugins: [] }))
    stubApiMethod('skillsLibrary', () => ({ library: [], plugins: [] }))
    stubApiMethod('skillsImportScan', () => ({ rows: [] }))
    setStoreStateForRender(useStore, {
      pluginOpen: true, connectors: [], composio: null, composioGateway: null,
      agents: [{ id: 'a-1', name: 'Competitoor', description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1 }]
    })
    const before = callsOf('skillsImportScan').length
    renderHtml(createElement(PluginPanel, {}))
    // il render da solo NON legge i file delle altre app
    expect(callsOf('skillsImportScan').length).toBe(before)
  })

  it('il foglio: righe con le fonti, «già presente» spento, la scelta copia/usa l\'originale, il bottone Importa', async () => {
    const { PluginPanel } = await import('../components/PluginPanel')
    const { useStore } = await import('../store')
    stubApiMethod('connectorsInstalled', () => ({ servers: [], plugins: [] }))
    stubApiMethod('skillsLibrary', () => ({ library: [], plugins: [] }))
    stubApiMethod('skillsImportApply', () => [])
    setStoreStateForRender(useStore, {
      pluginOpen: true, connectors: [], composio: null, composioGateway: null,
      agents: [{ id: 'a-1', name: 'Competitoor', description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1 }]
    })
    const out = renderHtml(createElement(PluginPanel, {
      initial: {
        view: 'skill-import',
        importRows: [
          { name: 'lavoro', description: 'Riassume le email', sources: ['claude', 'zcode'], valid: true, existing: false, files: ['a.txt'] },
          { name: 'prezzi', description: 'Confronta i prezzi', sources: ['cursor'], valid: true, existing: true, files: [] }
        ]
      }
    } as never))
    const root = parseHtml(out)
    const texts = findAll(root, () => true).map((n) => textOf(n)).join('\n')
    expect(texts).toContain('Importa skill')
    expect(texts).toMatch(/nessuno script viene eseguito/)
    expect(texts).toContain('lavoro')
    expect(texts).toContain('claude, zcode')
    expect(texts).toContain('già presente')
    expect(texts).toContain('Copia nella libreria di Homun')
    expect(texts).toContain('Usa la cartella originale')
    expect(texts).toContain('Scegli una cartella')
    expect(callsOf('skillsImportApply').length).toBe(0)
    setStoreStateForRender(useStore, { connectors: [], composio: null, composioGateway: null })
  })
})

describe('PL1: la pagina Plugin (render vero, api finta)', () => {
  it('titolo, ricerca, le quattro schede e il bottone Aggiungi col menu del mockup (più la voce discreta delle API di lettura)', async () => {
    const { PluginPanel } = await import('../components/PluginPanel')
    const { useStore } = await import('../store')
    stubApiMethod('connectorsInstalled', () => ({ servers: [], plugins: [] }))
    stubApiMethod('skillsLibrary', () => ({ library: [], plugins: [] }))
    stubApiMethod('mcpList', () => [])
    setStoreStateForRender(useStore, {
      pluginOpen: true,
      connectors: [], composio: null, composioGateway: null,
      agents: [{ id: 'a-1', name: 'Competitoor', description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1 }]
    })
    const out = renderHtml(createElement(PluginPanel, {}))
    const root = parseHtml(out)
    const texts = findAll(root, () => true).map((n) => textOf(n)).join('\n')
    expect(texts).toContain('Plugin')
    // C2/C3: la descrizione sotto il titolo NON c'è più (ListPage: la frase va nello stato vuoto)
    expect(texts).not.toMatch(/Connettori, server MCP e skill/)
    expect(texts).toContain('Tutto')
    expect(texts).toContain('Connettori')
    expect(texts).toContain('Skill')
    expect(texts).toContain('Collegati, 0')
    expect(texts).toContain('Aggiungi')
    // il menu Aggiungi nell'ordine del mockup (reso passante: le voci si leggono senza clic)
    const menu = findAll(root, (n) => n.attrs['data-testid'] === 'plugin-add-menu')[0]
    expect(menu).toBeTruthy()
    const voci = findAll(menu!, (n) => (n.attrs['data-mock'] ?? '') === 'dropdown-menu-item').map((n) => textOf(n))
    expect(voci).toEqual(['Crea con il bot', 'Crea una skill', 'Importa da altre app', 'Server personalizzato', 'Per sviluppatori', 'API di lettura'])
    expect(textOf(menu!)).not.toContain('Server MCP personalizzato')
  })

  it('«I tuoi»: la riga di un connettore collegato dice «Attivo, tutti i bot»; la riga grigia «tipo · strada» sta nella colonna che si apre (i dati api arrivano con la sonda sul DOM vero)', async () => {
    const { PluginPanel } = await import('../components/PluginPanel')
    const { useStore } = await import('../store')
    stubApiMethod('connectorsInstalled', () => ({ servers: [], plugins: [] }))
    stubApiMethod('skillsLibrary', () => ({ library: [], plugins: [] }))
    stubApiMethod('mcpList', () => [])
    // il connettore DIRETTO collegato si vede dallo STORE (i server e le
    // skill arrivano dall'api con l'effect: quelli li verifica la sonda)
    setStoreStateForRender(useStore, {
      pluginOpen: true,
      connectors: [{
        id: 'notion', name: 'Notion', logo: 'notion.svg', mcpUrl: 'https://mcp.notion.com/mcp',
        clientRegistration: 'dynamic', docsUrl: '', notes: '',
        state: { status: 'connected', disabledTools: [], instructions: '' }, tools: []
      }],
      composio: null,
      composioGateway: null,
      agents: [{ id: 'a-1', name: 'Competitoor', description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1 }]
    })
    const out = renderHtml(createElement(PluginPanel, { initial: { card: { appId: 'notion' } } } as never))
    const root = parseHtml(out)
    const texts = findAll(root, () => true).map((n) => textOf(n)).join('\n')
    expect(texts).toContain('I tuoi')
    expect(texts).toContain('Notion')
    // la riga come nel mockup: lo stato e i bot (il connettore verificato lo dice)
    expect(textOf(byId(root, 'plugin-row-app:notion')[0]!)).toContain('Attivo, tutti i bot')
    expect(texts).toContain('verificato')
    expect(texts).toContain('Collegati, 1')
    // la riga grigia e l'interruttore Acceso stanno nella colonna a destra
    expect(textOf(byId(root, 'plugin-card-gray')[0]!)).toBe('Connettore · MCP diretto di Notion')
    expect(byId(root, 'plugin-card-active')).toHaveLength(1)
    // l'interruttore non è più nella riga: dalla lista spegnere passa dalla colonna
    expect(byId(root, 'plugin-active-app:notion')).toHaveLength(0)
    expect(callsOf('connectorsInstalled').length).toBeGreaterThanOrEqual(0)
  })
})

// ---- «Collegati» (approved mockups of 27 December 2026): the table with the mockup's columns ----
// «Collegamento · Dove gira · Account · Bot · Ultimo uso · Stato». The rules written for a plugin are read in its column. No wrapping: every cell truncates and the whole value sits in the tip. The road filters stay in the bar (the mockup does not show them): one menu and «Da sistemare».
describe('«Collegati»: la tabella del mockup, con «Dove gira» al posto della pillola della strada', () => {
  const has = (node: HtmlNode, cls: string): boolean => (node.attrs.class ?? '').split(/\s+/).includes(cls)
  // un render solo per tutti i test del gruppo: è pesante (carica il catalogo delle app)
  let rendered: Promise<HtmlNode> | null = null
  const renderConnected = (): Promise<HtmlNode> => {
    rendered ??= (async (): Promise<HtmlNode> => {
      const { PluginPanel } = await import('../components/PluginPanel')
      const { useStore } = await import('../store')
      stubApiMethod('connectorsInstalled', () => ({ servers: [], plugins: [] }))
      stubApiMethod('skillsLibrary', () => ({ library: [], plugins: [] }))
      stubApiMethod('mcpList', () => [])
      setStoreStateForRender(useStore, {
        pluginOpen: true,
        connectors: [{
          id: 'notion', name: 'Notion', logo: 'notion.svg', mcpUrl: 'https://mcp.notion.com/mcp',
          clientRegistration: 'dynamic', docsUrl: '', notes: '',
          state: { status: 'connected', disabledTools: [], instructions: '' }, tools: []
        }],
        composio: null,
        composioGateway: { active: true, connected: [{ slug: 'trello', name: 'Trello', status: 'ACTIVE', accountId: 'x', accounts: [{ accountId: 'a1', alias: 'fabio', email: 'fabio@studio.example', status: 'ACTIVE' }] }], pending: null },
        agents: [{ id: 'a-1', name: 'Competitoor', description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1 }]
      })
      const out = renderHtml(createElement(PluginPanel, {
        initial: {
          installed: { servers: [
            { id: 'srv-mm', name: 'Mattermost', transport: 'stdio', command: 'npx', args: ['@donach/mattermost-mcp'], enabled: true, enabledFor: ['*'], stateStatus: 'error', serverSlug: 'mattermost' },
            // R4 (b20-ritocchi): the command of a server can come as an ABSOLUTE PATH (fnm's node, a local script): the row shows the NAME, the whole path stays in the tip
            { id: 'srv-fake', name: 'Plugin Pulita', transport: 'stdio', command: '/Users/test/.local/share/fnm/node-versions/v24.22.1/installation/bin/node', args: ['/Users/test/Projects/Bot/sandbot/scripts/fake-plugin-pulita-mcp.mjs'], enabled: true, enabledFor: ['*'], stateStatus: 'ok' }
          ], plugins: [] },
          usage: [
            { tool: 'mcp__mattermost__post_message', last: Date.now() - 3 * 24 * 3600 * 1000, week: 4 },
            { tool: 'composio__trello__TRELLO_CREATE_CARD', last: Date.now() - 26 * 3600 * 1000, week: 31 }
          ],
          perms: { default: 'needs_approval', rules: [
            { tool: 'mcp__mattermost__post_message', pattern: '*', mode: 'blocked' },
            { tool: 'mcp__mattermost__read_channel', pattern: '*', mode: 'always_allow' }
          ] },
          skills: [],
          seg: 'connected'
        }
      } as never))
      // lo store del file è condiviso: si ripulisce per i test dopo
      setStoreStateForRender(useStore, { connectors: [], composio: null, composioGateway: null })
      return parseHtml(out)
    })()
    return rendered
  }

  it('le intestazioni del mockup in tono normale (text-body grigie: niente maiuscoletto); le righe si aprono (tasto e clic) col loro testid; nella prima cella il nome', async () => {
    const root = await renderConnected()
    const table = findAll(root, (n) => n.attrs['data-testid'] === 'plugin-connected-table')[0]!
    const th = findAll(table, (n) => n.tag === 'th')
    expect(th.map((x) => textOf(x))).toEqual(['Collegamento', 'Dove gira', 'Account', 'Bot', 'Ultimo uso', 'Stato'])
    for (const x of th) {
      expect(has(x, 'text-body')).toBe(true)
      expect(has(x, 'text-muted-foreground')).toBe(true)
      expect(has(x, 'whitespace-nowrap')).toBe(true)
      expect(x.attrs.class ?? '').not.toContain('uppercase')
    }
    const rows = findAll(table, (n) => (n.attrs['data-testid'] ?? '').startsWith('plugin-connected-row-'))
    expect(rows.map((r) => r.attrs['data-testid']).sort()).toEqual(['plugin-connected-row-app:notion', 'plugin-connected-row-app:trello', 'plugin-connected-row-server:srv-fake', 'plugin-connected-row-server:srv-mm'])
    for (const r of rows) {
      expect(r.tag).toBe('tr')
      expect(has(r, 'border-b')).toBe(true)
      // apribile da tastiera: il tasto c'è solo alle righe che si aprono
      expect(r.attrs.tabindex).toBe('0')
    }
    expect(rows.map((r) => textOf(r.children[0]!)).sort()).toEqual(['Mattermost', 'Notion', 'Plugin Pulita', 'Trello'])
    // ultimo uso in breve, l'account onesto
    const texts = findAll(table, () => true).map((n) => textOf(n)).join('\n')
    for (const valore of ['questa settimana', 'fabio', 'Tutti i bot', 'mai', 'Non parte']) expect(texts).toContain(valore)
    // il PERCORSO ASSOLUTO non si vede: nella riga c'è il nome del comando
    expect(texts).not.toContain('/Users/test')
  }, 20_000)

  it('«Dove gira» in parole dalla strada («Server del fornitore», «Composio», «Sul tuo Mac»), mai il nome che il dato non porta; ogni cella tronca e il valore intero sta nel suggerimento; chi non va è rosso', async () => {
    const root = await renderConnected()
    const table = findAll(root, (n) => n.attrs['data-testid'] === 'plugin-connected-table')[0]!
    const celle = findAll(table, (n) => n.tag === 'td')
    const dove = celle.filter((_, i) => i % 6 === 1).map((c) => textOf(c))
    expect(dove.sort()).toEqual(['Composio', 'Server del fornitore', 'Sul tuo Mac', 'Sul tuo Mac'])
    for (const c of celle) expect(findAll(c, (x) => has(x, 'truncate')).length).toBeGreaterThanOrEqual(1)
    // il valore intero al passaggio: le celle di testo lo portano nel title quando è una stringa
    const tip = (name: string): string | undefined => findAll(table, (n) => textOf(n) === name && !!n.attrs.title)[0]?.attrs.title
    expect(tip('Mattermost')).toBe('npx @donach/mattermost-mcp')
    // R4: il PERCORSO INTERO sta solo nel suggerimento
    expect(tip('Plugin Pulita')).toBe('/Users/test/.local/share/fnm/node-versions/v24.22.1/installation/bin/node /Users/test/Projects/Bot/sandbot/scripts/fake-plugin-pulita-mcp.mjs')
    expect(findAll(table, (n) => textOf(n) === 'questa settimana' && !!n.attrs.title).some((n) => n.attrs.title!.includes('31 questa settimana'))).toBe(true)
    // chi non va è rosso, chi va bene sta nel colore del testo (il mockup scrive «Attivo» per i collegamenti che funzionano)
    const stato = findAll(table, (n) => textOf(n) === 'Non parte' && has(n, 'text-destructive'))
    expect(stato).toHaveLength(1)
    const attivo = findAll(table, (n) => textOf(n) === 'Attivo' && has(n, 'text-destructive'))
    expect(attivo).toHaveLength(0)
    expect(celle.filter((_, i) => i % 6 === 5).map((c) => textOf(c)).sort()).toEqual(['Attivo', 'Attivo', 'Attivo', 'Non parte'])
  }, 20_000)

  it('la tabella al minimo: il nome cresce (almeno 160) e le altre sono fisse, la «Dove gira» larga quanto la parola più lunga — sta nella colonna della pagina senza scorrere, sotto scorre DENTRO la tabella', async () => {
    const root = await renderConnected()
    const table = findAll(root, (n) => n.attrs['data-testid'] === 'plugin-connected-table')[0]!
    expect(table.attrs.class ?? '').toContain('overflow-x-auto')
    expect(table.children[0]!.tag).toBe('table')
    // fisse: Account 88 + Bot 104 + Ultimo uso 144 + Stato 128; la «Dove gira» la decide la parola più lunga presente («Server del fornitore»)
    const fisse = 88 + 104 + 144 + 128
    const dove = Math.ceil('Server del fornitore'.length * 7.2) + 28
    const min = fisse + 160 + dove
    expect(table.children[0]!.attrs.style).toBe(`min-width:${min}px`)
    expect(min).toBeLessThanOrEqual(804)
  }, 20_000)

  it('la larghezza è UNA (page) su «Collegati» come sulle altre schede — e i filtri per strada stanno nella BARRA, la tabella da sola nel corpo', async () => {
    const root = await renderConnected()
    const page = findAll(root, (n) => n.attrs['data-testid'] === 'plugin-page')[0]!
    const columns = findAll(page, (n) => 'data-page-content' in n.attrs)
    expect(columns.length).toBeGreaterThanOrEqual(2)
    for (const c of columns) expect(c.attrs.style).toBe('max-width:var(--w-page)')
    // i filtri per strada stanno nella BARRA (fuori dal segmento), la tabella da sola nel corpo
    const segment = findAll(root, (n) => n.attrs['data-testid'] === 'plugin-connected')[0]!
    expect(findAll(segment, (n) => n.attrs['data-testid'] === 'plugin-connected-filters')).toHaveLength(0)
    expect(findAll(root, (n) => n.attrs['data-testid'] === 'plugin-connected-filters')).toHaveLength(1)
    expect(findAll(findAll(root, (n) => n.attrs['data-page-shell'] === 'toolbar')[0]!, (n) => n.attrs['data-testid'] === 'plugin-connected-filters')).toHaveLength(1)
    expect(findAll(segment, (n) => n.attrs['data-testid'] === 'plugin-connected-table')).toHaveLength(1)
    // il clic su una riga apre la colonna a destra, non una pagina sopra
    const page_ = readFileSync(PANEL, 'utf8')
    expect(page_).toMatch(/panel=\{\(cardApp \?\? cardServer\) && card \? \(/)
    expect(page_).not.toMatch(/<DetailPage\b/)
    // ogni plugin ha la SUA colonna: una chiave a metà o una rimozione da confermare non passano al successivo
    expect(page_).toMatch(/<PluginCard\s+key=\{card\.serverId \?\? `app:\$\{card\.appId\}`\}/)
  }, 20_000)
})
