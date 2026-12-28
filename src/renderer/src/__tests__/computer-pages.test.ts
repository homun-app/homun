// The computer of a bot in the right column: files, commands, the row that prepares it, and no dead class
// in the files of the column. The column itself is in bot-column.test.ts.
import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderHtml, setStoreStateForRender, parseHtml, findAll, textOf, dialogPassThroughMock, type HtmlNode } from './render-helper'
import { compileRenderer, deadClasses } from './tailwind-compile'
import { SRC, isClassList, stringsOf } from './design-scan'

vi.mock('../components/ui/dialog', () => dialogPassThroughMock())
// il grafo del pannello porta il Computer (novnc/xterm toccano document
// all'import): File e Attività del computer si rendono da soli, qui sotto
vi.mock('../components/ComputerPanel', () => ({ ComputerPanel: () => null }))

const { ComputerPrepRow } = await import('../components/ComputerPrepRow')
const { ComputerActivity } = await import('../components/ComputerActivity')
const { ComputerFiles, ComputerFileRow } = await import('../components/ComputerFiles')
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

describe('the pages of the computer of a bot', () => {
  it('L3: le righe dei comandi hanno hover rientrato di 8 px', () => {
    const activitySrc = readFileSync(join(SRC, 'components/ComputerActivity.tsx'), 'utf8')
    expect(activitySrc).toContain('<FlatList bleed>')
    expect(activitySrc).toMatch(/<FlatRow\s+testId="activity-row"\s+inset/)
  })

  it('File mostra icona, nome e dimensione con il rientro e il raggio delle righe di elenco', () => {
    const row = render(createElement(ComputerFileRow, {
      entry: { name: 'prezzi.csv', kind: 'file', mtime: 1, size: 4096 }, selected: true, onClick: () => undefined
    })).children[0]!
    expect(row.attrs.role).toBe('button')
    for (const token of ['rounded-field', 'py-item-pad', 'px-3', 'hover:bg-accent', 'bg-muted']) expect(has(row, token)).toBe(true)
    expect(textOf(row)).toBe('prezzi.csv4 KB')
    expect(first(row, (n) => n.tag === 'svg').attrs.class).toContain('lucide-file-text')
    expect(first(row, (n) => Boolean(n.attrs.title)).attrs.title).toBe(new Date(1).toLocaleString('it'))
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

describe('DS4 · le classi dei file del pannello, nel CSS vero compilato da Tailwind', () => {
  // i file con dell'interfaccia (screen-thumb.ts, bot-suggestions.ts e ipc-error.ts sono logica pura)
  const FILES = [
    'components/RightPanel.tsx', 'components/BotColumn.tsx', 'components/BotSuggestions.tsx', 'components/TeamColumn.tsx', 'components/ui/side-panel.tsx', 'components/MemoryPanel.tsx', 'components/ComputerPanel.tsx', 'components/ComputerActivity.tsx',
    'components/ComputerFiles.tsx', 'components/ComputerTerminal.tsx', 'components/ComputerPrepRow.tsx', 'components/ScreenThumb.tsx',
    'components/BotScreen.tsx', 'components/PipView.tsx', 'components/ui/screen.tsx',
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
