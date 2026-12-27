// R2 (fase barra-sobria): GLI STATI, PRESI DALLA MASCOTTE (tavola 6, legenda).
// Le animazioni sono QUELLE che la mascotte usa già in styles.css (bot-dot,
// bot-wave, bot-hop, bot-breathe, bot-blink): riusate scalate, nessun
// keyframe nuovo. Ogni segno ha aria-label col nome dello stato; il pallino
// di colore resta decorativo. Con prefers-reduced-motion tutto fermo ma i
// segni restano leggibili da fermi (guarda sul CSS, come le altre guardie).
import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { i18n } from '@lingui/core'
import { renderHtml, setStoreStateForRender, parseHtml, findAll, textOf, type HtmlNode } from './render-helper'
import { itCatalogEntries } from './po-helper'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Agent, GroupInfo } from '../../../shared/types'

vi.mock('../components/ui/dialog', () => ({} as never))
vi.mock('../components/ui/dropdown-menu', () => ({
  DropdownMenu: ({ children }: { children?: unknown }) => children as never,
  DropdownMenuTrigger: ({ children }: { children?: unknown }) => children as never,
  DropdownMenuContent: () => null,
  DropdownMenuItem: () => null,
  DropdownMenuSeparator: () => null,
  DropdownMenuSub: () => null,
  DropdownMenuSubTrigger: () => null,
  DropdownMenuSubContent: () => null,
  DropdownMenuRadioGroup: () => null,
  DropdownMenuRadioItem: () => null
}))

// il localStorage finto: aperto e chiuso si salvano lì
const lsStore = new Map<string, string>()
;(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => lsStore.get(k) ?? null,
  setItem: (k: string, v: string) => { lsStore.set(k, v) },
  removeItem: (k: string) => { lsStore.delete(k) }
}

i18n.load('it', itCatalogEntries())
i18n.activate('it')

const { Sidebar, SidebarAttentionGroup } = await import('../components/Sidebar')
const { useStore } = await import('../store')

const agent = (id: string, name: string, over: Partial<Agent> = {}): Agent => ({
  id, name, description: '', providerId: null, model: null, status: 'idle', unread: 0,
  createdAt: Date.now(), createdBy: null, section: null, parentId: null, avatar: null, ...over
})
const group = (id: number, name: string, members: GroupInfo['members'], coordinatorId: string | null, lastMessageAt: number | null = null): GroupInfo => ({
  id, name, description: '', createdBy: 'u', coordinatorId, members, createdAt: 1, lastMessageAt, autonomy: 'box'
})

const layoutFull = { sidebar: 'full' as const, sidebarWidth: 260, panel: 'hidden' as const, panelWidth: 0 }
const layoutHidden = { sidebar: 'hidden' as const, sidebarWidth: 0, panel: 'hidden' as const, panelWidth: 0 }

/** rende la barra con un bot per ogni stato: lavora (thinking), aspetta te
 *  (paused-for-approval), finito (turnEnd FINISHED appena scorso), fermo */
function renderBar(layout: typeof layoutFull, patch: Record<string, unknown> = {}): ReturnType<typeof parseHtml> {
  setStoreStateForRender(useStore, {
    onboarding: { needed: false, state: null, sequence: ['chat'], modelReady: false, guideOpen: false },
    agents: [
      agent('main', 'Bot'),
      agent('l', 'Lavora', { status: 'thinking' }),
      agent('w', 'Aspetta', { status: 'paused-for-approval' }),
      agent('f', 'Fermo'),
      agent('d', 'Finito')
    ],
    groups: [],
    mainAgentId: 'main', activeId: 'main', openGroupId: null,
    previews: {}, turnEnds: {}, lastSendAt: {}, typingAgentId: null, lastDeltaAt: {},
    nowTick: 0,
    approvalsAll: [], approvalsBotCount: {}, groupPendingCount: {},
    activityOpen: false, openLibraryId: null, approvalsOpen: false,
    subagents: [], activity: {}, windowWidth: 1400,
    ...patch
  })
  return parseHtml(renderHtml(createElement(Sidebar, { layout })))
}

