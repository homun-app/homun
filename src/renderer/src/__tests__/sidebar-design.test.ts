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
const layoutRail = { sidebar: 'rail' as const, sidebarWidth: 76, panel: 'hidden' as const, panelWidth: 0 }

/**
 * La barra con una squadra che aspetta te (si apre da sola), la squadra
 * attiva con tre membri («Altri 1»), abbastanza bot da far comparire «Mostra
 * tutti (N)», una sezione e un archiviato: c'è ogni tipo di riga.
 */
function renderSidebar(layout: typeof layoutFull | typeof layoutRail, patch: Record<string, unknown> = {}): ReturnType<typeof parseHtml> {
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

  it('le voci fisse: alte 36 e FISSE (nessun respiro verticale), lo slot da 20 con l’icona di 16, il nome a 8 dallo slot, text-body, raggio dei controlli', () => {
    const tree = renderSidebar(layoutFull)
    for (const name of FIXED) {
      const rows = byText(tree, name)
      expect(rows.length, `la voce «${name}»`).toBe(1)
      const row = rows[0]!
      expect(has(row, 'h-row-nav'), `${name}: h-row-nav`).toBe(true)
      // l'altezza è la riga, non padding + testo: niente py-, pt-, pb-, min-h-
      expect(cls(row).filter((c) => /^(min-h|py|pt|pb)-/.test(c)), `${name}: respiro verticale`).toEqual([])
      for (const c of ['rounded-control', 'px-2', 'gap-2', 'text-body']) expect(has(row, c), `${name}: ${c}`).toBe(true)
      // lo slot: 20 per 20, che non si restringe; dentro l'icona di 16 —
      // fase barra-ritocchi (BR1): UNA misura per tutte le icone della barra (prima, R3, era 20)
      const slot = row.children[0]!
      expect(has(slot, 'size-5'), `${name}: lo slot`).toBe(true)
      expect(has(slot, 'shrink-0'), `${name}: lo slot non si restringe`).toBe(true)
      expect(has(svgIn(slot), 'size-4'), `${name}: l'icona`).toBe(true)
      // il nome: cede lui, e tronca
      const label = row.children[1]!
      expect(textOf(label)).toBe(name)
      expect(has(label, 'min-w-0') && has(label, 'flex-1') && has(label, 'truncate'), `${name}: il nome tronca`).toBe(true)
    }
  })

  it('il principale: la mascotte (16, fase barra-ritocchi BR1) sta nello slot da 20; il nome text-body 500 da attiva; «la tua chat» è un metadato', () => {
    const tree = renderSidebar(layoutFull)
    const row = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('la tua chat'))[0]!
    expect(has(row, 'h-row-nav')).toBe(true)
    const slot = row.children[0]!
    expect(has(slot, 'size-5')).toBe(true)
    expect(findAll(slot, (n) => (n.attrs.class ?? '').includes('bot-svg'))[0]!.attrs.width).toBe('16')
    const name = findAll(row, (n) => n.tag === 'span' && n.children.length === 0 && textOf(n) === 'Bot')[0]!
    // fase barra-ritocchi (BR1): il nome pesa 500 solo quando la riga è ATTIVA. Qui la squadra 2 è aperta (openGroupId: 2): il principale NON è attivo, e pesa come ogni altra riga
    expect(has(name, 'font-medium'), 'il principale non attivo: regolare').toBe(false)
    expect(has(name, 'font-semibold')).toBe(false)
    // attivo (nessuna squadra aperta): il fondo di oggi e 500
    const attiva = findAll(renderSidebar(layoutFull, { openGroupId: null }), (n) => n.tag === 'button' && textOf(n).includes('la tua chat'))[0]!
    expect(has(attiva, 'bg-muted'), 'la riga attiva: il fondo di oggi').toBe(true)
    expect(has(findAll(attiva, (n) => n.tag === 'span' && n.children.length === 0 && textOf(n) === 'Bot')[0]!, 'font-medium'), 'la riga attiva: 500').toBe(true)
    const meta = findAll(row, (n) => n.tag === 'span' && n.children.length === 0 && textOf(n) === 'la tua chat')[0]!
    for (const c of ['text-caption', 'text-muted-foreground', 'shrink-0']) expect(has(meta, c), `«la tua chat»: ${c}`).toBe(true)
  })

  it('bot, membri e squadre hanno la STESSA riga: 36, il segno nello slot da 20, il nome a 8 dallo slot, text-body', () => {
    const tree = renderSidebar(layoutFull)
    // i bot e i membri: il pallino del colore sta nello slot
    const dots = findAll(tree, (n) => n.attrs['data-testid'] === 'bot-dot-color')
    // Competitoor (membro), Anna, Bruno (membri), Extra 0…3 (i bot fuori squadra che si vedono), Newsletter
    expect(dots.length).toBeGreaterThanOrEqual(7)
    for (const dot of dots) {
      const slot = dot.parent!
      expect(has(slot, 'size-5')).toBe(true)
      const body = slot.parent!
      expect(body.tag, 'il corpo della riga è il bottone del nome').toBe('button')
      // fase barra-ritocchi (BR6): flex-auto — la base del corpo è il nome INTERO
      // (flex-1 sarebbe zero), e il corpo è alto quanto la riga
      for (const c of ['gap-2', 'text-body', 'min-w-0', 'flex-auto', 'h-row-nav']) expect(has(body, c), c).toBe(true)
      const names = findAll(body, (n) => n.tag === 'span' && n.children.length === 0 && has(n, 'truncate'))
      expect(names.length, 'il nome tronca').toBeGreaterThan(0)
      // il corpo e la coda stanno nella riga che va a capo, che sta nell'involucro (la riga da 36)
      const wrap = body.parent!
      expect(has(wrap, 'flex-wrap'), 'la riga che va a capo').toBe(true)
      const shell = wrap.parent!
      expect(has(shell, 'h-row-nav'), 'la riga è alta 36').toBe(true)
      expect(has(shell, 'rounded-control'), 'il fondo della riga ha il raggio dei controlli').toBe(true)
      expect(cls(shell).filter((c) => /^(min-h|py|pt|pb)-/.test(c))).toEqual([])
    }
    // la squadra: il robottino di 20 nello stesso slot, nella stessa riga
    // (il nome esatto: side-robot, non side-robot-dots né side-robot-dot)
    for (const robot of findAll(tree, (n) => has(n, 'side-robot'))) {
      const slot = robot.parent!
      expect(has(slot, 'size-5')).toBe(true)
      expect(has(slot.parent!, 'h-row-nav'), 'il corpo della squadra è alto quanto la riga').toBe(true)
      expect(hasAncestor(slot, (a) => has(a, 'h-row-nav') && has(a, 'rounded-control')), 'e sta nella riga da 36').toBe(true)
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

  it('il segno di stato non si restringe e non porta testo (il nome accessibile resta il suo)', () => {
    const tree = renderSidebar(layoutFull)
    // Competitoor aspetta te: a destra il segno, non il tempo
    const row = rowOf(tree, 'Competitoor')
    expect(textOf(row)).toBe('Competitoor')
    const signs = findAll(row, (n) => has(n, 'side-sign'))
    expect(signs.length).toBe(1)
    expect(has(signs[0]!, 'shrink-0')).toBe(true)
    expect(signs[0]!.attrs.role).toBe('img')
    expect(signs[0]!.attrs['aria-label']).toBe('aspetta te')
  })
})

/** Le foglie col testo di un tempo («4m», «adesso», «mai»…): non il contenitore, che riunisce tempo e nome. */
const timeLeaves = (tree: ReturnType<typeof parseHtml>): HtmlNode[] =>
  findAll(tree, (n) => n.tag === 'span' && n.children.length === 0 && /^(adesso|mai|\d+[mhg])$/.test(textOf(n)))
/** Le frecce che aprono e chiudono i membri di una squadra. */
const chevronsOf = (tree: ReturnType<typeof parseHtml>): HtmlNode[] =>
  findAll(tree, (n) => n.tag === 'button' && /^((Apri|Chiudi) i membri di )/.test(n.attrs['aria-label'] ?? ''))

describe('DS4 barra: nelle righe il NOME vince sul tempo (visto dal vivo: «Weeken…» accanto a «adesso» intero)', () => {
  /*
   * I CONTI, sulla riga di squadra in una barra da 264 px (quella di default):
   *   248 dentro l'elenco (px-2), 232 dentro la riga (px-2), 44 per lo slot
   *   da 32 e i 12 che lo separano dal nome, 52 per «›» e «⋯» (due caselle da
   *   16, 16 in mezzo, 4 dal nome). Alla riga del nome restano 136 px.
   * «Weekend Torino» a 14 px ne misura circa 103: ci sta intero. «adesso»
   * (circa 40, più 8 di respiro) no: sparisce, e torna sopra i 279 px di
   * barra. A 220 px (il minimo) ne restano 92: tronca il nome — ma il tempo
   * se n'è già andato. Prima i due bottoni occupavano 72 px e il tempo era
   * fisso: al nome restavano 64, e usciva «Weeken…».
   */
  it('il tempo non si tronca mai: o c’è intero o sparisce — sta nella coda, voce di una riga che VA A CAPO e ne mostra una sola', () => {
    const tree = renderSidebar(layoutFull)
    const times = timeLeaves(tree)
    expect(times.length).toBeGreaterThanOrEqual(3)
    for (const t of times) {
      expect(has(t, 'shrink-0'), `«${textOf(t)}» non si restringe`).toBe(true)
      expect(has(t, 'truncate'), `«${textOf(t)}» non si tronca: un tempo a metà («ad…») non si legge`).toBe(false)
      // fase barra-ritocchi (BR6): il tempo sta nella CODA, fuori dal bottone del
      // nome (nella coda c'è anche il «⋯», un bottone: non sta dentro un bottone).
      // La coda è l'ultima voce della riga che va a capo: è lei a passare sotto…
      const wrap = ancestorOf(t, (a) => has(a, 'flex-wrap'))!
      // …e la riga sotto non si vede: la riga che va a capo TAGLIA (clip, non
      // hidden: non è un contenitore che scorre) ed è alta una riga da 36 più il
      // respiro dell'anello del fuoco
      expect(has(wrap, 'overflow-clip'), 'la riga che va a capo taglia').toBe(true)
      expect(has(wrap, 'overflow-hidden')).toBe(false)
      expect(has(wrap, 'h-11')).toBe(true)
      for (const c of ['min-w-0', 'flex-1', 'items-center', 'pt-1']) expect(has(wrap, c), `la riga che va a capo: ${c}`).toBe(true)
      const tail = wrap.children[wrap.children.length - 1]!
      expect(has(tail, 'shrink-0'), 'la coda non si restringe').toBe(true)
      expect(hasAncestor(t, (a) => a === tail), 'il tempo sta nella coda').toBe(true)
      expect(has(wrap.parent!, 'h-row-nav'), 'il tutto sta nella riga da 36').toBe(true)
    }
  })

  it('davanti al tempo c’è ciò che deve restare — il nome, e il conteggio che gli sta attaccato — misurato a larghezza PIENA quando si decide se il tempo ci sta', () => {
    const tree = renderSidebar(layoutFull)
    for (const t of timeLeaves(tree)) {
      const wrap = ancestorOf(t, (a) => has(a, 'flex-wrap'))!
      expect(wrap.children.length, 'nella riga che va a capo: ciò che resta, poi la coda').toBeGreaterThanOrEqual(2)
      const body = wrap.children[0]!
      // flex-auto, non flex-1: la base è il CONTENUTO, non zero. Con base zero
      // la riga crederebbe di avere tutto lo spazio libero, il tempo ci
      // «starebbe» sempre, e a cedere sarebbe il nome
      expect(body.tag, 'ciò che resta è il bottone del nome').toBe('button')
      expect(has(body, 'flex-auto'), 'la base di ciò che resta è la larghezza vera del nome').toBe(true)
      expect(has(body, 'min-w-0'), '…ma può stringersi: tronca').toBe(true)
      const name = findAll(body, (n) => n.tag === 'span' && n.children.length === 0 && has(n, 'truncate'))[0]!
      expect(has(name, 'min-w-0') && has(name, 'flex-1') && has(name, 'truncate'), 'il nome è ciò che tronca').toBe(true)
      expect(/^(adesso|mai|\d+[mhg])$/.test(textOf(name)), 'prima viene il nome, non il tempo').toBe(false)
      // il tempo è l'ULTIMO: la coda è l'ultima voce della riga — è lei a passare sotto
      const last = wrap.children[wrap.children.length - 1]!
      expect(hasAncestor(t, (a) => a === last), 'la coda è l’ultima voce della riga che va a capo').toBe(true)
    }
  })

  it('il conteggio di chi aspetta («1») sta con il nome, non col tempo: sparisce il tempo, non lui', () => {
    const tree = renderSidebar(layoutFull)
    const count = findAll(tree, (n) => n.tag === 'span' && n.children.length === 0 && textOf(n) === '1' && n.attrs['aria-label'] === '1 ti aspettano')[0]!
    const head = count.parent!
    expect(has(head, 'flex-auto'), 'il conteggio sta in ciò che resta').toBe(true)
    // nel bottone del nome, non nella coda che passa sotto
    const body = ancestorOf(count, (a) => a.tag === 'button')!
    expect(has(body, 'flex-auto'), 'il conteggio sta nel bottone del nome').toBe(true)
    expect(hasAncestor(count, (a) => has(a, 'group/tail')), 'non sta nella coda').toBe(false)
    const wrap = body.parent!
    expect(timeLeaves(wrap).length, 'e il tempo è nella riga, nella coda dopo').toBe(1)
    expect(timeLeaves(body).length, 'fuori dal bottone del nome').toBe(0)
  })

  it('il segno di stato non sparisce mai: sta nel bottone del nome, FUORI dalla coda che passa sotto', () => {
    const tree = renderSidebar(layoutFull)
    // Competitoor aspetta te: il suo segno è un segnale, non un metadato
    const row = rowOf(tree, 'Competitoor')
    const sign = findAll(row, (n) => has(n, 'side-sign'))[0]!
    expect(hasAncestor(sign, (a) => has(a, 'group/tail')), 'mai nella coda').toBe(false)
    expect(has(ancestorOf(sign, (a) => a.tag === 'button')!, 'flex-auto'), 'sta nel bottone del nome, che resta in riga').toBe(true)
    expect(has(sign, 'shrink-0')).toBe(true)
  })

  it('i bottoni dentro le righe («›», «⋯»): bersaglio da 32, e OCCUPANO 32 — niente più margini negativi (fase barra-ritocchi, BR6)', () => {
    const tree = renderSidebar(layoutFull)
    const mores = findAll(tree, (n) => n.attrs['data-testid'] === 'row-more')
    const chevrons = chevronsOf(tree)
    expect(mores.length).toBeGreaterThan(2)
    expect(chevrons.length).toBe(2)
    for (const b of [...mores, ...chevrons]) {
      expect(has(b, 'size-control-sm'), 'il bersaglio resta 32 per 32').toBe(true)
      // prima occupavano 16 e ne disegnavano 32: il cerchio sporgeva di 4 sul tempo
      expect(cls(b).filter((c) => /^-m[xy]?-/.test(c)), 'nessun margine negativo').toEqual([])
      expect(has(svgIn(b), 'size-4')).toBe(true)
    }
    // BR2: accanto a «Team» non c'è più il «+» (il suo bottone da 32 era l'unico a scomparire)
    expect(findAll(tree, (n) => n.tag === 'button' && n.attrs['aria-label'] === 'Nuovo bot')).toEqual([])
    // la testata di DS3 non si tocca: le sue icone restano com'erano, senza margini
    const head = findAll(tree, (n) => n.attrs['data-col-head'] === 'barra')[0]!
    for (const b of findAll(head, (n) => n.tag === 'button')) expect(cls(b).filter((c) => /^-m[xy]?-/.test(c)), 'le icone della testata').toEqual([])
  })

  it('i due bottoni vicini della squadra («›» e «⋯») NON si sovrappongono: la freccia e la cella del «⋯» nella stessa coda, 4 px in mezzo', () => {
    const tree = renderSidebar(layoutFull)
    const moresOf = (tail: HtmlNode): HtmlNode[] => findAll(tail, (n) => n.attrs['data-testid'] === 'row-more')
    for (const chevron of chevronsOf(tree)) {
      // la coda: l'antenato di «›» e «⋯» che tiene la cella (group/tail) e la freccia
      const tail = ancestorOf(chevron, (a) => has(a, 'shrink-0') && has(a, 'items-center') && moresOf(a).length === 1)!
      for (const c of ['flex', 'shrink-0', 'items-center', 'gap-1']) expect(has(tail, c), `la coda: ${c}`).toBe(true)
      expect(has(chevron, 'size-control-sm'), 'la «›» occupa 32').toBe(true)
      // due cerchi da 32 con 4 in mezzo: non si toccano, e restano cliccabili per interi
      expect(moresOf(tail).length, 'il «⋯» della stessa riga').toBe(1)
      expect(has(moresOf(tail)[0]!, 'size-control-sm')).toBe(true)
      expect(hasAncestor(tail, (a) => has(a, 'h-row-nav')), 'la coda sta nella riga da 36').toBe(true)
    }
    // le righe col solo «⋯» (bot e membri) hanno la stessa coda
    for (const m of findAll(tree, (n) => n.attrs['data-testid'] === 'row-more')) {
      expect(hasAncestor(m, (a) => has(a, 'gap-1') && has(a, 'shrink-0') && has(a, 'items-center')), 'il «⋯» sta nella coda').toBe(true)
    }
  })

  it('nulla sporge dalla propria casella, e l’unica cosa che taglia è la riga che va a capo: l’elenco no, la riga no', () => {
    const tree = renderSidebar(layoutFull)
    const nav = findAll(tree, (n) => n.tag === 'nav')[0]!
    expect(has(nav, 'overflow-hidden'), 'l’elenco scorre in verticale e non taglia in orizzontale').toBe(false)
    // con i bottoni che occupano i loro 32 non c'è più niente da lasciar sporgere
    for (const b of findAll(tree, (n) => n.tag === 'button' && hasAncestor(n, (a) => has(a, 'h-row-nav')))) {
      expect(cls(b).filter((c) => /^-m[xy]?-/.test(c)), 'nessun bottone della riga sporge').toEqual([])
    }
    const clipped = findAll(tree, (n) => (has(n, 'overflow-hidden') || has(n, 'overflow-clip')) && !has(n, 'h-5'))
    // fuori dalla riga del nome del principale (alta una riga: h-5) taglia solo
    // la riga che va a capo delle righe col menu (ciò che passa sotto non si vede)
    expect(clipped.length).toBeGreaterThan(0)
    for (const c of clipped) expect(has(c, 'flex-wrap'), 'taglia solo chi va a capo: ' + (c.attrs.class ?? '')).toBe(true)
  })
})

describe('DS4 barra: i titoli di gruppo', () => {
  // fase barra-ritocchi (BR2, BR3): il titolo di gruppo è un BOTTONE del catalogo
  // (ghost, sm) che chiude e riapre la sezione; accanto a «Team» non c'è più il «+»
  const titleButton = (tree: ReturnType<typeof parseHtml>, testid: string): { button: HtmlNode; block: HtmlNode } => {
    const button = findAll(tree, (n) => n.attrs['data-testid'] === testid)[0]!
    return { button, block: button.parent! }
  }

  it('«Team», «Bot» e le sezioni: text-caption grigio 500 su una riga da 32, 16 sopra e 4 sotto', () => {
    const tree = renderSidebar(layoutFull)
    for (const [testid, title] of [['sidebar-section-teams', 'Team'], ['sidebar-section-bots', 'Bot'], ['sidebar-section', 'Editoria']] as const) {
      const { button, block } = titleButton(tree, testid)
      expect(textOf(button), testid).toBe(title)
      for (const c of ['text-caption', 'font-medium', 'text-muted-foreground', 'h-control-sm']) expect(has(button, c), `${title}: ${c}`).toBe(true)
      // la riga è 32 anche senza l'azione, così ogni titolo sta alla stessa distanza dalle righe
      expect(has(block, 'mt-block'), `${title}: 16 sopra`).toBe(true)
      expect(has(block, 'mb-1'), `${title}: 4 sotto`).toBe(true)
      // in orizzontale la FRECCIA comincia dove cominciano le ICONE delle righe (pl-4: 16 dentro l'elenco)
      expect(has(button, 'pl-4'), `${title}: sul filo delle icone`).toBe(true)
      expect(has(svgIn(button), 'size-4'), `${title}: la freccia di 16`).toBe(true)
    }
  })

  it('accanto a «Team» non c’è più il «+» (BR2): accanto al titolo c’è solo il «…» del menu della sezione', () => {
    const tree = renderSidebar(layoutFull)
    const { button, block } = titleButton(tree, 'sidebar-section-teams')
    const bottoni = findAll(block, (n) => n.tag === 'button')
    // fase barra-ordine (BO2): accanto al titolo c'è SOLO il «…» del menu della
    // sezione — il Bottone del catalogo (ghost, sm, sola icona), invisibile a riposo
    expect(bottoni).toHaveLength(2)
    expect(bottoni[0]).toBe(button)
    expect(bottoni[1]!.attrs['data-testid']).toBe('section-more')
    expect(bottoni[1]!.attrs['data-slot']).toBe('button')
    for (const c of ['opacity-0', 'group-hover:opacity-100', 'h-control-sm', 'w-control-sm', 'rounded-full']) expect(has(bottoni[1]!, c), `il «…»: ${c}`).toBe(true)
    expect(findAll(tree, (n) => n.tag === 'button' && n.attrs['aria-label'] === 'Nuovo bot')).toEqual([])
  })

  it('«Archiviati» in fondo è un titolo di gruppo anche lui (caption grigio 500, riga da 32, con la freccia di 16)', () => {
    const tree = renderSidebar(layoutFull)
    const toggle = findAll(tree, (n) => n.attrs['data-testid'] === 'archived-section')[0]!
    for (const c of ['h-control-sm', 'text-caption', 'font-medium', 'text-muted-foreground']) expect(has(toggle, c), c).toBe(true)
    expect(has(svgIn(toggle), 'size-4')).toBe(true)
    expect(has(toggle, 'pl-4'), 'la freccia sul filo delle icone, come il testo di «Team»').toBe(true)
    expect(has(toggle.parent!, 'mt-block')).toBe(true)
  })

  it('le righe di «Archiviati» aperto: 36 come ogni voce della barra, col «Ripristina» che è un bottone da 32', () => {
    const tree = renderSidebar(layoutFull, { sidebarArchivedOpen: true })
    const restores = findAll(tree, (n) => n.attrs['data-testid']?.startsWith('archived-restore-'))
    expect(restores).toHaveLength(2)
    for (const r of restores) {
      expect(has(r, 'h-control-sm'), 'Ripristina').toBe(true)
      expect(has(r, 'rounded-control')).toBe(true)
      expect(has(r, 'text-body')).toBe(true)
      expect(has(r.parent!, 'h-row-nav'), 'la riga dell’archiviato è alta come le voci della barra').toBe(true)
      // il nome dell'archiviato comincia dove comincia il testo di «Archiviati»: 8 (elenco) + 32 (rientro) + 8 (respiro) = 48
      expect(has(r.parent!.parent!, 'pl-8'), 'le righe rientrate sotto il testo del titolo').toBe(true)
    }
  })
})

describe('DS4 barra: le righe di solo testo e le azioni in riga', () => {
  it('«Mostra tutti (N)» e «Altri N»: alte 36, col testo dove partono i nomi (lo slot c’è, vuoto)', () => {
    const tree = renderSidebar(layoutFull)
    const mostra = findAll(tree, (n) => n.tag === 'button' && /^Mostra tutti \(\d+\)$/.test(textOf(n)))[0]!
    expect(has(mostra, 'h-row-nav')).toBe(true)
    expect(has(mostra, 'text-body')).toBe(true)
    expect(has(mostra, 'size-5'), 'una riga di solo testo non ha lo slot da 20: è alta come le altre').toBe(false)
    const slot = mostra.children[0]!
    expect(has(slot, 'size-5') && slot.children.length === 0, 'lo slot vuoto: il testo parte a 36 dal bordo, come i nomi').toBe(true)
    expect(has(mostra.children[1]!, 'truncate')).toBe(true)
    const altri = findAll(tree, (n) => n.tag === 'button' && textOf(n) === 'Altri 1')[0]!
    expect(has(altri, 'h-row-nav')).toBe(true)
    expect(altri.children[0]!.children).toHaveLength(0)
  })

  it('il token della voce della barra: --spacing-row-nav 36 px, e h-row-nav la usa (R3)', async () => {
    const { compileRenderer } = await import('./tailwind-compile')
    const css = await compileRenderer(['h-row-nav'])
    expect(css).toMatch(/--spacing-row-nav:\s*36px/)
    expect(css).toMatch(/\.h-row-nav\s*\{[^}]*height:\s*var\(--spacing-row-nav\)/)
  })

  it('la freccia della squadra e il «⋯»: bottoni tondi da 32 (le icone di 16), come i controlli di DS1', () => {
    const tree = renderSidebar(layoutFull)
    const mores = findAll(tree, (n) => n.attrs['data-testid'] === 'row-more')
    expect(mores.length).toBeGreaterThan(0)
    for (const m of mores) {
      for (const c of ['size-control-sm', 'rounded-full']) expect(has(m, c), `row-more: ${c}`).toBe(true)
      expect(has(svgIn(m), 'size-4')).toBe(true)
    }
    // la freccia apre/chiude i membri: entrambe le squadre sono aperte, quindi «Chiudi i membri di …»
    const chevrons = findAll(tree, (n) => n.tag === 'button' && (n.attrs['aria-label'] ?? '').startsWith('Chiudi i membri di'))
    expect(chevrons.map((c) => c.attrs['aria-label'])).toEqual(['Chiudi i membri di Fatture marzo', 'Chiudi i membri di Gara Lecco'])
    for (const c of chevrons) {
      expect(has(c, 'size-control-sm'), 'la freccia').toBe(true)
      expect(has(c, 'rounded-full')).toBe(true)
      expect(has(svgIn(c), 'size-4')).toBe(true)
    }
  })

  it('l’avviso «Eliminato · Annulla»: una riga da 36 col bottone da 32, a 80 px dal fondo (64 del blocco dell’account in larga + 16: non lo copre, in larga e in rotaia)', () => {
    const undo = { kind: 'bot', id: 'd1', name: 'Andato', expiresAt: Date.now() + 10_000 }
    for (const layout of [layoutFull, layoutRail]) {
      const tree = renderSidebar(layout, { removedUndo: undo })
      const pill = findAll(tree, (n) => n.attrs['data-testid'] === 'removed-undo')[0]!
      expect(has(pill, 'h-control'), 'l’avviso').toBe(true)
      // 80 = 64 + 16: la scala delle spaziature finisce a 16, e 20 non c'è
      expect(has(pill, 'bottom-16') && has(pill, 'mb-4'), 'sopra il blocco in fondo: 64 + 16').toBe(true)
      expect(cls(pill).filter((c) => /^bottom-\d/.test(c)), 'nessun altro offset dal fondo').toEqual(['bottom-16'])
      const annulla = findAll(pill, (n) => n.tag === 'button')[0]!
      expect(textOf(annulla)).toBe('Annulla')
      expect(has(annulla, 'h-control-sm')).toBe(true)
    }
  })

  it('in rotaia l’avviso non sta nella barra (76 px: non ci starebbe il solo «Annulla»): è largo come la ricerca sospesa; in larga va da un margine all’altro', () => {
    const undo = { kind: 'bot', id: 'd1', name: 'Andato', expiresAt: Date.now() + 10_000 }
    const pillOf = (layout: typeof layoutFull | typeof layoutRail) => findAll(renderSidebar(layout, { removedUndo: undo }), (n) => n.attrs['data-testid'] === 'removed-undo')[0]!
    expect(has(pillOf(layoutFull), 'right-2'), 'in larga: da un margine all’altro').toBe(true)
    const rail = pillOf(layoutRail)
    expect(has(rail, 'w-60'), 'in rotaia: 240, come la ricerca sospesa').toBe(true)
    expect(has(rail, 'right-2'), 'in rotaia non si chiude sul margine destro').toBe(false)
    // la ricerca sospesa della rotaia: la stessa larghezza
    expect(SRC).toContain('<div className="absolute left-2 top-16 z-30 w-60">')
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
    // UNA riga di nome (text-body 500, tronca), e nessuna seconda riga
    const lines = findAll(button, (n) => n.tag === 'span' && has(n, 'truncate'))
    expect(lines.length, 'una riga sola').toBe(1)
    expect(has(lines[0]!, 'font-medium')).toBe(true)
    expect(has(lines[0]!, 'text-caption'), 'il nome non è un metadato').toBe(false)
    for (const vietato of ['ollama', 'nessun modello', 'nessun bot']) expect(textOf(button), vietato).not.toContain(vietato)
  })

  it('rotaia: la riga dell’account è alta 52 come la testata (prima 60), e il bottone è da 32', () => {
    const { button, row } = accountButton(renderSidebar(layoutRail))
    expect(has(row, 'h-col-head')).toBe(true)
    for (const c of ['size-control-sm', 'rounded-full']) expect(has(button, c), c).toBe(true)
    expect(textOf(button), 'il cerchio con la sola iniziale (vuota finché il nome non arriva)').toBe('·')
  })
})

describe('DS4 barra: la rotaia', () => {
  it('le voci fisse sono icone di 16 in bottoni da 32', () => {
    const tree = renderSidebar(layoutRail)
    const labels = ['Crea', 'Plugin', 'Attività', 'Libreria', 'Cerca']
    const voices = findAll(tree, (n) => n.tag === 'button' && (labels.includes(n.attrs['aria-label'] ?? '') || n.attrs['data-testid'] === 'rail-approvals'))
    expect(voices.map((v) => v.attrs['aria-label'])).toEqual(['Crea', 'Da approvare', 'Plugin', 'Attività', 'Libreria', 'Cerca'])
    for (const v of voices) {
      for (const c of ['size-control-sm', 'rounded-full', 'shrink-0']) expect(has(v, c), `${v.attrs['aria-label']}: ${c}`).toBe(true)
      expect(has(svgIn(v), 'size-4'), `${v.attrs['aria-label']}: l'icona`).toBe(true)
    }
  })

  it('il cerchio del bot resta di 22 (con la lettera a text-caption) dentro un bottone da 32: stessa zona di clic per ogni voce', () => {
    const tree = renderSidebar(layoutRail)
    const circles = findAll(tree, (n) => n.attrs['data-testid'] === 'rail-bot-circle')
    // il principale, Competitoor (in squadra), Anna, Bruno, Carlo, Extra 0…3, Newsletter
    expect(circles.length).toBeGreaterThanOrEqual(9)
    for (const circle of circles) {
      expect(circle.attrs['data-size'], 'il diametro, per le sonde').toBe('22')
      expect(has(circle, 'text-caption')).toBe(true)
      expect((circle.attrs.style ?? '').includes('22'), 'il diametro è scritto nello stile, non in una classe libera').toBe(true)
      expect(has(circle, 'font-semibold')).toBe(true)
      const button = circle.parent!.parent!
      expect(button.tag).toBe('button')
      for (const c of ['size-control-sm', 'rounded-full']) expect(has(button, c), c).toBe(true)
    }
  })
})

describe('DS4 barra: quel che il render statico non apre si legge nel sorgente', () => {
  it('il campo di ricerca (larga e sospesa in rotaia): usa Input del catalogo (h-control, rounded-control, text-body, px-3)', () => {
    const fields = [...SRC.matchAll(/<Input\b[\s\S]{0,500}?placeholder=\{t`Cerca bot e team`\}/g)]
    expect(fields.length, 'due campi: la barra larga e quello sospeso della rotaia').toBe(2)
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
    expect(SRC).toContain('data-col-head="barra" className="drag-region h-col-head shrink-0" aria-hidden="true"')
    expect(SRC).toContain('data-testid="sidebar-toggle"')
    // l’anello del fuoco solo da tastiera: mai la variante focus: (focus-visible: no)
    expect(STRINGS.filter((s) => /(^|\s)focus:/.test(s)), 'mai focus:').toEqual([])
  })
})

describe('DS4 barra: le classi scritte esistono', () => {
  it('nel CSS compilato da Tailwind ogni classe del render della barra (larga e rotaia) ha la sua regola', async () => {
    // non sono utility: le classi del CSS a mano (la mascotte, i segni di stato) e quelle che lucide mette sulle sue icone;
    // `group` è un marcatore (non ha una regola sua) — e `group/tail` pure (la
    // cella della coda: fase barra-ritocchi, BR6)
    const custom = /^(?:bot(?:$|-)|hm-|side-|rail-sign$|scroll-thin$|drag-region$|no-drag$|lucide(?:$|-)|group$|group\/tail$|space-y-px$)/
    const classes = new Set<string>()
    for (const layout of [layoutFull, layoutRail]) {
      for (const n of findAll(renderSidebar(layout, { removedUndo: { kind: 'bot', id: 'd1', name: 'Andato', expiresAt: Date.now() + 10_000 }, sidebarArchivedOpen: true }), () => true)) {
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
