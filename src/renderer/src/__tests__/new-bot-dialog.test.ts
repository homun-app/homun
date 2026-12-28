import { stubApiMethod } from './render-helper-install'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { renderHtml, setStoreStateForRender, parseHtml, findAll, textOf, dialogPassThroughMock } from './render-helper'

vi.mock('../components/ui/dialog', () => dialogPassThroughMock())

// Keep the dialog's state between static renders, as in manual-servers-form.
type Props = Record<string, unknown>
const flow = vi.hoisted(() => ({ active: false, state: [] as unknown[], at: 0, elements: [] as Props[] }))
vi.mock('react', async orig => {
  const react = await orig<typeof import('react')>()
  return { ...react, useState: (initial: unknown) => {
    const real = react.useState(initial)
    if (!flow.active || flow.at >= 9) return real
    const i = flow.at++
    if (!(i in flow.state)) flow.state[i] = real[0]
    return [flow.state[i], (value: unknown) => { flow.state[i] = value }]
  } }
})
vi.mock('react/jsx-dev-runtime', async orig => {
  const runtime = await orig<Record<string, (...args: unknown[]) => unknown>>()
  return { ...runtime, jsxDEV: (type: unknown, props: Props, ...rest: unknown[]) => {
    if (flow.active) flow.elements.push(props)
    return runtime.jsxDEV!(type, props, ...rest)
  } }
})
afterEach(() => {
  flow.active = false
  flow.state.length = 0
  vi.unstubAllGlobals()
})

import { BOT_FAMILIES, BOT_COLORS } from '../../../shared/avatar'
import { nextLook } from '../bot/next-look'

const { NewBotDialog, ChangeAvatarDialog } = await import('../components/BotDialogs')
const { useStore } = await import('../store')

const SOURCE = readFileSync(fileURLToPath(new URL('../components/BotDialogs.tsx', import.meta.url)), 'utf8')
const SIDEBAR = readFileSync(fileURLToPath(new URL('../components/Sidebar.tsx', import.meta.url)), 'utf8')

function renderDialog(): { html: string; tree: ReturnType<typeof parseHtml> } {
  flow.at = 0
  flow.elements.length = 0
  const html = renderHtml(createElement(NewBotDialog, { onClose: () => undefined }))
  return { html, tree: parseHtml(html) }
}

const control = (key: string, value: string) => flow.elements.find(p => p[key] === value)!
const next = () => control('data-testid', 'bot-next')
const change = (id: string, value: string) => (control('id', id).onChange as (e: object) => void)({ target: { value } })
const click = (p: Props) => (p.onClick as () => void)()
function startFlow() {
  flow.active = true
  vi.stubGlobal('requestAnimationFrame', vi.fn())
  const create = vi.fn(() => ({ id: 'viola' }))
  stubApiMethod('createConfiguredAgent', create)
  setStoreStateForRender(useStore, { select: async () => undefined })
  renderDialog()
  change('sandbot-new-bot-name', ' Viola ')
  return create
}

