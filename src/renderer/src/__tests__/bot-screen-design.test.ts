import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { renderHtml, setStoreStateForRender, parseHtml, findAll, textOf, type HtmlNode } from './render-helper'
import { stringsOf } from './design-scan'

vi.mock('@xterm/xterm', () => ({ Terminal: class {} }))
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class {} }))

// Server rendering skips the connection effects.
const scene = vi.hoisted(() => ({ phase: 'idle', still: false }))
vi.mock('react', async (orig) => {
  const react = await orig<typeof import('react')>()
  return { ...react, useState: (initial: unknown) => react.useState(
    initial === 'idle' ? scene.phase : initial === true ? false :
      initial === null && scene.still ? 'data:image/png;base64,abc' : initial
  ) }
})

const { BotScreen } = await import('../components/BotScreen')
const { ComputerTerminal } = await import('../components/ComputerTerminal')
const { useStore } = await import('../store')
const src = readFileSync(fileURLToPath(new URL('../components/BotScreen.tsx', import.meta.url)), 'utf8')

function screen(phase: string, opts: { busy?: boolean; request?: boolean; control?: boolean; detached?: boolean; still?: boolean } = {}) {
  scene.phase = phase
  scene.still = !!opts.still
  setStoreStateForRender(useStore, {
    agents: [{ id: 'a', name: 'Ricerche', status: opts.busy ? 'running' : 'idle' }],
    activeId: 'a',
    computerPanel: { open: true, tab: 'screen', mode: opts.control ? 'control' : 'view', controlFor: opts.control ? 'a' : undefined },
    pipAgentId: opts.detached ? 'a' : null,
    screenStatus: { a: { browser: 'running', control: false, takeoverPending: opts.request ? { reason: 'login' } : null } }
  })
  return parseHtml(renderHtml(createElement(BotScreen, { agentId: 'a' })))
}

const byId = (root: HtmlNode, id: string) => findAll(root, (n) => n.attrs['data-testid'] === id)[0]!
const buttons = (root: HtmlNode) => findAll(root, (n) => n.tag === 'button')
const names = (root: HtmlNode) => buttons(root).map((b) => b.attrs['aria-label'] || textOf(b))
const hasClass = (root: HtmlNode, cls: string) => findAll(root, (n) => (n.attrs.class ?? '').split(' ').includes(cls))

// The screen as in the mockups approved on 29 December 2026.
describe('Schermo nel pannello', () => {
  it('in diretta il riquadro ha la forma dello schermo vero, stato e azioni stanno sotto', () => {
    const tree = screen('connected', { busy: true })
    expect(textOf(tree)).toBe('In direttaFerma e prendi il controllo')
    expect(names(tree)).toEqual(['Stacca in una finestra', 'Ferma e prendi il controllo'])
    expect(textOf(byId(tree, 'bot-screen-detach'))).toBe('')
    expect(buttons(tree)[1]!.attrs.title).toBe('Interrompe il lavoro del bot')
    const view = byId(tree, 'bot-screen-view')
    // 1280 by 960: any other shape draws black bars around the picture
    expect(view.parent!.attrs.class).toBe('aspect-4/3')
    expect(textOf(view.parent!.parent!)).toBe('')
    expect(view.attrs.style).toContain('pointer-events:none')
    expect(hasClass(tree, 'size-btn-gap')[0]!.attrs.class).toContain('bg-primary')
  })

  it('la richiesta del bot sostituisce la diretta e mette in evidenza la presa di controllo', () => {
    const tree = screen('connected', { request: true })
    expect(textOf(tree)).toBe('Ricerche ha bisogno di tePrendi il controllo')
    expect(names(tree)).toEqual(['Stacca in una finestra', 'Prendi il controllo'])
    expect(buttons(tree)[1]!.attrs.class).toContain('bg-primary')
    expect(hasClass(tree, 'size-btn-gap')[0]!.attrs.class).toContain('bg-waiting')
  })

  it('in controllo cambiano bordo, stato e pulsante. La nota segue la barra', () => {
    const tree = screen('connected', { control: true })
    expect(textOf(tree)).toBe('Lo stai usando tuHo finito')
    expect(names(tree)).toEqual(['Ingrandisci', 'Stacca in una finestra: il controllo torna al bot', 'Ho finito'])
    expect(hasClass(tree, 'ring-primary')).toHaveLength(1)
    const note = findAll(tree, (n) => n.tag === 'input')[0]!
    expect(note.attrs['aria-label']).toBe('Nota per Ricerche')
    expect(note.attrs.placeholder).toBe('Nota per Ricerche: che cosa hai fatto')
  })

  it('staccato lascia solo il riquadro di ritorno, della stessa forma', () => {
    const tree = screen('idle', { detached: true })
    expect(textOf(tree)).toBe('Lo schermo è in una finestra a parteResta sopra le altre app.Riporta qui')
    expect(names(tree)).toEqual(['Riporta qui'])
    expect(hasClass(tree, 'aspect-4/3')).toHaveLength(1)
    expect(byId(tree, 'bot-screen-view')).toBeUndefined()
  })

  it('la foto è velata, etichettata e non consente il controllo', () => {
    const tree = screen('idle', { still: true })
    expect(textOf(tree)).toBe('Ultima immagineRiapri')
    expect(hasClass(tree, 'grayscale')[0]!.attrs.class).toContain('opacity-35')
    expect(names(tree)).toEqual(['Stacca in una finestra', 'Riapri'])
  })

  it('spento, in collegamento o in errore offre solo il comando che serve', () => {
    expect(names(screen('idle'))).toEqual(['Apri'])
    for (const phase of ['opening', 'connecting']) {
      const tree = screen(phase)
      expect(textOf(tree)).toBe('Mi collego allo schermo')
      expect(hasClass(tree, 'motion-safe:animate-spin')).toHaveLength(1)
      expect(names(tree)).toEqual([])
    }
    const error = screen('error')
    expect(names(error)).toEqual(['Riprova'])
    expect(textOf(error)).toContain('Ricerche può essere ancora al lavoro.')
  })

  it('ogni azione usa i componenti comuni', () => {
    expect(src).not.toMatch(/<button\b|<input\b/)
    expect(stringsOf(src).filter((s) => /(^|\s)focus:|[\w-]+-\[[^\]]*\]/.test(s))).toEqual([])
    for (const btn of buttons(screen('connected'))) expect(btn.attrs['data-slot']).toBe('button')
  })

  it('il terminale resta scuro e la riga sotto dice che cosa è successo', () => {
    scene.phase = 'closed'
    const tree = parseHtml(renderHtml(createElement(ComputerTerminal, { agentId: 'a' })))
    const terminal = byId(tree, 'computer-terminal')
    expect(terminal.parent!.children[0]).toBe(terminal)
    expect(terminal.attrs.class.split(' ')).toContain('dark')
    expect(textOf(tree)).toBe('Sessione chiusa.Riapri')
  })
})