const rowOf = (tree: ReturnType<typeof parseHtml>, name: string) =>
  findAll(tree, (n) => n.tag === 'button' && textOf(n).startsWith(name))[0]

/** classe ESATTA (side-dot non deve catturare side-dots) */
const hasCls = (n: { attrs: Record<string, unknown> }, cls: string): boolean =>
  String(n.attrs.class ?? '').split(/\s+/).includes(cls)

describe('lo stato a destra del nome, fermo (StateSign variant="slot")', () => {
  const signOf = (row: HtmlNode) => findAll(row, (n) => n.attrs['data-testid'] === 'row-state')[0]
  const nameOf = (row: HtmlNode) => findAll(row, (n) => n.attrs['data-testid'] === 'row-name')[0]!

  it('lavora → un cerchietto fermo dopo il nome; niente gira nella barra', () => {
    const tree = renderBar(layoutFull)
    const row = rowOf(tree, 'Lavora')!
    const sign = signOf(row)!
    expect(sign.attrs['data-state']).toBe('lavora')
    expect(row.children[row.children.length - 1]).toBe(sign)
    expect(findAll(sign, (n) => hasCls(n, 'state-slot-work'))).toHaveLength(1)
    expect(findAll(tree, (n) => /(^|\s)(animate-|state-slot-spin|side-dot)/.test(String(n.attrs.class ?? '')))).toEqual([])
  })

  it('aspetta te → il punto verde, e solo per chi aspetta te', () => {
    const tree = renderBar(layoutFull)
    const sign = signOf(rowOf(tree, 'Aspetta')!)!
    expect(sign.attrs['data-state']).toBe('aspetta-te')
    const punti = findAll(tree, (n) => hasCls(n, 'state-slot-dot--waiting'))
    expect(punti).toHaveLength(1)
    expect(punti[0]!.parent).toBe(sign)
  })

  it('finito e non ancora guardato → il nome in evidenza, nessun segno a vista; aperto, torna normale', () => {
    const agents = [agent('main', 'Bot'), agent('d', 'Finito', { status: 'idle', unread: 1 })]
    const chiuso = rowOf(renderBar(layoutFull, { agents }), 'Finito')!
    expect(hasCls(nameOf(chiuso), 'font-semibold')).toBe(true)
    expect(chiuso.attrs.title).toBe('Finito, ha finito')
    // chi ascolta lo sente lo stesso
    expect(signOf(chiuso)!.attrs['data-state']).toBe('finito')
    expect(hasCls(signOf(chiuso)!, 'sr-only')).toBe(true)
    const aperto = rowOf(renderBar(layoutFull, { agents, activeId: 'd' }), 'Finito')!
    expect(hasCls(nameOf(aperto), 'font-semibold')).toBe(false)
    // appena finito il turno vale lo stesso
    const appena = rowOf(renderBar(layoutFull, { turnEnds: { d: { value: 'FINISHED', sendAt: Date.now() - 100 } } }), 'Finito')!
    expect(hasCls(nameOf(appena), 'font-semibold')).toBe(true)
  })

  it('fermo → il ritratto e il nome, nient’altro', () => {
    const row = rowOf(renderBar(layoutFull), 'Fermo')!
    expect(signOf(row)).toBeUndefined()
    expect(row.children).toHaveLength(2)
    expect(hasCls(row.children[0]!, 'bot-svg') || findAll(row.children[0]!, (n) => hasCls(n, 'bot-svg')).length === 1).toBe(true)
    expect(hasCls(nameOf(row), 'font-semibold')).toBe(false)
  })

  it('il membro di una squadra aperta dalla freccia ha lo stesso segno', () => {
    lsStore.set('sandbot:sidebar.membersOpen.1', '1')
    const tree = renderBar(layoutFull, {
      openGroupId: 1,
      groups: [group(1, 'Weekend', [
        { agentId: 'main', name: 'Bot', coordinator: true },
        { agentId: 'l', name: 'Lavora', coordinator: false }
      ], 'main', Date.now())]
    })
    lsStore.clear()
    expect(signOf(rowOf(tree, 'Lavora')!)?.attrs['data-state']).toBe('lavora')
  })
})

