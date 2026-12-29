// La barra di sinistra com'è nei mockup approvati il 29 dicembre 2026, sul render VERO:
//   - la riga: alta 32, rientro 8, icona o ritratto da 18, nome, segno; fondo della barra per la
//     riga attiva e per il passaggio;
//   - niente tempo e niente numeri accanto ai nomi: la barra resta quieta con molti progetti;
//   - il «⋯» e la freccia dei membri compaiono al passaggio e da tastiera, senza spostare niente;
//   - i titoli di sezione sono righe grigie che chiudono e riaprono;
//   - in fondo il tuo nome e le Impostazioni;
//   - nessuna misura libera nel sorgente, e ogni classe scritta esiste nel CSS compilato.
import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { i18n } from '@lingui/core'
import { renderHtml, setStoreStateForRender, parseHtml, findAll, textOf, hasAncestor, dialogPassThroughMock, type HtmlNode } from './render-helper'
import { itCatalogEntries } from './po-helper'
import { compileRenderer, deadClasses } from './tailwind-compile'
import { stringsOf } from './design-scan'
import type { Agent, GroupInfo } from '../../../shared/types'

// il dialogo e il menu si rendono PASSANTI: così il trigger del menu account
// sta nell'HTML statico (col `<button>` che Radix crea al suo posto, porta le
// stesse classi del trigger), e il «⋯» di ogni riga si vede
vi.mock('../components/ui/dialog', () => dialogPassThroughMock())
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

// il localStorage finto: aperto e chiuso si salvano lì
const lsStore = new Map<string, string>()
;(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => lsStore.get(k) ?? null,
  setItem: (k: string, v: string) => { lsStore.set(k, v) },
  removeItem: (k: string) => { lsStore.delete(k) }
}

i18n.load('it', itCatalogEntries())
i18n.activate('it')

const { Sidebar } = await import('../components/Sidebar')
const { useStore } = await import('../store')

const SIDEBAR = fileURLToPath(new URL('../components/Sidebar.tsx', import.meta.url))
const SRC = readFileSync(SIDEBAR, 'utf8')
/** Le stringhe del sorgente, lette dall'AST: i commenti NON ci sono (come legge la guardia di DS6). */
const STRINGS = stringsOf(SRC)

const agent = (id: string, name: string, over: Partial<Agent> = {}): Agent => ({
  id, name, description: '', providerId: null, model: null, status: 'idle', unread: 0,
  createdAt: 1, createdBy: null, section: null, parentId: null, avatar: null, ...over
})
const group = (id: number, name: string, members: GroupInfo['members'], coordinatorId: string, lastMessageAt: number | null = null): GroupInfo => ({
  id, name, description: '', createdBy: 'u', coordinatorId, members, createdAt: 1, lastMessageAt, autonomy: 'box'
})

const layoutFull = { sidebar: 'full' as const, sidebarWidth: 264, panel: 'hidden' as const, panelWidth: 0 }
const layoutDrawer = { sidebar: 'drawer' as const, sidebarWidth: 0, panel: 'hidden' as const, panelWidth: 0 }

