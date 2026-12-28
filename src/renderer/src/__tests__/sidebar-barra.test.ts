// R1+R2 (fase barra-sobria): la barra laterale per molti progetti — tavola 6.
// Test PURI del modello (ordine, taglio a 4, aggregato squadra, aperture,
// tempi) e test di RENDER della barra larga e della rotaia. La tavola:
// testo e pochi segni; niente anteprima sotto il nome (va nel suggerimento);
// il robottino 16 px solo per le squadre, il pallino per i bot e i membri;
// si aprono da sole solo la squadra attiva o quella che aspetta te.
import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { i18n } from '@lingui/core'
import {
  buildSidebarModel, orderRows, cutRows, memberCut,
  rowStateOf, teamRowState, type SidebarTeam
} from '../sidebar-utils'
import type { BotState } from '../bot/bot-state'
import { renderHtml, setStoreStateForRender, parseHtml, findAll, textOf, accessibleName, type HtmlNode } from './render-helper'
import { itCatalogEntries } from './po-helper'
import type { Agent, GroupInfo } from '../../../shared/types'

vi.mock('../components/ui/dialog', () => ({} as never))
vi.mock('../components/ui/dropdown-menu', () => ({ DropdownMenu: () => null, DropdownMenuTrigger: () => null, DropdownMenuContent: () => null, DropdownMenuItem: () => null, DropdownMenuSeparator: () => null, DropdownMenuSub: () => null, DropdownMenuSubTrigger: () => null, DropdownMenuSubContent: () => null, DropdownMenuRadioGroup: () => null, DropdownMenuRadioItem: () => null }))

i18n.load('it', itCatalogEntries())
i18n.activate('it')

const { Sidebar } = await import('../components/Sidebar')
const { useStore } = await import('../store')

const agent = (id: string, name: string, over: Partial<Agent> = {}): Agent => ({
  id, name, description: '', providerId: null, model: null, status: 'idle', unread: 0,
  createdAt: 1, createdBy: null, section: null, parentId: null, avatar: null, ...over
})
const group = (id: number, name: string, members: GroupInfo['members'] = [], coordinatorId: string | null = null, lastMessageAt: number | null = null): GroupInfo => ({
  id, name, description: '', createdBy: 'u', coordinatorId, members, createdAt: 1, lastMessageAt, autonomy: 'box'
})
const resolve = (d: { id: string }): string => i18n.t(d as never)

// ---- R1: il modello puro ----

describe('R1: rowStateOf — gli stati presi dalla mascotte', () => {
  it('thinking/speaking/listening → lavora; waiting → aspetta te; happy → finito; idle → fermo', () => {
    expect(rowStateOf('thinking')).toBe('lavora')
    expect(rowStateOf('speaking')).toBe('lavora')
    expect(rowStateOf('listening')).toBe('lavora')
    expect(rowStateOf('waiting')).toBe('aspetta-te')
    expect(rowStateOf('happy')).toBe('finito')
    expect(rowStateOf('idle')).toBe('fermo')
  })
  it('un figlio fermo su una card segna aspetta te anche a stato fermo (AH2)', () => {
    expect(rowStateOf('idle', true)).toBe('aspetta-te')
    expect(rowStateOf('idle', false)).toBe('fermo')
  })
  it('una risposta da leggere (unread) segna finito a stato fermo, senza battere lavora o aspetta te (A2.3)', () => {
    expect(rowStateOf('idle', false, true)).toBe('finito')
    expect(rowStateOf('thinking', false, true)).toBe('lavora')
    expect(rowStateOf('waiting', false, true)).toBe('aspetta-te')
  })
})

describe('R1: teamRowState — lo stato aggregato della squadra', () => {
  it('aspetta te vince su tutto; poi lavora; poi finito; altrimenti fermo', () => {
    expect(teamRowState(['idle', 'waiting', 'thinking'])).toBe('aspetta-te')
    expect(teamRowState(['idle', 'thinking', 'happy'])).toBe('lavora')
    expect(teamRowState(['idle', 'happy'])).toBe('finito')
    expect(teamRowState(['idle', 'idle'])).toBe('fermo')
    expect(teamRowState([])).toBe('fermo')
  })
})