describe('R2 + A2.3: l\'aria-label del segno — il nome dello stato, per chi non lo vede', () => {
  it('ogni segno ha role="img" e aria-label col nome dello stato', () => {
    const tree = renderBar(layoutFull, { turnEnds: { d: { value: 'FINISHED', sendAt: Date.now() - 100 } } })
    const signs = findAll(tree, (n) => n.attrs['data-testid'] === 'row-state')
    const labels = signs.map((s) => String(s.attrs['aria-label'] ?? ''))
    expect(signs.length).toBeGreaterThanOrEqual(3)
    expect(labels).toContain('lavora')
    expect(labels).toContain('aspetta te')
    expect(labels).toContain('finito')
    expect(signs.every((s) => s.attrs.role === 'img')).toBe(true)
  })
})

describe('la riga della squadra: la sua icona e la freccia dei membri', () => {
  const teams = (waiting: boolean): GroupInfo[] => [
    group(1, 'Squadra Lavora', [
      { agentId: 'l', name: 'Lavora', coordinator: true },
      { agentId: 'f', name: 'Fermo', coordinator: false }
    ], 'l', Date.now()),
    group(2, waiting ? 'Squadra Aspetta' : 'Squadra Calma', [
      { agentId: 'w', name: 'Aspetta', coordinator: true },
      { agentId: 'f', name: 'Fermo', coordinator: false }
    ], 'w', Date.now() - 60_000)
  ]

  it('due ritratti (il principale e l’unico bot fuori squadra), nessun volto sulle squadre, una freccia per squadra', () => {
    const tree = renderBar(layoutFull, { groups: teams(true) })
    expect(findAll(tree, (n) => hasCls(n, 'side-robot'))).toHaveLength(0)
    expect(findAll(tree, (n) => hasCls(n, 'bot-svg'))).toHaveLength(2)
    const chevrons = findAll(tree, (n) => n.tag === 'button' && /^(Apri|Chiudi) i membri di /.test(String(n.attrs['aria-label'] ?? '')))
    expect(chevrons.length).toBe(2)
  })

  it('una risposta da leggere mette in evidenza il nome della squadra, finché non la guardi', () => {
    const vista = (unread: { squadra?: number; membro?: number; capo?: number; principale?: number }, patch: Record<string, unknown> = {}): [boolean, string | undefined, string] => {
      const row = rowOf(renderBar(layoutFull, {
        agents: [agent('main', 'Bot', { unread: unread.principale ?? 0 }), agent('k', 'Capo', { unread: unread.capo ?? 0 }), agent('m', 'Membro', { unread: unread.membro ?? 0 })],
        groups: [{ ...group(1, 'Weekend', [{ agentId: 'main', name: 'Bot', coordinator: false }, { agentId: 'k', name: 'Capo', coordinator: true }, { agentId: 'm', name: 'Membro', coordinator: false }], 'k', Date.now()), unread: unread.squadra ?? 0 }],
        ...patch
      }), 'Weekend')!
      return [hasCls(findAll(row, (n) => n.attrs['data-testid'] === 'row-name')[0]!, 'font-semibold'), findAll(row, (n) => n.attrs['data-testid'] === 'row-state')[0]?.attrs['data-state'], String(row.attrs.title)]
    }
    const si = [true, 'finito', 'Weekend, ha finito']
    const no = [false, undefined, 'Weekend']
    expect(vista({})).toEqual(no)
    expect(vista({ squadra: 1 })).toEqual(si)
    expect(vista({ squadra: 1 }, { openGroupId: 1 })).toEqual(no)
    // il bot che sta solo qui: la sua riga è chiusa, e guardare la squadra non è leggere lui
    expect(vista({ membro: 1 })).toEqual(si)
    expect(vista({ membro: 1 }, { openGroupId: 1 })).toEqual(si)
    expect(vista({ capo: 1 })).toEqual(si)
    // il principale ha già la sua riga
    expect(vista({ principale: 1 })).toEqual(no)
    // e si riconosce anche se nessuno l'ha scelto: è il primo bot
    expect(vista({ principale: 1 }, { mainAgentId: null })).toEqual(no)
    // coi membri aperti lo dice la riga di ciascuno, anche di chi coordina
    lsStore.set('sandbot:sidebar.membersOpen.1', '1')
    expect(vista({ membro: 1 })).toEqual(no)
    expect(vista({ capo: 1 })).toEqual(no)
    lsStore.clear()
  })
})