/** Una barra con ogni tipo di riga: due squadre, abbastanza bot da far comparire «Altri N», una sezione, un archiviato e un eliminato. */
function renderSidebar(layout: typeof layoutFull | typeof layoutDrawer, patch: Record<string, unknown> = {}): ReturnType<typeof parseHtml> {
  setStoreStateForRender(useStore, {
    onboarding: { needed: false, state: null, sequence: ['chat'], modelReady: false, guideOpen: false },
    agents: [
      agent('main', 'Bot'),
      agent('b1', 'Ricerche', { status: 'thinking' }),
      agent('b2', 'Competitoor', { status: 'paused-for-approval' }),
      agent('b3', 'Newsletter', { section: 'Editoria' }),
      agent('x1', 'Anna'), agent('x2', 'Bruno'), agent('x3', 'Carlo'),
      ...Array.from({ length: 8 }, (_, i) => agent(`f${i}`, `Extra ${i}`)),
      agent('a1', 'Vecchio Lavori', { archivedAt: 1_000 }),
      agent('d1', 'Andato', { deletedAt: 2_000 })
    ],
    groups: [
      group(1, 'Fatture marzo', [
        { agentId: 'main', name: 'Bot', coordinator: true },
        { agentId: 'b2', name: 'Competitoor', coordinator: false }
      ], 'main', Date.now() - 4 * 60_000),
      group(2, 'Gara Lecco', [
        { agentId: 'b1', name: 'Ricerche', coordinator: true },
        { agentId: 'x1', name: 'Anna', coordinator: false },
        { agentId: 'x2', name: 'Bruno', coordinator: false },
        { agentId: 'x3', name: 'Carlo', coordinator: false }
      ], 'b1', Date.now() - 100_000)
    ],
    mainAgentId: 'main', activeId: 'main', openGroupId: 2,
    previews: {}, turnEnds: {}, lastSendAt: {}, typingAgentId: null, lastDeltaAt: {}, nowTick: 0,
    approvalsAll: [], approvalsBotCount: {}, groupPendingCount: {},
    activityOpen: false, openLibraryId: null, approvalsOpen: false, pluginOpen: false,
    subagents: [], activity: {}, windowWidth: 1400, sidebarArchivedOpen: false, sidebarSearchOpen: false, removedUndo: null,
    ...patch
  })
  return parseHtml(renderHtml(createElement(Sidebar, { layout })))
}

/** Le classi di un nodo, come token. */
const cls = (n: HtmlNode): string[] => (n.attrs.class ?? '').split(/\s+/).filter(Boolean)
const has = (n: HtmlNode, c: string): boolean => cls(n).includes(c)
/** Il primo antenato che soddisfa la condizione. */
const ancestorOf = (node: HtmlNode, pred: (a: HtmlNode) => boolean): HtmlNode | null => {
  let cur = node.parent
  while (cur) {
    if (pred(cur)) return cur
    cur = cur.parent
  }
  return null
}
const svgIn = (n: HtmlNode): HtmlNode => findAll(n, (s) => s.tag === 'svg')[0]!

const RIGA = ['h-control', 'rounded-control', 'text-body']
/** L'involucro di una riga col menu. */
const shellOf = (n: HtmlNode): HtmlNode => ancestorOf(n, (a) => a.tag === 'div' && has(a, 'group') && (has(a, 'h-control') || has(a, 'h-7')))!
const chevronsOf = (tree: ReturnType<typeof parseHtml>): HtmlNode[] =>
  findAll(tree, (n) => n.tag === 'button' && /^(Apri|Chiudi) i membri di /.test(n.attrs['aria-label'] ?? ''))

