// Fase design (DS4 — barra di sinistra): la barra ai token di DS1. La spec,
// parola per parola: «righe text-body, metadati text-caption, titoli di
// gruppo text-caption grigi, stesse altezze; la testata di DS3». Qui si
// fissano le scelte con cui quella frase è stata tradotta, sul render VERO
// della barra (larga e rotaia), così non tornano indietro:
//   - l'ANATOMIA della riga: [respiro 8] [slot 20] [8] [nome] [metadati]
//     [azioni]. Lo slot da 20 è ciò che tiene i nomi sulla stessa ascissa
//     davanti a un'icona di 20, alla mascotte di 20 o a un pallino di 8;
//   - l'ALTEZZA la decide la famiglia: la voce della barra è alta 36
//     (h-row-nav — R3 b20-ritocchi: era 52, un errore della spec di
//     fase-design; i 52 valgono per le liste nelle PAGINE). Fissa, senza
//     respiro verticale;
//   - i METADATI a destra: text-caption grigio. NELLE RIGHE IL NOME VINCE
//     SUL TEMPO (dal vivo: «Weeken…» accanto a «adesso» intero): il tempo
//     non si tronca mai, o c'è intero o sparisce — sta in una riga che va a
//     capo e ne mostra una sola. (Fase barra-ritocchi, BR6: il tempo è nella
//     coda col «⋯», e i bottoni in riga («›», «⋯») occupano i loro 32 — niente
//     più -mx-2; il «+» dei titoli non c'è più, BR2);
//   - i TITOLI DI GRUPPO: text-caption grigio 500 su una riga da 32, 16
//     sopra e 4 sotto, la freccia sul filo delle icone delle righe (BR3: sono
//     bottoni che chiudono e riaprono la sezione);
//   - la ROTAIA: le voci fisse in bottoni da 32, il cerchio del bot a 22
//     dentro un bottone da 32, l'account sulla riga di 52 (h-col-head);
//   - in fondo chi sei: riga da 52, il nome dell'UTENTE text-body 500 su una
//     riga (BR4: niente modello), l'iniziale in un cerchio da 24 dentro lo slot;
//   - nessuna misura libera: nel sorgente della barra non c'è una classe con
//     le quadre (la guardia di DS6 non guarda h-[…], size-[…], bottom-[…]:
//     qui sì);
//   - ogni classe scritta esiste nel CSS compilato da Tailwind: un token
//     sbagliato (h-rows) sta nell'HTML e non fa nulla, lo dice solo l'output.
// Quel che il render statico non apre (la ricerca, la rinomina in linea) si
// legge nel sorgente, come le altre guardie del renderer.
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

/**
 * La barra con una squadra che aspetta te (si apre da sola), la squadra
 * attiva con tre membri («Altri 1»), abbastanza bot da far comparire «Mostra
 * tutti (N)», una sezione e un archiviato: c'è ogni tipo di riga.
 */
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
    subagents: [], activity: {}, windowWidth: 1400, sidebarArchivedOpen: false, removedUndo: null,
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
const byText = (tree: ReturnType<typeof parseHtml>, text: string): HtmlNode[] =>
  findAll(tree, (n) => n.tag === 'button' && textOf(n) === text)
/** Il primo bottone il cui testo comincia così. */
const rowOf = (tree: ReturnType<typeof parseHtml>, text: string): HtmlNode =>
  findAll(tree, (n) => n.tag === 'button' && textOf(n).startsWith(text))[0]!
const svgIn = (n: HtmlNode): HtmlNode => findAll(n, (s) => s.tag === 'svg')[0]!