describe('R2 + BC9: la pillola di attenzione — i segni di stato per aspetta te e lavora', () => {
  it('la pillola di attenzione porta i segni (attention-sign) con aria-label per aspetta te e lavora, mai finito', () => {
    setStoreStateForRender(useStore, {
      onboarding: { needed: false, state: null, sequence: ['chat'], modelReady: false, guideOpen: false },
      agents: [
        agent('main', 'Bot'),
        agent('l', 'Lavora', { status: 'thinking' }),
        agent('w', 'Aspetta', { status: 'paused-for-approval' }),
        agent('f', 'Fermo'),
        agent('d', 'Finito')
      ],
      groups: [],
      mainAgentId: 'main', activeId: 'main', openGroupId: null,
      previews: {}, turnEnds: { d: { value: 'FINISHED', sendAt: Date.now() - 100 } },
      lastSendAt: {}, typingAgentId: null, lastDeltaAt: {}, nowTick: 0,
      approvalsAll: [], approvalsBotCount: {}, groupPendingCount: {},
      activityOpen: false, openLibraryId: null, approvalsOpen: false, pluginOpen: false,
      subagents: [], activity: {}, windowWidth: 1400
    })
    const tree = parseHtml(renderHtml(createElement(SidebarAttentionGroup, { layout: layoutHidden })))
    const signs = findAll(tree, (n) => (n.attrs['data-testid'] ?? '') === 'attention-sign')
    const labels = signs.map((s) => String(s.attrs['aria-label'] ?? ''))
    expect(labels).toEqual(['aspetta te', 'lavora'])
  })
})

describe('R2: SOLO keyframes della mascotte — e il movimento ridotto li ferma tutti', () => {
  const CSS = readFileSync(fileURLToPath(new URL('../styles.css', import.meta.url)), 'utf8')

  it('i segni riusano bot-dot / bot-wave / bot-hop: NESSUN keyframe nuovo', () => {
    expect(CSS).toMatch(/\.side-dot[^}]*animation:\s*bot-dot/)
    expect(CSS).toMatch(/\.side-wait-wave[^}]*animation:\s*bot-wave/)
    expect(CSS).toMatch(/\.side-done[^}]*animation:\s*bot-hop/)
    // il robottino: durate scalate sul RESPIRO della mascotte, nessun keyframe in più
    expect(CSS).toMatch(/\.side-robot--lavora \.bot-svg[^}]*animation-duration:\s*2s/)
    expect(CSS).toMatch(/\.side-robot--fermo \.bot-svg[^}]*animation-duration:\s*4s/)
    expect(CSS).toMatch(/\.side-robot--finito \.bot-svg[^}]*animation-iteration-count:\s*1/)
    expect(CSS).not.toMatch(/@keyframes side-/)
  })

  it('prefers-reduced-motion: le animazioni dei segni si fermano, i segni restano leggibili', () => {
    // dentro il blocco reduce del CSS: .side-dot e .side-done e l'onda ferme
    const reduce = CSS.slice(CSS.indexOf('@media (prefers-reduced-motion: reduce)'))
    expect(reduce).toMatch(/\.side-dot[^{]*\{[^}]*animation:\s*none/)
    expect(reduce).toMatch(/\.side-done[^{]*\{[^}]*animation:\s*none/)
    expect(reduce).toMatch(/\.side-wait-wave[^{]*\{[^}]*animation:\s*none/)
    // e il robottino della squadra respira FERMO (le .bot* sono già coperte)
    expect(CSS.match(/@media \(prefers-reduced-motion: reduce\)/g)?.length).toBeGreaterThanOrEqual(1)
  })

  it('il segno non usa MAI un timer JS: nessun setInterval/requestAnimationFrame nel cammino della barra', () => {
    const SIDEBAR = readFileSync(fileURLToPath(new URL('../components/Sidebar.tsx', import.meta.url)), 'utf8')
    expect(SIDEBAR).not.toContain('setInterval')
    expect(SIDEBAR).not.toContain('requestAnimationFrame')
  })
})
