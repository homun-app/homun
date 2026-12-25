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

describe('A2.3 (fase aspetto): lo stato nella casella di sinistra delle righe dei bot (StateSign variant="slot")', () => {
  it('lavora → cerchio sottile 12 px che gira (state-slot-spin, arco primary su traccia 25%)', () => {
    const tree = renderBar(layoutFull, { turnEnds: { d: { value: 'FINISHED', sendAt: Date.now() - 100 } } })
    const row = rowOf(tree, 'Lavora')!
    const slot = row.children[0]!
    expect(hasCls(slot, 'size-4')).toBe(true)
    const sign = findAll(slot, (n) => n.attrs['data-testid'] === 'row-state')[0]
    expect(sign?.attrs['data-state']).toBe('lavora')
    expect(findAll(sign!, (n) => hasCls(n, 'state-slot-spin'))).toHaveLength(1)
    expect(findAll(sign!, (n) => hasCls(n, 'state-slot-track'))).toHaveLength(1)
    expect(findAll(sign!, (n) => hasCls(n, 'state-slot-arc'))).toHaveLength(1)
  })

  it('aspetta te → punto pieno 6 px in primary (state-slot-dot--waiting)', () => {
    const tree = renderBar(layoutFull)
    const row = rowOf(tree, 'Aspetta')!
    const slot = row.children[0]!
    const sign = findAll(slot, (n) => n.attrs['data-testid'] === 'row-state')[0]
    expect(sign?.attrs['data-state']).toBe('aspetta-te')
    expect(findAll(sign!, (n) => hasCls(n, 'state-slot-dot--waiting'))).toHaveLength(1)
  })

  it('finito (happy o risposta da leggere unread) → punto pieno 6 px in muted-foreground (state-slot-dot--done)', () => {
    const tree = renderBar(layoutFull, { turnEnds: { d: { value: 'FINISHED', sendAt: Date.now() - 100 } } })
    const row = rowOf(tree, 'Finito')!
    const sign = findAll(row.children[0]!, (n) => n.attrs['data-testid'] === 'row-state')[0]
    expect(sign?.attrs['data-state']).toBe('finito')
    expect(findAll(sign!, (n) => hasCls(n, 'state-slot-dot--done'))).toHaveLength(1)

    // anche tramite unread > 0 (risposta da leggere)
    const treeUnread = renderBar(layoutFull, {
      agents: [
        agent('main', 'Bot'),
        agent('d', 'Finito', { status: 'idle', unread: 1 })
      ]
    })
    const signU = findAll(rowOf(treeUnread, 'Finito')!.children[0]!, (n) => n.attrs['data-testid'] === 'row-state')[0]
    expect(signU?.attrs['data-state']).toBe('finito')
    expect(findAll(signU!, (n) => hasCls(n, 'state-slot-dot--done'))).toHaveLength(1)
  })

  it('fermo → solo ritratto a sinistra; il tempo resta a destra in TUTTI gli stati', () => {
    const tree = renderBar(layoutFull)
    let row: HtmlNode | null | undefined = rowOf(tree, 'Fermo')
    while (row && !(row.tag === 'div' && (row.attrs.class ?? '').split(/\s+/).includes('h-row-side'))) row = row.parent
    expect(row).toBeTruthy()
    expect(findAll(row!, (n) => n.attrs['data-testid'] === 'row-state')).toHaveLength(0)
    expect(rowOf(tree, 'Fermo')!.children[0]!.children).toHaveLength(1)
    expect(findAll(rowOf(tree, 'Fermo')!, n => hasCls(n, 'bot-svg'))).toHaveLength(1)
    expect(textOf(row!)).toMatch(/m$|h$|g$|adesso/)
    // A2.4: anche la riga che lavora e quella che aspetta hanno il tempo a destra
    for (const nome of ['Lavora', 'Aspetta']) {
      let r: HtmlNode | null | undefined = rowOf(tree, nome)
      while (r && !(r.tag === 'div' && (r.attrs.class ?? '').split(/\s+/).includes('h-row-side'))) r = r.parent
      expect(findAll(r!, (n) => n.attrs['data-testid'] === 'row-time')).toHaveLength(1)
    }
  })

  it('il membro della squadra ha lo STESSO segno nella casella di sinistra e nessun pallino colorato (A2.2–A2.3)', () => {
    const tree = renderBar(layoutFull, {
      openGroupId: 1,
      groups: [group(1, 'Weekend', [
        { agentId: 'main', name: 'Bot', coordinator: true },
        { agentId: 'l', name: 'Lavora', coordinator: false }
      ], 'main', Date.now())]
    })
    // la squadra ATTIVA si apre da sola: il membro Lavora si vede rientrato con lo stato nella casella di sinistra
    const member = rowOf(tree, 'Lavora')!
    expect(findAll(member.children[0]!, (n) => n.attrs['data-testid'] === 'row-state')[0]?.attrs['data-state']).toBe('lavora')
    expect(findAll(member, (n) => n.attrs['data-testid'] === 'bot-dot-color')).toHaveLength(0)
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

describe('A2.2 + A2.8: la riga della squadra è solo testo con la freccetta nella casella di sinistra (niente side-robot)', () => {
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

  it('tre ritratti e nessun side-robot nelle righe della barra; la squadra porta la freccetta nella casella di sinistra', () => {
    const tree = renderBar(layoutFull, { groups: teams(true) })
    expect(findAll(tree, (n) => hasCls(n, 'side-robot'))).toHaveLength(0)
    expect(findAll(tree, (n) => hasCls(n, 'bot-svg'))).toHaveLength(3)
    const chevrons = findAll(tree, (n) => n.tag === 'button' && /^(Apri|Chiudi) i membri di /.test(String(n.attrs['aria-label'] ?? '')))
    expect(chevrons.length).toBe(2)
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