describe('DS4 barra: le righe — anatomia, altezze, testo', () => {
  const FIXED = ['Nuovo', 'Da approvare', 'Plugin', 'Attività', 'Libreria']

  it('le voci fisse: alte 32 (h-row-side, A2.6) e FISSE (nessun respiro verticale), la casella da 16 con l’icona di 16, il nome a 8, text-body, raggio dei controlli', () => {
    const tree = renderSidebar(layoutFull)
    for (const name of FIXED) {
      const rows = byText(tree, name)
      expect(rows.length, `la voce «${name}»`).toBe(1)
      const row = rows[0]!
      expect(has(row, 'h-row-side'), `${name}: h-row-side`).toBe(true)
      // l'altezza è la riga, non padding + testo: niente py-, pt-, pb-, min-h-
      expect(cls(row).filter((c) => /^(min-h|py|pt|pb)-/.test(c)), `${name}: respiro verticale`).toEqual([])
      for (const c of ['rounded-control', 'px-row-inset', 'gap-2', 'text-body']) expect(has(row, c), `${name}: ${c}`).toBe(true)
      // la casella: 16 per 16 (size-4), dentro l'icona di 16
      const slot = row.children[0]!
      expect(has(slot, 'size-4'), `${name}: lo slot`).toBe(true)
      expect(has(slot, 'shrink-0'), `${name}: lo slot non si restringe`).toBe(true)
      expect(has(svgIn(slot), 'size-4'), `${name}: l'icona`).toBe(true)
      // il nome: cede lui, e tronca
      const label = row.children[1]!
      expect(textOf(label)).toBe(name)
      expect(has(label, 'min-w-0') && has(label, 'flex-1') && has(label, 'truncate'), `${name}: il nome tronca`).toBe(true)
    }
  })

  it('il principale: solo testo (niente mascotte, A2.2), casella da 16; nome text-body 500 in primary da attiva (A2.6); «la tua chat» è un metadato', () => {
    const tree = renderSidebar(layoutFull)
    const row = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('la tua chat'))[0]!
    expect(has(row, 'h-row-side')).toBe(true)
    const slot = row.children[0]!
    expect(has(slot, 'size-4')).toBe(true)
    expect(findAll(slot, (n) => (n.attrs.class ?? '').includes('bot-svg'))).toHaveLength(0)
    const name = findAll(row, (n) => n.tag === 'span' && n.children.length === 0 && textOf(n) === 'Bot')[0]!
    expect(has(name, 'font-medium'), 'il principale non attivo: regolare').toBe(false)
    expect(has(name, 'font-semibold')).toBe(false)
    expect(has(name, 'text-primary'), 'non attivo: neutro').toBe(false)
    // attivo (nessuna squadra aperta): sfondo muted, peso 500 e primary
    const attiva = findAll(renderSidebar(layoutFull, { openGroupId: null }), (n) => n.tag === 'button' && textOf(n).includes('la tua chat'))[0]!
    expect(has(attiva, 'bg-muted'), 'la riga attiva: sfondo muted').toBe(true)
    const activeName = findAll(attiva, (n) => n.tag === 'span' && n.children.length === 0 && textOf(n) === 'Bot')[0]!
    expect(has(activeName, 'font-medium'), 'la riga attiva: 500').toBe(true)
    expect(has(activeName, 'text-primary'), 'la riga attiva: primary').toBe(true)
    const meta = findAll(row, (n) => n.tag === 'span' && n.children.length === 0 && textOf(n) === 'la tua chat')[0]!
    for (const c of ['text-caption', 'text-muted-foreground', 'shrink-0']) expect(has(meta, c), `«la tua chat»: ${c}`).toBe(true)
  })

  it('bot, membri e squadre hanno la STESSA riga: 32 (h-row-side), casella da 16, nome a 8, text-body, NESSUN pallino colorato né robottino (A2.2–A2.6)', () => {
    const tree = renderSidebar(layoutFull)
    expect(findAll(tree, (n) => n.attrs['data-testid'] === 'bot-dot-color')).toHaveLength(0)
    expect(findAll(tree, (n) => has(n, 'side-robot'))).toHaveLength(0)
    const bots = findAll(tree, (n) => n.tag === 'div' && Boolean(n.attrs['data-agent']) && has(n, 'h-row-side'))
    expect(bots.length).toBeGreaterThanOrEqual(5)
    for (const shell of bots) {
      expect(has(shell, 'h-row-side'), 'la riga è alta 32').toBe(true)
      expect(has(shell, 'rounded-control'), 'il fondo della riga ha il raggio dei controlli').toBe(true)
      expect(cls(shell).filter((c) => /^(min-h|py|pt|pb)-/.test(c))).toEqual([])
      const body = findAll(shell, (n) => n.tag === 'button' && has(n, 'flex-auto'))[0]!
      for (const c of ['gap-2', 'text-body', 'min-w-0', 'flex-auto', 'h-row-side']) expect(has(body, c), c).toBe(true)
      expect(has(body.children[0]!, 'size-4'), 'casella da 16').toBe(true)
      expect(has(body.parent!, 'flex-wrap'), 'la riga che va a capo').toBe(true)
    }
    // la squadra: freccetta nella casella di sinistra, nella stessa riga da 32
    for (const chevron of chevronsOf(tree)) {
      const slot = chevron.parent!
      expect(has(slot, 'size-4'), 'casella da 16 per la freccetta della squadra').toBe(true)
      expect(has(slot.parent!, 'h-row-side') && has(slot.parent!, 'rounded-control'), 'sta nella riga da 32').toBe(true)
    }
  })

  it('i nomi di tutte le righe sono text-body: niente più 13,5 scritti a mano', () => {
    const tree = renderSidebar(layoutFull)
    // (Ricerche coordina «Gara Lecco»: la sua riga è quella della squadra)
    const names = ['Competitoor', 'Fatture marzo', 'Gara Lecco', 'Newsletter', 'Extra 0', 'Anna']
    for (const name of names) {
      const row = rowOf(tree, name)
      const body = row.tag === 'button' && has(row, 'gap-2') ? row : row.children[0]!
      expect(has(body, 'text-body'), `${name}: il corpo della riga`).toBe(true)
    }
  })
})