describe('barra: le righe', () => {
  it('le voci fisse, in ordine: Nuovo, Cerca, Da approvare, Libreria, Plugin; alte 32, rientro 8, icona da 18, il nome tronca', () => {
    const tree = renderSidebar(layoutFull)
    const nav = findAll(tree, (n) => n.attrs['data-testid'] === 'sidebar-nav-fixed')[0]!
    expect(nav.children.map(textOf)).toEqual(['Nuovo', 'Cerca', 'Da approvare', 'Libreria', 'Plugin'])
    for (const row of nav.children) {
      const name = textOf(row)
      expect(row.tag).toBe('button')
      for (const c of [...RIGA, 'px-row-inset', 'gap-nav-inset', 'hover:bg-sidebar-hover']) expect(has(row, c), `${name}: ${c}`).toBe(true)
      expect(cls(row).filter((c) => /^(min-h|py|pt|pb)-/.test(c)), `${name}: l'altezza è la riga`).toEqual([])
      expect(has(row.children[0]!, 'size-icon') && has(row.children[0]!, 'shrink-0'), `${name}: icona`).toBe(true)
      expect(has(row.children[1]!, 'min-w-0') && has(row.children[1]!, 'truncate'), `${name}: tronca`).toBe(true)
    }
    // le voci fisse non scorrono con le chat
    expect(hasAncestor(nav, (a) => has(a, 'overflow-y-auto'))).toBe(false)
  })

  it('with a page open only the page is lit, not the chat it covers', () => {
    for (const under of [{ openGroupId: 2 }, { openGroupId: null, activeId: 'main' }, { openGroupId: null, activeId: 'b3' }]) {
      const lit = (patch: object): HtmlNode[] => findAll(renderSidebar(layoutFull, { ...under, ...patch }), (n) => has(n, 'bg-sidebar-accent'))
      expect(lit({}), JSON.stringify(under)).toHaveLength(1)
      for (const [patch, name] of [[{ approvalsOpen: true }, 'Da approvare'], [{ pluginOpen: true }, 'Plugin'], [{ openLibraryId: 'd1' }, 'Libreria']] as const) expect(lit(patch).map(textOf), JSON.stringify(under)).toEqual([name])
    }
  })

  it('la voce aperta ha il fondo della riga attiva, e nessun altro peso o colore', () => {
    for (const [patch, voce] of [[{ approvalsOpen: true }, 'Da approvare'], [{ pluginOpen: true }, 'Plugin'], [{ openLibraryId: '' }, 'Libreria'], [{ sidebarSearchOpen: true }, null]] as const) {
      const tree = renderSidebar(layoutFull, { openGroupId: null, activeId: null, ...patch })
      const accese = findAll(tree, (n) => has(n, 'bg-sidebar-accent'))
      // «Cerca» is a window over the page, not a place: its row stays as it is
      expect(accese.map(textOf), String(voce)).toEqual(voce ? [voce] : [])
      if (voce) expect(findAll(accese[0]!, (n) => has(n, 'font-medium') || has(n, 'text-primary'))).toEqual([])
    }
  })

  it('«Da approvare» dice quante richieste aspettano, in ambra; senza richieste non c’è numero', () => {
    const voce = (n: number): HtmlNode => findAll(renderSidebar(layoutFull, { approvalsAll: Array.from({ length: n }, (_, i) => ({ id: i })) }), (x) => x.attrs['data-testid'] === 'sidebar-approvals')[0]!
    expect(textOf(voce(0))).toBe('Da approvare')
    const due = voce(2)
    expect(textOf(due)).toBe('Da approvare2')
    expect(due.attrs['aria-label']).toBe('Da approvare, 2 richieste')
    const n = findAll(due, (x) => textOf(x) === '2' && x.children.length === 0)[0]!
    for (const c of ['text-caption', 'text-waiting', 'bg-waiting/14', 'font-medium', 'tabular-nums']) expect(has(n, c), c).toBe(true)
  })

  it('bot, principale e squadre hanno la stessa riga: il ritratto da 18 per i bot, l’icona delle persone per le squadre, e il nome', () => {
    const tree = renderSidebar(layoutFull)
    const names = findAll(tree, (n) => n.attrs['data-testid'] === 'row-name')
    expect(names.length).toBeGreaterThanOrEqual(8)
    for (const name of names) {
      const shell = shellOf(name)
      const body = ancestorOf(name, (a) => a.tag === 'button')!
      expect(has(shell, 'rounded-control')).toBe(true)
      for (const c of ['h-full', 'flex-1', 'min-w-0', 'px-row-inset', 'gap-nav-inset', 'text-body']) expect(has(body, c), `${textOf(name)}: ${c}`).toBe(true)
      expect(has(name, 'truncate') && has(name, 'min-w-0')).toBe(true)
      const icona = svgIn(body)
      if (shell.attrs['data-group']) expect(has(icona, 'size-icon') && has(icona, 'lucide-users'), textOf(name)).toBe(true)
      else expect(has(icona, 'bot-svg') && icona.attrs.width === '18', textOf(name)).toBe(true)
    }
  })

  it('niente tempo, niente conteggi e niente anteprima nelle righe; il suggerimento dice il nome e che cosa succede', () => {
    const tree = renderSidebar(layoutFull, { previews: { b2: 'Sto cercando…' } })
    expect(findAll(tree, (n) => n.children.length === 0 && /^(adesso|mai|\d+[mhg]|\d+)$/.test(textOf(n)))).toEqual([])
    const tip = (nome: string): unknown => findAll(tree, (n) => n.tag === 'button' && typeof n.attrs.title === 'string' && textOf(n).startsWith(nome))[0]?.attrs.title
    expect(tip('Fatture marzo')).toBe('Fatture marzo, aspetta te')
    expect(tip('Gara Lecco')).toBe('Gara Lecco, al lavoro')
    expect(tip('Extra 0')).toBe('Extra 0')
    expect(tip('Bot')).toBe('Bot')
  })

  it('la riga aperta: il fondo e basta, e il principale ha solo il suo nome', () => {
    const tree = renderSidebar(layoutFull, { openGroupId: null })
    const accese = findAll(tree, (n) => has(n, 'bg-sidebar-accent'))
    expect(accese.map((n) => n.attrs['data-agent'])).toEqual(['main'])
    const name = findAll(accese[0]!, (n) => n.attrs['data-testid'] === 'row-name')[0]!
    expect(cls(name).filter((c) => /^font-|^text-primary$/.test(c))).toEqual([])
    expect(textOf(tree)).not.toContain('la tua chat')
  })
})