describe('R1: buildSidebarModel con stati e tempi (le righe col pallino)', () => {
  const agents = [agent('m', 'Main'), agent('w', 'Aspetta', { status: 'paused-for-approval' }), agent('z', 'Zitto')]
  const opts = { states: { m: 'idle', w: 'waiting', z: 'idle' } as Record<string, BotState>, lastSendAt: { w: 500, z: 900 } }
  it('i bot singoli portano waiting, state e lastAt (lastSendAt, o createdAt)', () => {
    const mdl = buildSidebarModel(agents, [], 'm', '', new Set(), opts)
    const w = mdl.bots.find((b) => b.agent.id === 'w')!
    const z = mdl.bots.find((b) => b.agent.id === 'z')!
    expect(w.waiting).toBe(true)
    expect(w.state).toBe('waiting')
    expect(w.lastAt).toBe(500)
    expect(z.lastAt).toBe(900)
  })
  it('senza opzioni niente esplode: state idle e lastAt dal createdAt', () => {
    const mdl = buildSidebarModel(agents, [], 'm')
    expect(mdl.bots.find((b) => b.agent.id === 'z')!.lastAt).toBe(1)
    expect(mdl.bots.find((b) => b.agent.id === 'z')!.state).toBe('idle')
  })
  it('la squadra porta lo stato aggregato (coordinatore + membri)', () => {
    const team = [agent('c', 'Capo'), agent('w', 'Aspetta', { status: 'paused-for-approval' }), agent('l', 'Lavora')]
    const groups = [group(1, 'Weekend', [
      { agentId: 'c', name: 'Capo', coordinator: true },
      { agentId: 'w', name: 'Aspetta', coordinator: false },
      { agentId: 'l', name: 'Lavora', coordinator: false }
    ], 'c', 10)]
    const mdl = buildSidebarModel(team, groups, 'c', '', new Set(), { states: { c: 'idle', w: 'waiting', l: 'thinking' } })
    expect(mdl.teams[0]!.state).toBe('aspetta-te')
  })
})

describe('R1: l\'ordine dentro ogni sezione — prima chi aspetta te, poi ultima attività', () => {
  it('le righe in attesa salgono; le altre per lastAt decrescente (null in fondo)', () => {
    const rows = [
      { id: 'a', name: 'a', waiting: false, works: false, lastAt: 100 },
      { id: 'b', name: 'b', waiting: true, works: false, lastAt: 5 },
      { id: 'c', name: 'c', waiting: false, works: false, lastAt: 300 },
      { id: 'd', name: 'd', waiting: false, works: false, lastAt: null },
      { id: 'e', name: 'e', waiting: true, works: false, lastAt: 900 }
    ]
    // tra due in attesa vince l'ultima attività: e (900) prima di b (5)
    expect(orderRows(rows).map((r) => r.id)).toEqual(['e', 'b', 'c', 'a', 'd'])
  })
})

// ---- M4 (fase beta12-correzioni): chi lavora ADESSO conta come attività ----

describe('M4: chi lavora adesso sta subito dopo chi aspetta te', () => {
  it('un bot che lavora (thinking/speaking/listening) con attività VECCHIA sta sopra un bot fermo più recente', () => {
    const rows = [
      { id: 'recente', name: 'recente', waiting: false, works: false, lastAt: 900 },
      { id: 'lavora', name: 'lavora', waiting: false, works: true, lastAt: 5 }
    ]
    expect(orderRows(rows).map((r) => r.id)).toEqual(['lavora', 'recente'])
  })

  it('chi aspetta te resta PRIMA di chi lavora; tra chi lavora vince l\'ultima attività', () => {
    const rows = [
      { id: 'lavora-vecchio', name: 'lavora-vecchio', waiting: false, works: true, lastAt: 5 },
      { id: 'aspetta', name: 'aspetta', waiting: true, works: false, lastAt: 1 },
      { id: 'lavora-nuovo', name: 'lavora-nuovo', waiting: false, works: true, lastAt: 800 }
    ]
    expect(orderRows(rows).map((r) => r.id)).toEqual(['aspetta', 'lavora-nuovo', 'lavora-vecchio'])
  })

  it('buildSidebarModel: il bot in thinking con lastSendAt vecchio viene per primo tra i singoli', () => {
    const agents = [agent('m', 'Main'), agent('ricerche', 'Ricerche'), agent('chiacchiere', 'Chiacchiere')]
    const mdl = buildSidebarModel(agents, [], 'm', '', new Set(), {
      states: { m: 'idle', ricerche: 'thinking', chiacchiere: 'idle' },
      lastSendAt: { ricerche: 5, chiacchiere: 900 }
    })
    expect(orderRows(mdl.bots).map((b) => b.agent.id)).toEqual(['ricerche', 'chiacchiere'])
    // e la riga dichiara works per la barra
    expect(mdl.bots.find((b) => b.agent.id === 'ricerche')!.works).toBe(true)
  })
})