describe('DS4 barra: i metadati a destra', () => {
  it('tempo e conteggi: text-caption; il tempo non si restringe mai (o c’è intero o non c’è: cede lui prima del nome)', () => {
    const tree = renderSidebar(layoutFull)
    // i tempi: «4m» della squadra, quelli dei bot fermi
    // le foglie: il contenitore dei metadati di una squadra riunisce conteggio e tempo, e il suo testo non è un tempo
    const times = findAll(tree, (n) => n.tag === 'span' && n.children.length === 0 && /^(adesso|mai|\d+[mhg])$/.test(textOf(n)))
    expect(times.length).toBeGreaterThanOrEqual(3)
    for (const t of times) {
      expect(has(t, 'text-caption'), `«${textOf(t)}»: la misura`).toBe(true)
      expect(has(t, 'shrink-0'), `«${textOf(t)}»: non si restringe`).toBe(true)
      expect(has(t, 'text-muted-foreground'), `«${textOf(t)}»: grigio`).toBe(true)
    }
  })

  it('il segno di stato sta nella casella di sinistra e non porta testo (il nome accessibile resta il suo, A2.3)', () => {
    const tree = renderSidebar(layoutFull)
    // Competitoor aspetta te: stato nella casella di sinistra, tempo a destra
    const row = rowOf(tree, 'Competitoor')
    const signs = findAll(row, (n) => n.attrs['data-testid'] === 'row-state')
    expect(signs.length).toBe(1)
    expect(has(signs[0]!, 'side-slot-sign')).toBe(true)
    expect(signs[0]!.attrs.role).toBe('img')
    expect(signs[0]!.attrs['aria-label']).toBe('aspetta te')
    expect(has(signs[0]!.parent!, 'size-4')).toBe(true)
  })
})

/** Le foglie col testo di un tempo («4m», «adesso», «mai»…): non il contenitore, che riunisce tempo e nome. */
const timeLeaves = (tree: ReturnType<typeof parseHtml>): HtmlNode[] =>
  findAll(tree, (n) => n.tag === 'span' && n.children.length === 0 && /^(adesso|mai|\d+[mhg])$/.test(textOf(n)))
/** Le frecce che aprono e chiudono i membri di una squadra. */
const chevronsOf = (tree: ReturnType<typeof parseHtml>): HtmlNode[] =>
  findAll(tree, (n) => n.tag === 'button' && /^((Apri|Chiudi) i membri di )/.test(n.attrs['aria-label'] ?? ''))