describe('barra: ciò che compare al passaggio', () => {
  it('il «⋯» c’è su ogni riga, fuori dal bottone del nome: a riposo non si vede e non prende il clic; compare al passaggio e da tastiera', () => {
    const tree = renderSidebar(layoutFull)
    const mores = findAll(tree, (n) => n.attrs['data-testid'] === 'row-more' || n.attrs['data-testid'] === 'section-more')
    expect(mores.length).toBeGreaterThanOrEqual(10)
    for (const m of mores) {
      for (const c of ['absolute', 'right-1', 'size-6', 'opacity-0', 'pointer-events-none', 'group-hover:opacity-100', 'group-hover:pointer-events-auto', 'focus-visible:opacity-100']) expect(has(m, c), c).toBe(true)
      expect(hasAncestor(m, (a) => a.tag === 'button')).toBe(false)
      expect(m.attrs['aria-label']).toBe('Altre azioni')
      expect(shellOf(m)).toBeTruthy()
    }
  })

  it('il nome lascia il posto al «⋯», e il segno esce al suo posto: il nome non resta coperto', () => {
    const tree = renderSidebar(layoutFull)
    const sign = findAll(tree, (n) => n.attrs['data-testid'] === 'row-state')[0]!
    const body = ancestorOf(sign, (a) => a.tag === 'button')!
    for (const v of ['group-hover', 'group-has-focus-visible']) {
      expect(has(sign, `${v}:hidden`), v).toBe(true)
      expect(has(body, `${v}:pr-8`), v).toBe(true)
    }
  })

  it('i membri di una squadra nascono chiusi, anche se è aperta o aspetta te; la freccia prende il posto dell’icona, e dice che cosa fa', () => {
    const tree = renderSidebar(layoutFull)
    const chevrons = chevronsOf(tree)
    expect(chevrons.map((c) => c.attrs['aria-label']).sort()).toEqual(['Apri i membri di Fatture marzo', 'Apri i membri di Gara Lecco'])
    for (const c of chevrons) {
      expect(c.attrs['aria-expanded']).toBe('false')
      for (const k of ['absolute', 'opacity-0', 'group-hover:opacity-100', 'group-has-focus-visible:opacity-100']) expect(has(c, k), k).toBe(true)
      const icona = findAll(shellOf(c), (n) => has(n, 'lucide-users'))[0]!
      expect(has(icona, 'group-hover:invisible')).toBe(true)
    }
  })

  it('nessun bottone della barra sporge con margini negativi, e l’elenco non taglia di lato', () => {
    const tree = renderSidebar(layoutFull)
    for (const b of findAll(tree, (n) => n.tag === 'button')) expect(cls(b).filter((c) => /^-m[xy]?-/.test(c))).toEqual([])
    const scorre = findAll(tree, (n) => has(n, 'side-scroll'))[0]!
    expect(has(scorre, 'overflow-y-auto') && !has(scorre, 'overflow-hidden')).toBe(true)
  })
})