describe('il taglio a 5 con «Altri N»', () => {
  const mk = (n: number) => Array.from({ length: n }, (_, i) => ({ id: String(i), waiting: false, lastAt: i }))
  it('più di 5 righe: se ne vedono 5, hidden dice quante mancano', () => {
    const cut = cutRows(mk(14), false)
    expect(cut.visible).toHaveLength(5)
    expect(cut.hidden).toHaveLength(9)
  })
  it('la riga aperta si vede anche se è più in basso, e non si conta fra le nascoste', () => {
    const cut = cutRows(mk(14), false, (r) => r.id === '9')
    expect(cut.visible.map((r) => r.id)).toEqual(['0', '1', '2', '3', '4', '9'])
    expect(cut.hidden).toHaveLength(8)
    expect(cutRows(mk(14), false, (r) => r.id === '2').visible).toHaveLength(5)
  })
  it('espanso si vedono tutte; 5 o meno non si taglia niente', () => {
    expect(cutRows(mk(14), true).visible).toHaveLength(14)
    expect(cutRows(mk(3), false).hidden).toHaveLength(0)
    expect(cutRows(mk(5), false).hidden).toHaveLength(0)
  })
})

describe('i membri della squadra — la stessa regola dei cinque', () => {
  const mk = (n: number) => Array.from({ length: n }, (_, i) => ({ id: String(i) }))
  it('7 membri: 5 visibili, 2 nascosti; espanso tutti', () => {
    expect(memberCut(mk(7), false).visible).toHaveLength(5)
    expect(memberCut(mk(7), false).hidden).toBe(2)
    expect(memberCut(mk(7), true).visible).toHaveLength(7)
  })
  it('5 o meno: niente da espandere', () => {
    expect(memberCut(mk(5), false).hidden).toBe(0)
  })
})

// ---- R1: il render della barra LARGA ----

const layoutFull = { sidebar: 'full' as const, sidebarWidth: 260, panel: 'hidden' as const, panelWidth: 0 }

function renderSidebar(layout: typeof layoutFull, patch: Record<string, unknown> = {}): ReturnType<typeof parseHtml> {
  const fourMinAgo = Date.now() - 4 * 60_000
  setStoreStateForRender(useStore, {
    onboarding: { needed: false, state: null, sequence: ['chat'], modelReady: false, guideOpen: false },
    agents: [
      agent('main', 'Bot'),
      agent('b1', 'Ricerche', { status: 'thinking', section: null }),
      agent('b2', 'Competitoor', { status: 'paused-for-approval' }),
      agent('b3', 'Newsletter', { section: 'Editoria' }),
      agent('b4', 'Analisi prezzi', { section: 'Editoria' })
    ],
    groups: [
      group(1, 'Fatture marzo', [
        { agentId: 'main', name: 'Bot', coordinator: true },
        { agentId: 'b2', name: 'Competitoor', coordinator: false }
      ], 'main', fourMinAgo)
    ],
    mainAgentId: 'main', activeId: 'main', openGroupId: null,
    previews: { main: 'Ciao come va', b1: 'Sto cercando…' },
    turnEnds: {}, lastSendAt: { b1: Date.now() - 60_000 }, typingAgentId: null, lastDeltaAt: {}, nowTick: 0,
    approvalsAll: [], approvalsBotCount: {}, groupPendingCount: {},
    activityOpen: false, openLibraryId: null, approvalsOpen: false,
    subagents: [], activity: {}, windowWidth: 1400,
    ...patch
  })
  return parseHtml(renderHtml(createElement(Sidebar, { layout })))
}