describe('DS4 barra: nelle righe il NOME vince sul tempo (visto dal vivo: «Weeken…» accanto a «adesso» intero)', () => {
  it('il tempo non si tronca mai: o c’è intero o sparisce — sta nella coda, voce di una riga che VA A CAPO e ne mostra una sola (32 px, A2.6)', () => {
    const tree = renderSidebar(layoutFull)
    const times = timeLeaves(tree)
    expect(times.length).toBeGreaterThanOrEqual(3)
    for (const t of times) {
      expect(has(t, 'shrink-0'), `«${textOf(t)}» non si restringe`).toBe(true)
      expect(has(t, 'truncate'), `«${textOf(t)}» non si tronca: un tempo a metà («ad…») non si legge`).toBe(false)
      const wrap = ancestorOf(t, (a) => has(a, 'flex-wrap'))!
      expect(has(wrap, 'overflow-clip'), 'la riga che va a capo taglia').toBe(true)
      expect(has(wrap, 'overflow-hidden')).toBe(false)
      expect(has(wrap, 'h-10')).toBe(true)
      for (const c of ['min-w-0', 'flex-1', 'items-center', 'pt-1']) expect(has(wrap, c), `la riga che va a capo: ${c}`).toBe(true)
      const tail = wrap.children[wrap.children.length - 1]!
      expect(has(tail, 'shrink-0'), 'la coda non si restringe').toBe(true)
      expect(hasAncestor(t, (a) => a === tail), 'il tempo sta nella coda').toBe(true)
      expect(has(wrap.parent!, 'h-row-side'), 'il tutto sta nella riga da 32').toBe(true)
    }
  })

  it('davanti al tempo c’è ciò che deve restare — il nome, e il conteggio che gli sta attaccato — misurato a larghezza PIENA quando si decide se il tempo ci sta', () => {
    const tree = renderSidebar(layoutFull)
    for (const t of timeLeaves(tree)) {
      const wrap = ancestorOf(t, (a) => has(a, 'flex-wrap'))!
      expect(wrap.children.length, 'nella riga che va a capo: ciò che resta, poi la coda').toBeGreaterThanOrEqual(2)
      const body = wrap.children[0]!
      expect(body.tag, 'ciò che resta è il bottone del nome').toBe('button')
      expect(has(body, 'flex-auto'), 'la base di ciò che resta è la larghezza vera del nome').toBe(true)
      expect(has(body, 'min-w-0'), '…ma può stringersi: tronca').toBe(true)
      const name = findAll(body, (n) => n.tag === 'span' && n.children.length === 0 && has(n, 'truncate'))[0]!
      expect(has(name, 'min-w-0') && has(name, 'flex-1') && has(name, 'truncate'), 'il nome è ciò che tronca').toBe(true)
      expect(/^(adesso|mai|\d+[mhg])$/.test(textOf(name)), 'prima viene il nome, non il tempo').toBe(false)
      const last = wrap.children[wrap.children.length - 1]!
      expect(hasAncestor(t, (a) => a === last), 'la coda è l’ultima voce della riga che va a capo').toBe(true)
    }
  })

  it('il conteggio di chi aspetta («1») sta con il nome, non col tempo: sparisce il tempo, non lui', () => {
    const tree = renderSidebar(layoutFull)
    const count = findAll(tree, (n) => n.tag === 'span' && n.children.length === 0 && textOf(n) === '1' && n.attrs['aria-label'] === '1 ti aspettano')[0]!
    const head = count.parent!
    expect(has(head, 'flex-auto'), 'il conteggio sta in ciò che resta').toBe(true)
    const body = ancestorOf(count, (a) => a.tag === 'button')!
    expect(has(body, 'flex-auto'), 'il conteggio sta nel bottone del nome').toBe(true)
    expect(hasAncestor(count, (a) => has(a, 'group/tail')), 'non sta nella coda').toBe(false)
    const wrap = body.parent!
    expect(timeLeaves(wrap).length, 'e il tempo è nella riga, nella coda dopo').toBe(1)
    expect(timeLeaves(body).length, 'fuori dal bottone del nome').toBe(0)
  })

  it('il segno di stato non sparisce mai: sta nella casella di sinistra del bottone del nome, FUORI dalla coda che passa sotto (A2.3)', () => {
    const tree = renderSidebar(layoutFull)
    const row = rowOf(tree, 'Competitoor')
    const sign = findAll(row, (n) => n.attrs['data-testid'] === 'row-state')[0]!
    expect(hasAncestor(sign, (a) => has(a, 'group/tail')), 'mai nella coda').toBe(false)
    expect(has(ancestorOf(sign, (a) => a.tag === 'button')!, 'flex-auto'), 'sta nel bottone del nome, che resta in riga').toBe(true)
    expect(has(sign.parent!, 'shrink-0')).toBe(true)
  })

  it('i bottoni dentro le righe («›», «⋯»): area 24 px (size-6, A2.4), icona 16 px, niente margini negativi', () => {
    const tree = renderSidebar(layoutFull)
    const mores = findAll(tree, (n) => n.attrs['data-testid'] === 'row-more')
    const chevrons = chevronsOf(tree)
    expect(mores.length).toBeGreaterThan(2)
    expect(chevrons.length).toBe(2)
    for (const b of [...mores, ...chevrons]) {
      expect(has(b, 'size-6'), 'area 24 per 24 (A2.4)').toBe(true)
      expect(cls(b).filter((c) => /^-m[xy]?-/.test(c)), 'nessun margine negativo').toEqual([])
      expect(has(svgIn(b), 'size-4') || has(svgIn(b), 'size-3')).toBe(true)
    }
    expect(findAll(tree, (n) => n.tag === 'button' && n.attrs['aria-label'] === 'Nuovo bot')).toEqual([])
    const head = findAll(tree, (n) => n.attrs['data-col-head'] === 'barra')[0]!
    for (const b of findAll(head, (n) => n.tag === 'button')) expect(cls(b).filter((c) => /^-m[xy]?-/.test(c)), 'le icone della testata').toEqual([])
  })

  it('la squadra ha la freccetta «›» nella casella di sinistra (A2.8) e il «⋯» nella coda a destra, separati', () => {
    const tree = renderSidebar(layoutFull)
    for (const chevron of chevronsOf(tree)) {
      const slot = chevron.parent!
      expect(has(slot, 'size-4'), 'la freccetta sta nella casella di sinistra').toBe(true)
      expect(has(chevron, 'size-6'), 'area 24').toBe(true)
      const shell = slot.parent!
      expect(has(shell, 'h-row-side'), 'sta nella riga da 32').toBe(true)
      const mores = findAll(shell, (n) => n.attrs['data-testid'] === 'row-more')
      expect(mores.length, 'il «⋯» della stessa riga').toBe(1)
      expect(has(mores[0]!, 'size-6')).toBe(true)
      expect(hasAncestor(mores[0]!, (a) => has(a, 'group/tail')), 'il «⋯» sta nella coda').toBe(true)
    }
    for (const m of findAll(tree, (n) => n.attrs['data-testid'] === 'row-more')) {
      expect(hasAncestor(m, (a) => has(a, 'gap-1') && has(a, 'shrink-0') && has(a, 'items-center')), 'il «⋯» sta nella coda').toBe(true)
    }
  })

  it('nulla sporge dalla propria casella, e l’unica cosa che taglia è la riga che va a capo: l’elenco no, la riga no', () => {
    const tree = renderSidebar(layoutFull)
    const nav = findAll(tree, (n) => n.tag === 'nav')[0]!
    expect(has(nav, 'overflow-hidden'), 'l’elenco scorre in verticale e non taglia in orizzontale').toBe(false)
    for (const b of findAll(tree, (n) => n.tag === 'button' && hasAncestor(n, (a) => has(a, 'h-row-side')))) {
      expect(cls(b).filter((c) => /^-m[xy]?-/.test(c)), 'nessun bottone della riga sporge').toEqual([])
    }
    const clipped = findAll(tree, (n) => (has(n, 'overflow-hidden') || has(n, 'overflow-clip')) && !has(n, 'h-5'))
    expect(clipped.length).toBeGreaterThan(0)
    for (const c of clipped) expect(has(c, 'flex-wrap'), 'taglia solo chi va a capo: ' + (c.attrs.class ?? '')).toBe(true)
  })
})