describe('Nuovo bot', () => {
  it('starts with just the profile and a separate file import', () => {
    setStoreStateForRender(useStore, { select: async () => undefined })
    const { html, tree } = renderDialog()
    expect(html).toContain('Nuovo bot, 1 di 3')
    expect(html).toContain('Come si chiamerà?')
    expect(html).toContain('Descrizione, facoltativa')
    expect(findAll(tree, n => n.attrs.id === 'sandbot-new-bot-name')[0]!.attrs.placeholder).toBe('Viola')
    expect(findAll(tree, n => n.attrs['data-testid'] === 'bot-purpose')[0]!.attrs.rows).toBe('3')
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
    for (const label of ['Autonomia', 'Approva per me', 'Accesso completo', 'Chiede prima']) {
      expect(SOURCE).toContain(label)
    }
  })

  it('Invio apre l’aspetto, il riepilogo conserva i dati e l’accesso completo richiede conferma', () => {
    const create = startFlow()
    renderDialog()
    const keyDown = control('id', 'sandbot-new-bot-name').onKeyDown as (e: object) => void
    keyDown({ key: 'Enter', nativeEvent: {}, preventDefault: vi.fn() })
    const look = renderDialog().tree
    expect(textOf(look)).toContain('Che aspetto avrà?Lo cambi quando vuoi.')
    expect(findAll(look, n => n.attrs['aria-pressed'] === 'true').map(n => n.attrs.title ?? textOf(n))).toEqual(['Arco', 'Lavanda'])
    click(next())
    const summary = renderDialog().tree
    expect(findAll(summary, n => n.tag === 'dd').map(textOf)).toEqual(['Viola', 'Bot generico'])
    expect(findAll(summary, n => n.attrs.type === 'radio' && 'checked' in n.attrs).map(n => n.attrs.value)).toEqual(['auto'])
    expect(textOf(summary)).toContain('Procede quando può verificare la richiesta. Se ha dubbi, chiede.')
    ;(control('value', 'never').onChange as () => void)()
    expect(textOf(renderDialog().tree)).toContain('Agisce senza conferma, anche modificando dati.')
    expect(next().disabled).toBe(true)
    click(next())
    expect(create).not.toHaveBeenCalled()
    click(control('role', 'switch'))
    renderDialog()
    expect(next().disabled).toBe(false)
    click(next())
    expect(create).toHaveBeenCalledExactlyOnceWith('Viola', '', { family: 'h-creature', color: 'c7' }, 'never', true)
  })

  it('Indietro conserva descrizione, ruolo modificato e aspetto senza cambiare i permessi', () => {
    const create = startFlow()
    const move = (id = 'bot-next') => {
      click(control('data-testid', id))
      return renderDialog().tree
    }
    change('bot-purpose', 'Controlla i prezzi.')
    renderDialog()
    move()
    click(control('aria-label', 'Onda'))
    renderDialog()
    click(control('aria-label', 'Turchese'))
    renderDialog()
    move()
    expect(control('id', 'bot-role').value).toBe('Sei Viola. Controlla i prezzi.')
    change('bot-role', 'Segnala gli aumenti.')
    move('bot-back')
    move('bot-back')
    expect(control('id', 'sandbot-new-bot-name').value).toBe(' Viola ')
    expect(control('id', 'bot-purpose').value).toBe('Controlla i prezzi.')
    move()
    const summary = move()
    expect(textOf(summary)).toContain('Segnala gli aumenti.')
    expect(textOf(summary)).not.toContain('Controlla i prezzi.')
    click(next())
    expect(create).toHaveBeenCalledExactlyOnceWith('Viola', 'Segnala gli aumenti.', { family: 'h-device', color: 'c6' }, 'auto', false)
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

  it('Cambia aspetto mostra la forma e il colore attuali, compreso il settimo colore del principale', () => {
    setStoreStateForRender(useStore, { mainAgentId: 'main' })
    for (const agentId of ['main', 'second']) {
      const tree = parseHtml(renderHtml(createElement(ChangeAvatarDialog, {
        agentId, current: { family: 'h-device', color: 'c3' }, onClose: () => undefined
      })))
      const buttons = findAll(tree, n => n.tag === 'button')
      const names = buttons.map(n => n.attrs['aria-label'] ?? textOf(n))
      const seventh = agentId === 'main' ? 'Verde' : 'Menta'
      expect(names).toEqual(['Arco', 'Capsula', 'Onda', 'Cerchio', 'Gemma',
        'Pesca', 'Rosa', 'Turchese', 'Azzurro', 'Miele', 'Lavanda', seventh, 'Annulla', 'Salva'])
      expect(names.filter((_, i) => buttons[i]!.attrs['aria-pressed'] === 'true')).toEqual(['Onda', seventh])
      expect(findAll(tree, n => n.tag === 'svg').map(n => n.attrs.width)).toEqual(['64', '32', '32', '32', '32', '32'])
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