describe('barra: i titoli di sezione', () => {
  const title = (tree: ReturnType<typeof parseHtml>, testid: string): HtmlNode => findAll(tree, (n) => n.attrs['data-testid'] === testid)[0]!

  it('i titoli grigi delle sezioni e di «Archiviati» hanno una freccia piccola accanto al nome, che dice se sono aperti', () => {
    const tree = renderSidebar(layoutFull)
    for (const [testid, nome, open] of [['sidebar-section-teams', 'Squadre', 'true'], ['sidebar-section-bots', 'Bot', 'true'], ['sidebar-section', 'Editoria', 'true'], ['archived-section', 'Archiviati', 'false']] as const) {
      const button = title(tree, testid)
      expect(textOf(button), testid).toBe(nome)
      expect(button.attrs['aria-expanded']).toBe(open)
      for (const c of ['h-7', 'text-small', 'text-muted-foreground', 'hover:text-foreground']) expect(has(button.parent!, c), `${nome}: ${c}`).toBe(true)
      const caret = findAll(button, (n) => n.tag === 'svg')[0]!
      expect(has(caret, 'size-3') && has(caret, open === 'true' ? 'lucide-chevron-down' : 'lucide-chevron-right'), nome).toBe(true)
      // lo spazio sopra è della sezione, uguale per tutte
      const section = button.parent!.parent!
      expect(has(section, 'pt-side-group') && has(section, 'gap-hair'), nome).toBe(true)
    }
  })

  it('accanto al titolo c’è solo il «⋯» della sezione: nessun «+» (BR2)', () => {
    const tree = renderSidebar(layoutFull)
    const button = title(tree, 'sidebar-section-teams')
    expect(findAll(button.parent!, (n) => n.tag === 'button').map((b) => b.attrs['data-testid'])).toEqual(['sidebar-section-teams', 'section-more'])
    expect(findAll(tree, (n) => n.tag === 'button' && n.attrs['aria-label'] === 'Nuovo bot')).toEqual([])
  })

  it('«Archiviati» aperto: righe da 32 con l’immagine, il nome e, al passaggio e da tastiera, «Ripristina»; gli eliminati dicono per quanto restano', () => {
    const tree = renderSidebar(layoutFull, { sidebarArchivedOpen: true })
    const restores = findAll(tree, (n) => n.attrs['data-testid']?.startsWith('archived-restore-'))
    expect(restores).toHaveLength(2)
    for (const r of restores) {
      for (const c of ['text-small', 'opacity-0', 'group-hover:opacity-100', 'focus-visible:opacity-100']) expect(has(r, c), c).toBe(true)
      expect(has(r.parent!, 'h-control')).toBe(true)
      expect(svgIn(r.parent!)).toBeTruthy()
    }
    expect(textOf(tree)).toContain('Eliminati, per 30 giorni')
  })
})