const mascots = (tree: ReturnType<typeof parseHtml>) =>
  findAll(tree, (n) => n.attrs['data-testid'] === 'bot-mascot' || (n.attrs.class ?? '').includes('bot-svg'))

describe('R1 render: la barra larga — righe sobrie, niente anteprima, suggerimenti', () => {
  it('un ritratto per ogni bot; le squadre hanno la loro icona, mai il volto del coordinatore', () => {
    const tree = renderSidebar(layoutFull)
    expect(mascots(tree)).toHaveLength(4)
    expect(findAll(tree, (n) => (n.attrs.class ?? '').split(/\s+/).includes('side-robot'))).toHaveLength(0)
  })

  it('la squadra che aspetta te lo dice col punto e resta chiusa: i membri li apre solo la sua freccia', () => {
    const tree = renderSidebar(layoutFull)
    const row = findAll(tree, (n) => n.tag === 'button' && textOf(n) === 'Fatture marzo')[0]!
    expect(findAll(row, (n) => n.attrs['data-testid'] === 'row-state').map((n) => n.attrs['data-state'])).toEqual(['aspetta-te'])
    expect(findAll(tree, (n) => n.tag === 'button' && textOf(n) === 'Competitoor')).toHaveLength(0)
  })

  it('la riga di un bot dice il nome, non l\'anteprima', () => {
    const tree = renderSidebar(layoutFull)
    const row = findAll(tree, (n) => n.tag === 'button' && textOf(n) === 'Ricerche')[0]!
    // b1 sta pensando (thinking): a destra il SEGNO, non il tempo — il tempo
    // arriva con R2; qui chiediamo che NON ci sia l\'anteprima di prima
    expect(textOf(row)).not.toContain('Sta')
  })
})

// ---- S3 (fase isolamento-suite): a parità, l'ordine è FISSO ----
// Sulla base orderRows lasciava all'ordine d'arrivo chi era a parità di stato
// e di attività (due membri «adesso», due bot creati nello stesso istante): la
// stessa barra usciva in due modi a seconda di chi passava la lista e in che
// ordine — e l'ordine d'arrivo nessuno lo garantisce (per i membri aggiunti
// uno alla volta, a parità di joined_at, conta l'id: casuale). Qui si provano
// TUTTE le permutazioni: l'ordine d'arrivo non deve contare.
// (Il salto della galleria «chat-team» aveva UN'ALTRA causa — la nascita dei
// due membri a orologio reale, a volta nello stesso millisecondo — corretta
// nella scena: scripts/lib/scene.mjs, fissaNascitaMembri.)

type RigaOrdine = { id: string; name: string; waiting: boolean; works: boolean; lastAt: number | null }
const riga = (id: string, name: string, over: Partial<RigaOrdine> = {}): RigaOrdine => ({ id, name, waiting: false, works: false, lastAt: null, ...over })

/** tutte le permutazioni di una lista: l'ordine d'arrivo non deve contare */
function permutazioni<T>(xs: readonly T[]): T[][] {
  if (xs.length <= 1) return [[...xs]]
  return xs.flatMap((x, i) => permutazioni([...xs.slice(0, i), ...xs.slice(i + 1)]).map((resto) => [x, ...resto]))
}