describe('DS4 + A2.5 barra: i titoli di sezione', () => {
  const titleButton = (tree: ReturnType<typeof parseHtml>, testid: string): { button: HtmlNode; block: HtmlNode } => {
    const button = findAll(tree, (n) => n.attrs['data-testid'] === testid)[0]!
    return { button, block: button.parent! }
  }

  it('«Team», «Bot» e le sezioni: label (11 px mono maiuscolo muted) su una riga da 32 (h-row-side), freccetta DOPO il nome, spazio gestito da data-side-block (A2.5)', () => {
    const tree = renderSidebar(layoutFull)
    for (const [testid, title] of [['sidebar-section-teams', 'Team'], ['sidebar-section-bots', 'Bot'], ['sidebar-section', 'Editoria']] as const) {
      const { button, block } = titleButton(tree, testid)
      expect(textOf(button), testid).toBe(title)
      expect(has(block, 'h-row-side'), `${title}: riga da 32`).toBe(true)
      expect(has(button, 'h-row-side'), `${title}: bottone da 32`).toBe(true)
      expect(has(button, 'px-row-inset'), `${title}: sul bordo dei 20 (12 + 8)`).toBe(true)
      const label = findAll(button, (n) => n.attrs['data-testid'] === 'section-title-text')[0]!
      expect(has(label, 'text-label'), `${title}: livello label`).toBe(true)
      expect(has(label, 'text-muted-foreground'), `${title}: colore muted-foreground`).toBe(true)
      // la freccetta (12 px via side-chevron) viene DOPO il testo
      expect(button.children[0]).toBe(label)
      expect(has(button.children[1]!, 'side-chevron'), `${title}: freccetta dopo il nome`).toBe(true)
      // lo spazio sopra sta sulla sezione (data-side-block), mai mt-block/mb-1 sul titolo
      expect(has(block, 'mt-block')).toBe(false)
      expect(has(block, 'mb-1')).toBe(false)
      expect(block.parent!.attrs['data-side-block']).toBe('open')
    }
  })

  it('accanto a «Team» non c’è più il «+» (BR2): accanto al titolo c’è solo il «…» del menu della sezione', () => {
    const tree = renderSidebar(layoutFull)
    const { button, block } = titleButton(tree, 'sidebar-section-teams')
    const bottoni = findAll(block, (n) => n.tag === 'button')
    expect(bottoni).toHaveLength(2)
    expect(bottoni[0]).toBe(button)
    expect(bottoni[1]!.attrs['data-testid']).toBe('section-more')
    expect(bottoni[1]!.attrs['data-slot']).toBe('button')
    for (const c of ['opacity-0', 'group-hover:opacity-100', 'size-6', 'rounded-full']) expect(has(bottoni[1]!, c), `il «…»: ${c}`).toBe(true)
    expect(findAll(tree, (n) => n.tag === 'button' && n.attrs['aria-label'] === 'Nuovo bot')).toEqual([])
  })

  it('«Archiviati» in fondo è un titolo di sezione anche lui (label su riga da 32, freccetta dopo il nome, data-side-block)', () => {
    const tree = renderSidebar(layoutFull)
    const toggle = findAll(tree, (n) => n.attrs['data-testid'] === 'archived-section')[0]!
    expect(has(toggle, 'h-row-side')).toBe(true)
    expect(has(toggle, 'px-row-inset')).toBe(true)
    const label = findAll(toggle, (n) => n.attrs['data-testid'] === 'section-title-text')[0]!
    expect(has(label, 'text-label')).toBe(true)
    expect(has(toggle.children[1]!, 'side-chevron')).toBe(true)
    expect(toggle.parent!.parent!.attrs['data-side-block']).toBe('closed')
  })

  it('le righe di «Archiviati» aperto: 32 (h-row-side) come ogni voce della barra, col «Ripristina» che è un bottone da 32', () => {
    const tree = renderSidebar(layoutFull, { sidebarArchivedOpen: true })
    const restores = findAll(tree, (n) => n.attrs['data-testid']?.startsWith('archived-restore-'))
    expect(restores).toHaveLength(2)
    for (const r of restores) {
      expect(has(r, 'h-control-sm'), 'Ripristina').toBe(true)
      expect(has(r, 'rounded-control')).toBe(true)
      expect(has(r, 'text-body')).toBe(true)
      expect(has(r.parent!, 'h-row-side'), 'la riga dell’archiviato è alta come le voci della barra').toBe(true)
      expect(has(r.parent!.parent!, 'pl-8'), 'le righe rientrate sotto il testo del titolo').toBe(true)
    }
  })
})

