// Fase barra-ritocchi (BR5): la pillola del bot di nuovo al CENTRO della
// testata della chat (Q3, fase 16b correzioni 2). Il commit acfa06559 del
// 30/11 («testata lineare») l'aveva messa a sinistra (justify-between), senza
// una spec che lo decidesse: a barra chiusa il bottone di riapertura (U2),
// fisso accanto ai semafori, le finiva sopra. Chat VERA resa in node
// (react-dom/server), come ds4-chat.test.ts: struttura e classi dei token.
// Il controllo DAL VIVO (bottone di riapertura e pillola che non si
// intersecano, a barra chiusa e finestra stretta) sta nella sonda
// fase-prima-release (U2).
import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, dialogPassThroughMock, parseHtml, findAll, type HtmlNode } from './render-helper'
import { compileRenderer, deadClasses } from './tailwind-compile'

vi.mock('../components/ui/dialog', () => dialogPassThroughMock())
vi.mock('../components/ComputerPanel', () => ({ ComputerPanel: () => null }))
vi.mock('../components/PageView', () => ({ PageView: () => null }))
vi.mock('../components/MemoryPanel', () => ({ MemoryPanel: () => null }))

const { Chat } = await import('../components/Chat')
const { TeamChat } = await import('../components/TeamChat')
const { useStore } = await import('../store')

const has = (node: HtmlNode, cls: string): boolean => (node.attrs.class ?? '').split(/\s+/).includes(cls)
const first = (root: HtmlNode, pred: (n: HtmlNode) => boolean): HtmlNode => findAll(root, pred)[0]!

const agent = { id: 'bot-1', name: 'Novità AI', description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1 }
const group = {
  id: 7, name: 'Weekend Torino', description: '', createdBy: 'user', coordinatorId: 'a1',
  members: [{ agentId: 'a1', name: 'Bot', coordinator: true }],
  createdAt: 1, lastMessageAt: null, autonomy: 'box' as const
}

/** La chat del bot, col pannello destro aperto o chiuso (tutto il resto chiuso). */
function renderChat(rightPanel: boolean): HtmlNode {
  setStoreStateForRender(useStore, {
    rightPanel, openGroupId: null, activeId: 'bot-1', agents: [agent],
    providers: [], mainModel: null, tasks: [], openTaskId: null, entries: [],
    subagents: [], openSubagentId: null, subEntries: [],
    botModelOpen: false, settingsOpen: false, settingsTab: null
  } as never)
  return parseHtml(renderHtml(createElement(Chat, {})))
}

function renderTeamChat(rightPanel: boolean): HtmlNode {
  setStoreStateForRender(useStore, {
    openGroupId: 7, groups: [group], groupMessages: [], groupCards: [], groupPending: [], groupPendingCount: {},
    groupActivity: [], groupReviewerPassed: [], approvalsQueueOpen: false, agents: [], openPageInfo: null,
    rightPanel
  } as never)
  return parseHtml(renderHtml(createElement(TeamChat)))
}

/**
 * La FORMA della testata (Q3, BR5): la pillola in un contenitore centrato,
 * fra due spazi laterali uguali — a sinistra lo spazio largo quanto il
 * bottone di destra. Riporta la pillola e chi le sta accanto.
 */
function forma(root: HtmlNode, etichettaPannello: string) {
  const head = first(root, (n) => n.attrs['data-col-head'] === 'chat')
  const pillola = first(head, (n) => n.tag === 'button' && n.attrs['aria-expanded'] !== undefined)
  const centro = pillola.parent!
  const riga = centro.parent!
  const i = riga.children.indexOf(centro)
  const [sinistra, destra] = [riga.children[i - 1]!, riga.children[i + 1]!]
  return { head, pillola, centro, riga, sinistra, destra, etichettaPannello }
}

