import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { renderHtml, setStoreStateForRender, parseHtml, findAll, dialogPassThroughMock } from './render-helper'

vi.mock('../components/ui/dialog', () => dialogPassThroughMock())

import { BOT_FAMILIES, BOT_COLORS } from '../../../shared/avatar'
import { nextLook } from '../bot/next-look'

const { NewBotDialog } = await import('../components/BotDialogs')
const { useStore } = await import('../store')

const SOURCE = readFileSync(fileURLToPath(new URL('../components/BotDialogs.tsx', import.meta.url)), 'utf8')
const SIDEBAR = readFileSync(fileURLToPath(new URL('../components/Sidebar.tsx', import.meta.url)), 'utf8')

function renderDialog(): { html: string; tree: ReturnType<typeof parseHtml> } {
  const html = renderHtml(createElement(NewBotDialog, { onClose: () => undefined }))
  return { html, tree: parseHtml(html) }
}

describe('Nuovo bot', () => {
  it('starts with just the profile and a separate file import', () => {
    setStoreStateForRender(useStore, { select: async () => undefined })
    const { html, tree } = renderDialog()
    expect(html).toContain('Nuovo bot')
    expect(html).toContain('Descrizione')
    expect(html).toContain('(facoltativa)')
    expect(html).not.toContain('Autonomia')
    expect(html).not.toContain('Iscrizioni web')
    expect(html).not.toContain('Parti da un modello')
    expect(html).toContain('import-role')
    expect(SOURCE).not.toContain('api.listTemplates')
    expect(SOURCE).not.toContain('api.createAgentFromTemplate')
    const next = findAll(tree, n => n.attrs['data-testid'] === 'bot-next')
    expect(next).toHaveLength(1)
    expect(next[0]!.attrs).toHaveProperty('disabled')
  })

  it('requires a name and explicit confirmation for full access in the final step', () => {
    expect(SOURCE).toContain('!busy && !!botName && (step !== 3 || !full || confirmed)')
    expect(SOURCE).toContain('api.createConfiguredAgent(botName, role, { family, color }, mode, confirmed)')
    expect(SOURCE).toContain('step === 3 &&')
    for (const label of ['Autonomia', 'Approva per me', 'Accesso completo', 'Richiedi approvazione']) {
      expect(SOURCE).toContain(label)
    }
  })

  it('changes both features on shuffle for all 35 starting looks', () => {
    for (const family of BOT_FAMILIES) for (const color of BOT_COLORS) for (const r of [0, .5, .999]) {
      const next = nextLook({ family, color }, () => r)
      expect(next.family).not.toBe(family)
      expect(next.color).not.toBe(color)
      expect(BOT_FAMILIES).toContain(next.family)
      expect(BOT_COLORS).toContain(next.color)
    }
  })

  it('la squadra NON nasce dal dialogo: niente «Nuova squadra» né NewTeamDialog nella barra', () => {
    setStoreStateForRender(useStore, { select: async () => undefined })
    const { html } = renderDialog()
    expect(html).not.toContain('Nuova squadra')
    expect(SIDEBAR).not.toContain('NewTeamDialog')
    expect(SIDEBAR).not.toContain('Nuova squadra')
  })
})