describe('DS4 + A2.6 barra: le righe di solo testo e le azioni in riga', () => {
  it('«Mostra tutti (N)» e «Altri N»: alte 32 (h-row-side), col testo dove partono i nomi (casella vuota da 16)', () => {
    const tree = renderSidebar(layoutFull)
    const mostra = findAll(tree, (n) => n.tag === 'button' && /^Mostra tutti \(\d+\)$/.test(textOf(n)))[0]!
    expect(has(mostra, 'h-row-side')).toBe(true)
    expect(has(mostra, 'text-body')).toBe(true)
    const slot = mostra.children[0]!
    expect(has(slot, 'size-4') && slot.children.length === 0, 'la casella vuota da 16: il testo parte a 44 dal bordo, come i nomi').toBe(true)
    expect(has(mostra.children[1]!, 'truncate')).toBe(true)
    const altri = findAll(tree, (n) => n.tag === 'button' && textOf(n) === 'Altri 1')[0]!
    expect(has(altri, 'h-row-side')).toBe(true)
    expect(altri.children[0]!.children).toHaveLength(0)
  })

  it('i token della barra: --spacing-row-side 32 px e --spacing-side-pad 12 px, e le utility li usano (A1)', async () => {
    const { compileRenderer } = await import('./tailwind-compile')
    const css = await compileRenderer(['h-row-side', 'px-side-pad', 'px-row-inset', 'mt-side-group'])
    expect(css).toMatch(/--spacing-row-side:\s*32px/)
    expect(css).toMatch(/\.h-row-side\s*\{[^}]*height:\s*var\(--spacing-row-side\)/)
    expect(css).toMatch(/--spacing-side-pad:\s*12px/)
    expect(css).toMatch(/--spacing-row-inset:\s*8px/)
    expect(css).toMatch(/--spacing-side-group:\s*24px/)
  })

  it('la freccia della squadra e il «⋯»: bottoni tondi da 24 (size-6, A2.4) con icona da 16 (o freccetta da 12)', () => {
    const tree = renderSidebar(layoutFull)
    const mores = findAll(tree, (n) => n.attrs['data-testid'] === 'row-more')
    expect(mores.length).toBeGreaterThan(0)
    for (const m of mores) {
      for (const c of ['size-6', 'rounded-full']) expect(has(m, c), `row-more: ${c}`).toBe(true)
      expect(has(svgIn(m), 'size-4')).toBe(true)
    }
    const chevrons = findAll(tree, (n) => n.tag === 'button' && (n.attrs['aria-label'] ?? '').startsWith('Chiudi i membri di'))
    expect(chevrons.map((c) => c.attrs['aria-label'])).toEqual(['Chiudi i membri di Fatture marzo', 'Chiudi i membri di Gara Lecco'])
    for (const c of chevrons) {
      expect(has(c, 'size-6'), 'la freccia').toBe(true)
      expect(has(c, 'rounded-full')).toBe(true)
      // L1: il bottone resta fermo; ruota solo lo span.side-chevron dentro
      expect(has(c, 'rotate-90'), 'il bottone non ruota').toBe(false)
      expect(has(c.parent!, 'place-content-center'), 'lo slot centra il bottone da 24').toBe(true)
      const inner = findAll(c, (n) => has(n, 'side-chevron'))[0]!
      expect(has(inner, 'rotate-90'), 'ruota lo span.side-chevron da aperta').toBe(true)
      expect(has(svgIn(c), 'size-3')).toBe(true)
    }
  })

  it('l’avviso «Eliminato · Annulla»: una riga da 36 col bottone da 32, a 80 px dal fondo (64 del blocco dell’account + 16: non lo copre) e da un margine all’altro', () => {
    const undo = { kind: 'bot', id: 'd1', name: 'Andato', expiresAt: Date.now() + 10_000 }
    const tree = renderSidebar(layoutFull, { removedUndo: undo })
    const pill = findAll(tree, (n) => n.attrs['data-testid'] === 'removed-undo')[0]!
    expect(has(pill, 'h-control'), 'l’avviso').toBe(true)
    // 80 = 64 + 16: la scala delle spaziature finisce a 16, e 20 non c'è
    expect(has(pill, 'bottom-16') && has(pill, 'mb-4'), 'sopra il blocco in fondo: 64 + 16').toBe(true)
    expect(cls(pill).filter((c) => /^bottom-\d/.test(c)), 'nessun altro offset dal fondo').toEqual(['bottom-16'])
    expect(has(pill, 'right-2'), 'in larga: da un margine all’altro').toBe(true)
    const annulla = findAll(pill, (n) => n.tag === 'button')[0]!
    expect(textOf(annulla)).toBe('Annulla')
    expect(has(annulla, 'h-control-sm')).toBe(true)
  })
})