describe('BR5 — la pillola del bot al centro, fra due spazi laterali uguali', () => {
  const controlla = (root: HtmlNode, etichettaPannello: string, larga: string): void => {
    const { head, pillola, centro, riga, sinistra, destra } = forma(root, etichettaPannello)
    // la riga interna riempie la testata (DS3) e NON è più «fra i due lati» (acfa06559)
    expect(riga.parent).toBe(head)
    for (const c of ['w-full', 'h-full', 'flex', 'items-center']) expect(has(riga, c), `la riga: ${c}`).toBe(true)
    expect(has(riga, 'justify-between'), 'la riga non mette più la pillola a sinistra e il bottone a destra').toBe(false)
    // la pillola sta in un contenitore CENTRATO, largo ciò che resta
    for (const c of ['flex', 'min-w-0', 'flex-1', 'justify-center']) expect(has(centro, c), `il contenitore della pillola: ${c}`).toBe(true)
    expect(centro.children).toEqual([pillola])
    // i due spazi laterali: uguali — la stessa larghezza del bottone del pannello
    expect(sinistra.tag).toBe('span')
    expect(sinistra.attrs['aria-hidden']).toBe('true')
    expect(has(sinistra, larga) && has(sinistra, 'shrink-0'), `lo spazio a sinistra: ${larga}`).toBe(true)
    // a destra: il bottone del pannello (il pezzo del catalogo, largo quanto è alto) o il suo posto lasciato vuoto
    expect(has(destra, larga) || has(destra, 'w-control-sm'), `lo spazio a destra: ${larga}`).toBe(true)
    // Q4: la pillola tronca il nome, non esce dal suo spazio
    for (const c of ['min-w-0', 'max-w-full', 'h-control-sm']) expect(has(pillola, c), `la pillola: ${c}`).toBe(true)
    expect(has(first(pillola, (n) => has(n, 'truncate')), 'truncate')).toBe(true)
    // il nome accessibile della pillola è il nome del bot / della squadra (lo resta)
    expect(pillola.attrs['aria-label'] ?? '').not.toContain('Mostra il pannello')
  }

  it('Chat, pannello chiuso: a sinistra lo spazio, al centro la pillola, a destra il bottone del pannello — gli spazi laterali larghi quanto il bottone', () => {
    const { destra, pillola, etichettaPannello } = forma(renderChat(false), 'Mostra il pannello del bot')
    expect(destra.tag).toBe('button')
    expect(destra.attrs['aria-label']).toBe(etichettaPannello)
    expect(has(destra, 'w-control-sm') && has(destra, 'h-control-sm'), 'il bottone del pannello: il pezzo del catalogo, da 32').toBe(true)
    expect(findAll(pillola, (n) => has(n, 'truncate')).length).toBeGreaterThan(0)
  })

  it('Chat, pannello aperto: il bottone sparisce ma il suo posto resta (G2) — i due spazi restano uguali e la pillola non salta', () => {
    const { destra, sinistra } = forma(renderChat(true), 'Mostra il pannello del bot')
    controlla(renderChat(true), 'Mostra il pannello del bot', 'w-control-sm')
    expect(destra.tag).toBe('span')
    expect(destra.attrs['aria-hidden']).toBe('true')
    expect((destra.attrs.class ?? '').split(/\s+/).filter(Boolean).sort()).toEqual((sinistra.attrs.class ?? '').split(/\s+/).filter(Boolean).sort())
  })

  it('TeamChat centres the view switch between equal columns and reserves the panel slot', () => {
    for (const aperto of [false, true]) {
      const head = first(renderTeamChat(aperto), n => n.attrs['data-col-head'] === 'chat')
      const row = head.children[0]!
      for (const c of ['w-full', 'h-full', 'flex', 'items-center']) expect(has(row, c)).toBe(true)
      expect(row.children).toHaveLength(3)
      const [left, centre, right] = row.children
      for (const part of [left!, centre!, right!]) {
        for (const c of ['flex', 'min-w-0', 'flex-1']) expect(has(part, c)).toBe(true)
      }
      const [look, team] = findAll(left!, n => n.tag === 'button') as [HtmlNode, HtmlNode]
      expect(look.attrs['aria-label']).toBe('Icona e colore della squadra')
      expect(team.attrs['aria-expanded']).toBe(String(aperto))
      expect(team.attrs['aria-label'] ?? '').not.toContain('Mostra il pannello')
      for (const c of ['min-w-0', 'max-w-full', 'h-control-sm']) expect(has(team, c)).toBe(true)
      expect(findAll(team, n => has(n, 'truncate')).length).toBeGreaterThan(0)
      expect(has(centre!, 'justify-center')).toBe(true)
      expect(findAll(centre!, n => n.tag === 'button').map(n => [n.attrs['aria-label'], n.attrs['aria-pressed']]))
        .toEqual([['Chat', 'true'], ['Mappa', 'false']])
      expect(has(right!, 'justify-end')).toBe(true)
      const [file, settings, panel] = right!.children
      expect(file!.attrs['aria-label']).toBe('File della chat')
      expect(settings!.attrs['aria-label']).toBe('Impostazioni')
      if (!aperto) {
        expect(panel!.attrs['aria-label']).toBe('Mostra il pannello dei membri')
        expect(has(panel!, 'w-control-sm')).toBe(true)
      } else {
        expect(panel!.attrs['aria-hidden']).toBe('true')
        expect(has(panel!, 'w-8') && has(panel!, 'shrink-0')).toBe(true)
      }
    }
  })

  it('compilate: le classi della testata non sono morte (w-control-sm è la larghezza del bottone)', async () => {
    const css = await compileRenderer(['w-control-sm', 'w-8', 'flex-1', 'justify-center'])
    expect(deadClasses(css, ['w-control-sm', 'w-8', 'flex-1', 'justify-center'])).toEqual([])
    expect(css).toMatch(/\.w-control-sm\s*\{[^}]*width:/)
  })
})