describe('barra: oltre cinque righe', () => {
  const more = (tree: ReturnType<typeof parseHtml>): HtmlNode[] => findAll(tree, (n) => n.attrs['data-testid'] === 'sidebar-more')

  it('si vedono cinque bot, e una sola voce grigia dice quanti altri ce ne sono', () => {
    const tree = renderSidebar(layoutFull)
    const sezione = findAll(tree, (n) => n.attrs['data-section'] === 'bots' && n.tag === 'div')[0]!
    expect(findAll(sezione, (n) => n.attrs['data-testid'] === 'row-name')).toHaveLength(5)
    const [voce] = more(sezione as never)
    expect(textOf(voce!)).toBe('Altri 3')
    expect(voce!.attrs['aria-expanded']).toBe('false')
    for (const c of [...RIGA, 'px-row-inset', 'text-muted-foreground']) expect(has(voce!, c), c).toBe(true)
  })

  it('la squadra aperta resta in vista, sotto le prime cinque; le altre si contano al femminile', () => {
    const groups = Array.from({ length: 8 }, (_, i) => group(i + 1, `Squadra ${i + 1}`, [{ agentId: 'b1', name: 'Ricerche', coordinator: true }], 'b1', Date.now() - i * 1_000))
    const of = (openGroupId: number, list = groups): HtmlNode => findAll(renderSidebar(layoutFull, { groups: list, openGroupId }), (n) => n.attrs['data-section'] === 'teams' && n.tag === 'div')[0]!
    const names = (n: HtmlNode): string[] => findAll(n, (x) => x.attrs['data-testid'] === 'row-name').map(textOf)
    expect(names(of(8))).toEqual(['Squadra 1', 'Squadra 2', 'Squadra 3', 'Squadra 4', 'Squadra 5', 'Squadra 8'])
    expect(textOf(more(of(8) as never)[0]!)).toBe('Altre 2')
    expect(textOf(more(of(1) as never)[0]!)).toBe('Altre 3')
    // the only one left out is the open one: nothing else to show
    expect(more(of(6, groups.slice(0, 6)) as never)).toHaveLength(0)
  })

  it('se fra i nascosti qualcuno aspetta te, la voce lo dice', () => {
    const agents = [agent('main', 'Bot'), ...Array.from({ length: 7 }, (_, i) => agent(`w${i}`, `Attesa ${i}`, { status: 'paused-for-approval' }))]
    const [voce] = more(renderSidebar(layoutFull, { agents, groups: [], openGroupId: null }))
    expect(textOf(voce!)).toBe('Altri 22')
    expect(findAll(voce!, (n) => n.attrs['aria-label'] === '2 ti aspettano')).toHaveLength(1)
  })

  it('aperta mostra tutti e si richiude con «Mostra meno»', () => {
    lsStore.set('sandbot:sidebar.sectionOpen.bots', '1')
    const tree = renderSidebar(layoutFull)
    lsStore.clear()
    const sezione = findAll(tree, (n) => n.attrs['data-section'] === 'bots' && n.tag === 'div')[0]!
    expect(findAll(sezione, (n) => n.attrs['data-testid'] === 'row-name')).toHaveLength(8)
    expect(textOf(more(sezione as never)[0]!)).toBe('Mostra meno')
  })
})

describe('barra: misure e fondo', () => {
  it('i token della barra: righe da 32, rientro 8, 2 fra le righe, 14 sopra un titolo', async () => {
    const css = await compileRenderer(['h-control', 'px-row-inset', 'gap-hair', 'pt-side-group'])
    expect(css).toMatch(/--spacing-control:\s*32px/)
    expect(css).toMatch(/\.h-control\s*\{[^}]*height:\s*var\(--spacing-control\)/)
    expect(css).toMatch(/--spacing-row-inset:\s*8px/)
    expect(css).toMatch(/--spacing-hair:\s*2px/)
    expect(css).toMatch(/--spacing-side-group:\s*14px/)
  })

  it('l’avviso «Eliminato · Annulla» sta sopra il fondo della barra e non lo copre', () => {
    const undo = { kind: 'bot', id: 'd1', name: 'Andato', expiresAt: Date.now() + 10_000 }
    const tree = renderSidebar(layoutFull, { removedUndo: undo })
    const pill = findAll(tree, (n) => n.attrs['data-testid'] === 'removed-undo')[0]!
    // sta nella colonna, prima del nome: non è sospeso sopra niente
    expect(has(pill, 'absolute')).toBe(false)
    const row = findAll(tree, (n) => n.attrs['data-testid'] === 'account-name')[0]!.parent!
    const siblings = pill.parent!.children
    expect(siblings.indexOf(pill)).toBe(siblings.indexOf(row) - 1)
    expect(textOf(pill)).toBe('Eliminato: AndatoAnnulla')
    const annulla = findAll(pill, (n) => n.tag === 'button')[0]!
    expect(textOf(annulla)).toBe('Annulla')
  })

  it('in fondo: il nome su una riga e il bottone delle Impostazioni, sotto una linea; nessun modello', () => {
    const name = findAll(renderSidebar(layoutFull), (n) => n.attrs['data-testid'] === 'account-name')[0]!
    const row = name.parent!
    expect(has(row, 'border-t') && has(row, 'border-sidebar-border')).toBe(true)
    expect(has(name, 'truncate') && !has(name, 'font-medium')).toBe(true)
    expect(findAll(row, (n) => n.tag === 'button').map((b) => b.attrs['aria-label'])).toEqual(['Impostazioni · Homun'])
    for (const vietato of ['ollama', 'nessun modello', 'nessun bot']) expect(textOf(row)).not.toContain(vietato)
  })
})