describe('DS4 barra: in fondo chi sei', () => {
  /**
   * Il bottone del menu account e la riga in cui sta. Il `<button>` lo crea
   * Radix: col menu passante dei test al suo posto c'è il div del trigger, che
   * porta le STESSE classi (sono quelle che Radix mette sul bottone). Col
   * menu passante il trigger sta dentro il div del menu: la riga è il nonno.
   */
  const accountButton = (tree: ReturnType<typeof parseHtml>): { button: HtmlNode; row: HtmlNode } => {
    const button = findAll(tree, (n) => n.attrs['data-testid'] === 'account-menu-trigger')[0]!
    return { button, row: button.parent!.parent! }
  }

  /*
   * Fase barra-ritocchi (BR4): in fondo CHI SEI — il cerchio con l'iniziale
   * dell'utente e il suo nome, UNA riga; niente modello, niente nome del bot.
   * Qui il nome non è ancora arrivato dal main (la lettura è in
   * sidebar-barra-ritocchi.test.ts): il cerchio resta vuoto e il menu si
   * chiama «Account».
   */
  it('larga: sulla riga di 52 della testata (h-col-head); l’iniziale in un cerchio da 24, il nome text-body 500 su UNA riga, niente modello', () => {
    const { button, row } = accountButton(renderSidebar(layoutFull))
    expect(has(row, 'h-col-head')).toBe(true)
    expect(has(button, 'rounded-control'), 'la riga si evidenzia col raggio dei controlli').toBe(true)
    expect(cls(button).filter((c) => /^(py|pt|pb)-/.test(c)), 'l’altezza è della riga, non del respiro').toEqual([])
    expect(textOf(button), 'il cerchio vuoto, e basta').toBe('·')
    expect(button.attrs['aria-label']).toBe('Account')
    const avatar = findAll(button, (n) => has(n, 'rounded-full'))[0]!
    expect(has(avatar, 'size-6')).toBe(true)
    expect(has(avatar, 'text-caption')).toBe(true)
    // L4: il cerchio sta centrato nello slot delle icone e il nome è allineato alle etichette (gap-2, px-row-inset)
    expect(has(avatar.parent!, 'place-content-center')).toBe(true)
    expect(has(button, 'gap-2')).toBe(true)
    expect(has(button, 'px-row-inset')).toBe(true)
    // UNA riga di nome (text-body 500, tronca), e nessuna seconda riga
    const lines = findAll(button, (n) => n.tag === 'span' && has(n, 'truncate'))
    expect(lines.length, 'una riga sola').toBe(1)
    expect(has(lines[0]!, 'font-medium')).toBe(true)
    expect(has(lines[0]!, 'text-caption'), 'il nome non è un metadato').toBe(false)
    for (const vietato of ['ollama', 'nessun modello', 'nessun bot']) expect(textOf(button), vietato).not.toContain(vietato)
  })
})

