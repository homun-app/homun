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
/** Un margine esterno (m-…): le sezioni e i pezzi del pannello non ne hanno, le distanze le decide chi li elenca. */
const outerMargin = (node: HtmlNode): boolean => classes(node).some((c) => /^m[trblxy]?-/.test(c))

describe('the pages of the computer of a bot', () => {
  it('a file is one line: icon, name, size and when; a hidden one is lighter', () => {
    const show = (name: string): HtmlNode => render(createElement(ComputerFileRow, { entry: { name, kind: 'file', mtime: 1, size: 4096 }, onClick: () => undefined }))
    const row = byTestid(show('prezzi.csv'), 'computer-file')[0]!
    expect(textOf(row)).toMatch(/^prezzi\.csv4 KB.+/)
    expect(first(row, (n) => n.tag === 'svg').attrs.class).toContain('lucide-file')
    expect(findAll(show('prezzi.csv'), (n) => has(n, 'opacity-60'))).toHaveLength(0)
    expect(findAll(show('.bashrc'), (n) => has(n, 'opacity-60'))).toHaveLength(1)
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

  it('la preparazione è una riga sola, senza margine suo, mentre va, quando aspetta e quando fallisce', () => {
    const say = (state: unknown): string => {
      const rows = byTestid(prep(state), 'bot-prep-row')
      expect(rows).toHaveLength(1)
      expect(outerMargin(rows[0]!)).toBe(false)
      return textOf(rows[0]!)
    }
    expect(say(setup({ phase: 'downloading', bytes: 250, total: 1000 }))).toBe('Preparo il computer 25%')
    expect(say(setup({ phase: 'awaiting-installer' }))).toBe('Serve la tua password per finireContinua')
    expect(say(setup({ phase: 'error', error: { phase: 'downloading', code: 'net', message: 'Rete assente' } }))).toBe('Rete assenteRiprova')
  })

  it('A3.6: da PRONTA la riga non c\'è più (niente doppio «In attesa» / «Pronto»); se il computer non è in uso nemmeno l\'errore si dice', () => {
    for (const boxInUse of [null, true, false]) {
      expect(byTestid(prep(setup({ phase: 'ready' }), boxInUse), 'bot-prep-row'), `boxInUse ${String(boxInUse)}`).toHaveLength(0)
    }
    // MB4 vale anche per l'errore: computer del bot non in uso → niente riga
    expect(byTestid(prep(setup({ phase: 'error', error: { phase: 'downloading', code: 'net', message: 'Rete assente' } }), false), 'bot-prep-row')).toHaveLength(0)
  })

  it('while they are being read, files and commands never say there is nothing', () => {
    setStoreStateForRender(useStore, { agents: [{ id: 'bot-1', name: 'Alex' }] })
    for (const page of [createElement(ComputerFiles, { agentId: 'bot-1', active: true }), createElement(ComputerActivity, { agentId: 'bot-1', active: true, filter: 'all', onFilter: () => undefined })]) {
      expect(textOf(render(page))).not.toMatch(/vuota|non ha ancora/)
    }
  })
})

describe('DS4 · le classi dei file del pannello, nel CSS vero compilato da Tailwind', () => {
  // i file con dell'interfaccia (screen-thumb.ts, bot-suggestions.ts e ipc-error.ts sono logica pura)
  const FILES = [
    'components/RightPanel.tsx', 'components/BotColumn.tsx', 'components/BotSuggestions.tsx', 'components/BotRoutines.tsx', 'components/PanelArtifacts.tsx', 'components/BoxNetworkNotice.tsx', 'components/AgentSteps.tsx', 'components/ui/job-sign.tsx', 'components/ui/panel-tabs.tsx', 'components/TeamColumn.tsx', 'components/ui/side-panel.tsx', 'components/MemoryPanel.tsx', 'components/ComputerPanel.tsx', 'components/ComputerActivity.tsx',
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
