// P4: what a helper asks counts in the box at the top of the chat, wherever you are.
// How its own line shows it is in k4a-card-aiutante.test.ts.
import './render-helper-install'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, parseHtml, textOf } from './render-helper'
import type { ApprovalsCenterRow } from '../../../shared/types'

const { useStore } = await import('../store')

beforeEach(() => {
  vi.restoreAllMocks()
})

describe('P4: le richieste degli aiutanti si vedono dove sei', () => {
  it('il riquadro A3 della chat conta GIÀ le richieste degli aiutanti (verifica: «+N altrove»)', async () => {
    const { ApprovalsBannerElsewhere } = await import('../components/ApprovalsBanner')
    // la riga del centro per la richiesta del FIGLIO: botName del padre (il
    // figlio non è in roster), agentId del figlio
    const row: ApprovalsCenterRow = {
      agentId: 'sub-1',
      approvalId: 'appr-b1',
      botId: 'bot-padre',
      botName: 'Bot padre',
      phrase: 'vuole cliccare «Conferma acquisto» su lefrecce.it',
      category: 'sito-interattivo',
      when: 950,
      fromSubagent: true
    } as unknown as ApprovalsCenterRow
    setStoreStateForRender(useStore as never, {
      approvalsAll: [row],
      approvalsSnoozed: {},
      openGroupId: null
    })
    const html = renderHtml(createElement(ApprovalsBannerElsewhere))
    const root = parseHtml(html)
    expect(textOf(root)).toContain('+1 altrove')
  })
})