describe('DS4 barra: quel che il render statico non apre si legge nel sorgente', () => {
  it('il campo di ricerca: usa Input del catalogo (h-control, rounded-control, text-body, px-3) — uno solo (niente ricerca sospesa della rotaia)', () => {
    const fields = [...SRC.matchAll(/<Input\b[\s\S]{0,500}?placeholder=\{t`Cerca bot e team`\}/g)]
    expect(fields.length, 'un solo campo: nella barra larga (e nel cassetto)').toBe(1)
  })

  it('la rinomina in linea è un campo da 32 che si vede anche sulla riga attiva (fondo card e bordo, non fondo muted come la riga)', () => {
    expect(SRC).toContain('className="no-drag h-control-sm min-w-0 flex-1 rounded-control border border-input bg-card px-2 text-body outline-none"')
  })

  it('nessuna misura libera nel sorgente della barra: nessuna classe con le quadre', () => {
    // la guardia di DS6 non guarda le altezze, le misure e gli offset tra quadre
    // (solo le larghezze in px e le spaziature): qui non ne resta nessuna
    expect(STRINGS.flatMap((s) => /[\w-]+-\[[^\]]*\]/g.exec(s) ?? [])).toEqual([])
  })

  it('le testate di DS3 non sono state toccate: la riga dei 52 resta com’era, col bottone della barra a 12 px dai semafori', () => {
    expect(SRC).toContain('data-col-head="barra" className="drag-region flex h-col-head shrink-0 items-center gap-2 px-3" style={{ paddingLeft: SIDEBAR_HEAD_PAD }}')
    expect(SRC).toContain('data-testid="sidebar-toggle"')
    // l’anello del fuoco solo da tastiera: mai la variante focus: (focus-visible: no)
    expect(STRINGS.filter((s) => /(^|\s)focus:/.test(s)), 'mai focus:').toEqual([])
  })
})

describe('DS4 barra: le classi scritte esistono', () => {
  it('nel CSS compilato da Tailwind ogni classe del render della barra (larga e cassetto) ha la sua regola', async () => {
    // non sono utility: le classi del CSS a mano (la mascotte, i segni di stato) e quelle che lucide mette sulle sue icone;
    // `group` è un marcatore (non ha una regola sua) — e `group/tail` pure (la
    // cella della coda: fase barra-ritocchi, BR6)
    const custom = /^(?:bot(?:$|-)|hm-|side-|attention-sign$|scroll-thin$|drag-region$|no-drag$|lucide(?:$|-)|group$|group\/tail$|space-y-px$)/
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
    const css = await compileRenderer([...classes, 'space-y-px'])
    expect(deadClasses(css, classes)).toEqual([])
    // space-y-px (l'1 px fra le righe dell'elenco) c'è, ma il suo selettore
    // compilato comincia con :where( — deadClasses non lo trova, lo si cerca da sé
    expect(css).toMatch(/:where\(\.space-y-px > :not\(:last-child\)\)\s*\{[^}]*margin/)
  })
})