describe('S3: orderRows — a parità l\'ordine è FISSO: il nome, poi l\'id, qualunque sia l\'ordine d\'arrivo', () => {
  it('righe uguali per stato e attività escono sempre nello stesso ordine', () => {
    const righe = [riga('z', 'Zeta'), riga('m', 'Alfa'), riga('a', 'Alfa'), riga('b', 'beta'), riga('A', 'Àncora')]
    // stesso nome (Alfa): decide l\'id, a prima di m. I nomi si confrontano per
    // codice Unicode, non per lingua: lo stesso su ogni Mac, qualunque sia la
    // lingua di sistema (mai localeCompare)
    const atteso = 'a m z b A'
    for (const p of permutazioni(righe)) {
      expect(orderRows(p).map((r) => r.id).join(' '), `ordine d\'arrivo: ${p.map((r) => r.id).join(' ')}`).toBe(atteso)
    }
  })

  it('vale in ogni gruppo — tra chi aspetta, tra chi lavora, tra i fermi — e SOLO dopo lo stato e l\'attività', () => {
    const righe = [
      riga('w-z', 'Zeta', { waiting: true }), riga('w-a', 'Alfa', { waiting: true }),
      riga('l-b', 'beta', { works: true }), riga('l-a', 'Alfa', { works: true }),
      riga('f-z', 'Zeta', { lastAt: 5 }), riga('f-a', 'Alfa', { lastAt: 5 }),
      riga('n-b', 'beta'), riga('n-a', 'Alfa')
    ]
    const atteso = 'w-a w-z l-a l-b f-a f-z n-a n-b'
    for (const p of permutazioni(righe)) {
      expect(orderRows(p).map((r) => r.id).join(' '), `ordine d\'arrivo: ${p.map((r) => r.id).join(' ')}`).toBe(atteso)
    }
  })

  it('l\'attività più recente vince ancora: il nome non la scavalca (è l\'ULTIMO criterio)', () => {
    const righe = [riga('z', 'Zeta', { lastAt: 10 }), riga('a', 'Alfa', { lastAt: 5 }), riga('c', 'Alfa'), riga('b', 'Alfa')]
    // Zeta prima di Alfa anche se viene dopo per nome; in fondo, a parità, b prima di c
    expect(orderRows(righe).map((r) => r.id)).toEqual(['z', 'a', 'b', 'c'])
  })

  it('buildSidebarModel: le righe portano nome e id dell\'agente — due bot creati nello stesso istante stanno per nome', () => {
    const agents = [agent('m', 'Main'), agent('z', 'Zeta'), agent('a', 'Alfa'), agent('b', 'beta')]
    const mdl = buildSidebarModel(agents, [], 'm')
    // come arrivano (createdAt uguale per tutti: parità perfetta)
    expect(mdl.bots.map((b) => b.id)).toEqual(['z', 'a', 'b'])
    expect(mdl.bots.map((b) => b.name)).toEqual(['Zeta', 'Alfa', 'beta'])
    expect(orderRows(mdl.bots).map((b) => b.id)).toEqual(['a', 'z', 'b']) // ROSSO sulla base: l\'ordine d\'arrivo (z, a, b); Alfa < Zeta < beta per codice Unicode
  })

  it('la BARRA: i membri di una squadra aperta, a parità di attività, stanno per nome — da qualunque parte arrivino', () => {
    // due membri mai usati, creati nello stesso istante: parità perfetta
    const nomi: Record<string, string> = { capo: 'Capo', z: 'Zeta', a: 'Alfa' }
    const nomiInBarra = (ordine: string[]): string[] => {
      const tree = renderSidebar(layoutFull, {
        agents: [agent('main', 'Bot'), agent('capo', 'Capo'), agent('z', 'Zeta'), agent('a', 'Alfa')],
        groups: [group(77, 'Squadra', ordine.map((id) => ({ agentId: id, name: nomi[id]!, coordinator: id === 'capo' })), 'capo')],
        openGroupId: 77, lastSendAt: {}
      })
      // la riga d\'un membro è un bottone che comincia col nome (il tempo sta a destra)
      const testi = findAll(tree, (n) => n.tag === 'button').map(textOf)
      const posto = (nome: string): number => testi.findIndex((t) => t.startsWith(nome))
      return ['Alfa', 'Zeta'].sort((x, y) => posto(x) - posto(y))
    }
    expect(nomiInBarra(['capo', 'z', 'a'])).toEqual(['Alfa', 'Zeta']) // ROSSO sulla base: Zeta, Alfa (l\'ordine d\'arrivo)
    expect(nomiInBarra(['capo', 'a', 'z'])).toEqual(['Alfa', 'Zeta'])
  })
})
