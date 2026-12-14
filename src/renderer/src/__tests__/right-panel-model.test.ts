// RV4 (fase beta.2), punto 1: il modello del bot sta nel pannello destro —
// è il PROFILO del bot e il modello è una sua proprietà. Sotto il nome e
// SOPRA le schede Attività · Libreria, una riga compatta col modello RISOLTO
// (resolveAgentModel): il suo, «Come gli altri · <principale>», o «Nessun
// modello» in colore d'avviso. Al clic apre lo STESSO selettore del catalogo
// (components/ui/ModelSelect: ricerca, gruppi, «Collega») come popover
// ancorato alla pillola (G7.1) — nessun secondo selettore, nessun dialogo.
// Render vero del pannello: dati nello store, clic sull'handler catturato.
import './render-helper-install'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, parseHtml, findAll, textOf, dialogPassThroughMock } from './render-helper'

vi.mock('../components/ui/dialog', () => dialogPassThroughMock())
// il grafo del pannello porta il Computer (novnc/xterm toccano document
// all'import): quella scheda non c'entra con la riga del modello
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
const { ModelSelect } = await import('../components/ui/ModelSelect')
const { useStore } = await import('../store')

const LAYOUT = { sidebar: 'full', sidebarWidth: 264, panel: 'docked', panelWidth: 340 } as const

const agent = (over: Partial<ConstructorParameters<typeof Object>[0]> = {}) => ({
  id: 'bot-1',
  name: 'Trello',
  description: '',
  providerId: null,
  model: null,
  status: 'offline',
  unread: 0,
  createdAt: 1,
  ...over
})

/** Il pannello destro col bot attivo e i provider/main dati dal caso. */
function renderPanel(over: Record<string, unknown>) {
  capture.els.length = 0
  setStoreStateForRender(useStore, {
    rightPanel: true,
    openGroupId: null,
    activeId: 'bot-1',
    agents: [agent()],
    providers: [{ id: 'p1', name: 'Anthropic', kind: 'anthropic', enabled: true }],
    mainModel: null,
    entries: [],
    ...over
  })
  const html = renderHtml(createElement(RightPanel, { layout: LAYOUT }))
  return { html, tree: parseHtml(html) }
}

const modelPillOf = (tree: ReturnType<typeof parseHtml>) =>
  findAll(tree, (n) => n.attrs['data-testid'] === 'bot-model-pill')[0] ?? null