describe('DS4 barra: quel che il render statico non apre si legge nel sorgente', () => {
  it('la rinomina in linea è un campo da 24 dentro la riga, col bordo verde e il fondo della pagina', () => {
    expect(SRC).toContain('className="no-drag h-6 min-w-0 flex-1 rounded-badge border border-primary bg-background px-label-gap text-body outline-none placeholder:text-muted-foreground"')
  })

  it('nessuna misura libera nel sorgente della barra: nessuna classe con le quadre', () => {
    // la guardia di DS6 non guarda le altezze, le misure e gli offset tra quadre
    // (solo le larghezze in px e le spaziature): qui non ne resta nessuna
    expect(STRINGS.flatMap((s) => /[\w-]+-\[[^\]]*\]/g.exec(s) ?? [])).toEqual([])
  })

  it('la testata è la fascia di trascinamento: lascia il posto ai semafori e porta a destra il bottone che chiude la barra', () => {
    expect(SRC).toContain('data-col-head="barra" className="drag-region flex h-col-head shrink-0 items-center justify-end pr-2" style={{ paddingLeft: SIDEBAR_HEAD_PAD }}')
    expect(SRC).toContain('data-testid="sidebar-toggle"')
    // l’anello del fuoco solo da tastiera: mai la variante focus: (focus-visible: no)
    expect(STRINGS.filter((s) => /(^|\s)focus:/.test(s)), 'mai focus:').toEqual([])
  })
})

describe('DS4 barra: le classi scritte esistono', () => {
  it('nel CSS compilato da Tailwind ogni classe del render della barra (larga e cassetto) ha la sua regola', async () => {
    // non sono utility: le classi del CSS a mano (la mascotte, i segni di stato) e quelle che lucide mette sulle sue icone;
    // `group` è un marcatore (non ha una regola sua)
    const custom = /^(?:bot(?:$|-)|hm-|side-|attention-sign$|scroll-thin$|drag-region$|no-drag$|lucide(?:$|-)|group$)/
    const classes = new Set<string>()
    for (const [layout, extra] of [
      [layoutFull, { sidebarDrawerOpen: false }],
      [layoutDrawer, { sidebarDrawerOpen: true, windowWidth: 900 }]
    ] as const) {
      for (const n of findAll(renderSidebar(layout, { removedUndo: { kind: 'bot', id: 'd1', name: 'Andato', expiresAt: Date.now() + 10_000 }, sidebarArchivedOpen: true, ...extra }), () => true)) {
        for (const c of cls(n)) if (!custom.test(c)) classes.add(c)
      }
    }
    expect(classes.size).toBeGreaterThan(40)
    const css = await compileRenderer([...classes])
    expect(deadClasses(css, classes)).toEqual([])
  })
})
