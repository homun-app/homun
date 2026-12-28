// Q2 (fase squadra): la coda «Da approvare» (tavola 2) — guardia UI. Le tre
// sezioni del disegno, il chip di categoria, il perché, e «Consenti per
// questa missione» SOLO per sito-interattivo e squadra (mai dati tuoi,
// pagamento, invio). Il clic decide con la resolveApproval di oggi.
import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, parseHtml, findAll, textOf } from './render-helper'

const { ApprovalsQueue } = await import('../components/ApprovalsQueue')
const { useStore } = await import('../store')
const { i18n } = await import('../lib/i18n')

const group = () => ({
  id: 1, name: 'Weekend Torino', description: '', createdBy: 'user', coordinatorId: 'a1',
  members: [
    { agentId: 'a1', name: 'Capo', coordinator: true },
    { agentId: 'a2', name: 'Turismo', coordinator: false }
  ],
  createdAt: 1, lastMessageAt: null, autonomy: 'box' as const
})

const row = (over: Record<string, unknown>): Record<string, unknown> => ({
  agentId: 'a2', agentName: 'Turismo', approvalId: 'ap-1', tool: 'fill_credential',
  phrase: 'Compilare il modulo del Museo Egizio con nome ed email.',
  category: 'dati-tuoi', why: 'fisso', when: Date.now() - 120_000, fromSubagent: false,
  ...over
})

function renderQueue(pending: Array<Record<string, unknown>>): ReturnType<typeof parseHtml> {
  const resolved: Array<Record<string, unknown>> = []
  setStoreStateForRender(useStore, {
    openGroupId: 1,
    groups: [group()],
    groupPending: pending,
    groupActivity: [
      { id: 'files', count: 14, who: ['Treni', 'Alloggio', 'Turismo'] },
      { id: 'pages', count: 44, who: ['Capo', 'Treni'] }
    ],
    groupReviewerPassed: [
      { agentId: 'a1', agentName: 'Treni', tool: 'browser_click', reason: 'serve alla tua richiesta', when: 1, grantId: null }
    ],
    resolveGroupApproval: (agentId: string, approvalId: string, decision: string, mode: string) => {
      resolved.push({ agentId, approvalId, decision, mode })
    },
    setApprovalsQueueOpen: () => resolved.push({ close: true }),
    refreshSquadData: () => undefined
  })
  const html = renderHtml(createElement(ApprovalsQueue))
  return parseHtml(html)
}

describe('Q2: la coda «Da approvare» (tavola 2)', () => {
  it('le tre sezioni del disegno e la testata con «Torna alla squadra»', () => {
    const tree = renderQueue([])
    const text = textOf(tree)
    expect(text).toContain('Da approvare')
    expect(text).toContain('Da approvare, Weekend Torino')
    // Fase design (DS4): «Torna alla squadra» è il bottone indietro della testata (un'icona, non più
    // un'etichetta): lo dice il suo aria-label — è così che lo trova la sonda della fase squadra
    const indietro = findAll(tree, (n) => n.attrs['data-testid'] === 'approvals-back')[0]
    expect(indietro?.attrs['aria-label']).toBe('Torna alla squadra')
    expect(text).toContain('Fatto da soli, senza chiederti')
    expect(text).toContain('Lasciato passare dal revisore')
    expect(text).toContain('14 file scritti nel computer')
    expect(text).toContain('44 pagine web lette')
    expect(text).toContain('Treni · serve alla tua richiesta')
  })

  it('la card mostra chip, bot, perché e i bottoni; il clic decide', () => {
    const tree = renderQueue([row({})])
    const text = textOf(tree)
    expect(text).toContain('I tuoi dati')
    expect(text).toContain('Turismo')
    expect(text).toContain('sempre a te')
    expect(text).toContain('Compilare il modulo del Museo Egizio con nome ed email.')
    expect(text).toContain('Consenti una volta')
    expect(text).toContain('Rifiuta')
    // l'insieme fisso NON offre la missione
    expect(findAll(tree, (n) => n.attrs['data-testid'] === 'approval-mission').length).toBe(0)
  })

  it('a request with its details has the choices of the centre; one without them only yes, once, and no', () => {
    const pending = [row({ approvalId: 'ap-s', category: 'sito-interattivo', tool: 'browser_click', why: null })]
    const menus = (tree: ReturnType<typeof parseHtml>): number => findAll(tree, (n) => n.attrs['data-testid'] === 'approval-altre-scelte').length
    setStoreStateForRender(useStore, { approvalsAll: [] })
    expect(menus(renderQueue(pending))).toBe(0)
    setStoreStateForRender(useStore, { approvalsAll: [{ ...pending[0], botId: 'a2', botName: 'Turismo', parentId: null, parentName: null, squad: { id: 1, name: 'Weekend Torino' }, entryId: 1, isDraft: false, preview: null, meta: { squadId: 1 } }] })
    const tree = renderQueue(pending)
    expect(menus(tree)).toBe(1)
    // nothing to put off here: the page shows every request of the team
    expect(findAll(tree, (n) => n.attrs['data-testid'] === 'approval-snooze').length).toBe(0)
    setStoreStateForRender(useStore, { approvalsAll: [] })
  })
})

describe('K3, difetto (d): i plurali di «Fatto da soli, senza chiederti»', () => {
  const testoCon = (groupActivity: Array<Record<string, unknown>>): string => {
    setStoreStateForRender(useStore, { openGroupId: 1, groups: [group()], groupPending: [], groupActivity, groupReviewerPassed: [] })
    return textOf(parseHtml(renderHtml(createElement(ApprovalsQueue))))
  }

  it('al singolare si dice «1 comando nel computer, senza rete», «1 pagina web letta», «1 file scritto nel computer», «1 messaggio tra bot della squadra» — il plurale di Lingui, mai «1 comandi»', () => {
    const text = testoCon([
      { id: 'commands', count: 1, who: ['Capo'] },
      { id: 'pages', count: 1, who: [] },
      { id: 'files', count: 1, who: ['Capo'] },
      { id: 'bot-messages', count: 1, who: ['Capo'] }
    ])
    for (const frase of ['1 comando nel computer, senza rete', '1 pagina web letta', '1 file scritto nel computer', '1 messaggio tra bot della squadra']) expect(text).toContain(frase)
    for (const sbagliato of ['1 comandi ', '1 pagine ', '1 file scritti ', '1 messaggi tra']) expect(text).not.toContain(sbagliato)
  })

  it('al plurale (2, 14, 44) le frasi sono quelle di sempre', () => {
    const text = testoCon([
      { id: 'commands', count: 2, who: ['Capo'] },
      { id: 'pages', count: 44, who: [] },
      { id: 'files', count: 14, who: ['Capo'] },
      { id: 'bot-messages', count: 2, who: ['Capo'] }
    ])
    for (const frase of ['2 comandi nel computer, senza rete', '44 pagine web lette', '14 file scritti nel computer', '2 messaggi tra bot della squadra']) expect(text).toContain(frase)
  })
})