describe('RV4/CD1: la pillola del modello sulla testata del pannello destro del bot', () => {
  it('modello PROPRIO (provider attivo): nome corto nella pillola, provider · modello nel title', () => {
    const { tree } = renderPanel({
      agents: [agent({ providerId: 'p1', model: 'anthropic/claude-4-5:cloud' })]
    })
    const pill = modelPillOf(tree)
    expect(pill, 'la pillola del modello dev’esserci').toBeTruthy()
    expect(textOf(pill!)).toContain('claude-4-5')
    expect(textOf(pill!)).not.toContain('Anthropic')
    expect(textOf(pill!)).not.toContain(':cloud')
    expect(pill!.attrs.title).toContain('Anthropic · anthropic/claude-4-5:cloud')
  })

  it('modello seguito («Come gli altri»): mostra il nome corto nella pillola e «Come gli altri» nel title', () => {
    const { tree } = renderPanel({
      agents: [agent()],
      mainModel: { providerId: 'p1', model: 'main-model-1' }
    })
    const pill = modelPillOf(tree)!
    expect(textOf(pill)).toContain('main-model-1')
    expect(textOf(pill)).not.toContain('Come gli altri')
    expect(pill.attrs.title).toContain('Come gli altri · main-model-1')
  })

  it('NESSUN modello: «Nessun modello» in colore d’avviso', () => {
    const { tree } = renderPanel({ agents: [agent()], mainModel: null })
    const pill = modelPillOf(tree)!
    expect(textOf(pill)).toContain('Nessun modello')
    expect((pill.attrs['class'] ?? '') + (pill.children[0]?.attrs['class'] ?? '')).toContain('text-waiting')
  })

  it('sta nella testata dopo la mascotte e prima delle schede Riepilogo · Computer · Libreria — e il NOME del bot non è più in testata (fase aspetto A3.1)', () => {
    const { html } = renderPanel({ agents: [agent()] })
    const atMascot = html.indexOf('bot-settings-trigger')
    const atName = html.indexOf('>Trello<')
    const atPill = html.indexOf('bot-model-pill')
    const atTabs = html.indexOf('role="tablist"')
    expect(atMascot).toBeGreaterThanOrEqual(0)
    // il nome resta solo come nome accessibile del pannello
    expect(html).not.toContain('>Trello<')
    expect(html).toContain('aria-label="Trello"')
    expect(atPill).toBeGreaterThan(atMascot)
    expect(atTabs).toBeGreaterThan(atPill)
  })

  it('G7.1: la pillola è il trigger dello STESSO ModelSelect (aria «Modello del bot»); il suo clic e «Cambia modello» dal menu ⋯ aprono lo stesso popover (stato botModelOpen nello store, pannello acceso)', () => {
    renderPanel({ agents: [agent()] })
    const pill = capture.els.find((e) => (e.props as { 'data-testid'?: string })['data-testid'] === 'bot-model-pill')
    expect(pill).toBeTruthy()
    expect(useStore.getState().botModelOpen).toBe(false)
    // UN solo ModelSelect in tutto il pannello: quello del catalogo, col nome accessibile «Modello del bot» e un trigger esterno
    const selects = capture.els.filter((e) => e.type === ModelSelect)
    expect(selects).toHaveLength(1)
    expect((selects[0]!.props as { 'aria-label'?: string })['aria-label']).toBe('Modello del bot')
    expect(typeof (selects[0]!.props as { trigger?: unknown }).trigger).toBe('function')
    // il clic sulla pillola chiede l'apertura allo store (lo stesso stato che apre «Cambia modello»)
    ;(pill!.props.onClick as () => void)()
    expect(useStore.getState().botModelOpen).toBe(true)
    expect(useStore.getState().rightPanel).toBe(true)
    useStore.setState({ botModelOpen: false })
    // il menu «⋯» è aperto in testata: la voce «Cambia modello» chiede il popover del modello…
    const item = capture.els.find((e) => (e.props as { 'data-testid'?: string })['data-testid'] === 'bot-panel-change-model')
    expect(item, 'la voce «Cambia modello» del menu ⋯').toBeTruthy()
    ;(item!.props.onSelect as () => void)()
    // …e quando il menu ⋯ si chiude il fuoco NON torna sul ⋯: si apre il popover del modello
    const altro = capture.els.find((e) => typeof e.props.onCloseAutoFocus === 'function' && e.props.align === 'end')
    expect(altro, 'il contenuto del menu ⋯').toBeTruthy()
    const ev = { preventDefault: vi.fn() }
    ;(altro!.props.onCloseAutoFocus as (x: typeof ev) => void)(ev)
    expect(ev.preventDefault).toHaveBeenCalled()
    const s = useStore.getState()
    expect(s.botModelOpen).toBe(true)
    expect(s.rightPanel).toBe(true)
  })

  it('G7.1: col menu aperto la pillola apre il popover di ModelSelect — ricerca (combobox «Cerca un modello o un provider»), UN elenco, ancorato alla pillola (left-0, 4 sotto), niente secondo elenco né dialogo', () => {
    renderPanel({ agents: [agent({ providerId: 'p1', model: 'claude-4-5' })] })
    // il clic del test precedente ha acceso lo stato VIVO; per il RENDER serve
    // anche nello stato iniziale (il server di React legge getInitialState)
    setStoreStateForRender(useStore, { botModelOpen: true, rightPanel: true })
    capture.els.length = 0
    const { html, tree } = (() => {
      const h = renderHtml(createElement(RightPanel, { layout: LAYOUT }))
      return { html: h, tree: parseHtml(h) }
    })()
    const select = capture.els.find((e) => e.type === ModelSelect)
    expect(select, 'il ModelSelect del catalogo dev’esserci nel pannello').toBeTruthy()
    expect((select!.props as { open?: boolean }).open).toBe(true)
    expect((select!.props as { 'aria-label'?: string })['aria-label']).toBe('Modello del bot')
    expect(capture.els.filter((e) => e.type === ModelSelect), 'UN solo ModelSelect').toHaveLength(1)
    // il popover è quello di ModelSelect: la ricerca in cima (combobox col segnaposto di oggi) e UN elenco
    const comboboxes = findAll(tree, (n) => n.attrs.role === 'combobox')
    expect(comboboxes).toHaveLength(1)
    expect(comboboxes[0]!.attrs.placeholder).toBe('Cerca un modello o un provider')
    expect(findAll(tree, (n) => n.attrs.role === 'listbox'), 'UN solo elenco di modelli').toHaveLength(1)
    expect(textOf(tree)).toContain('Collega')
    // niente l’elenco duplicato della tappa 1, niente foglio (dialogo) intorno
    expect(html).not.toContain('bot-model-menu')
    expect(html).not.toContain('bot-model-sheet')
    expect(html).not.toContain('role="dialog"')
    // la pillola dice di essere lei che apre l’elenco
    const pill = modelPillOf(tree)!
    expect(pill.attrs['aria-haspopup']).toBe('listbox')
    expect(pill.attrs['aria-expanded']).toBe('true')
    // ancorato alla pillola: il popover parte dal bordo sinistro della radice (left-0), 4 sotto (top-full + mt-1)
    const source = readFileSync(fileURLToPath(new URL('../components/ui/ModelSelect.tsx', import.meta.url)), 'utf8')
    expect(source).toContain("trigger ? 'top-full mt-1' : 'top-10'")
    expect(source).toContain('data-slot="model-select-popover"')
    expect(source).toMatch(/'no-drag absolute left-0 z-30/)
  })
})
