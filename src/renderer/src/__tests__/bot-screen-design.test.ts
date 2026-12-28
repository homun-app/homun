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

function screen(phase: string, opts: { busy?: boolean; request?: boolean; control?: boolean; detached?: boolean; outside?: boolean; still?: boolean } = {}) {
  scene.phase = phase
  scene.still = !!opts.still
  setStoreStateForRender(useStore, {
    agents: [{ id: 'a', name: 'Ricerche', status: opts.busy ? 'running' : 'idle' }],
    activeId: 'a',
    computerPanel: { open: true, tab: 'screen', mode: opts.control ? 'control' : 'view', controlFor: opts.control ? 'a' : undefined },
    pipAgentId: opts.detached ? 'a' : null,
    screenStatus: { a: { browser: 'running', control: false, takeoverPending: opts.request ? { reason: 'login' } : null } }
  })
  return parseHtml(renderHtml(createElement(BotScreen, { agentId: 'a', inPanel: !opts.outside })))
}

const byId = (root: HtmlNode, id: string) => findAll(root, (n) => n.attrs['data-testid'] === id)[0]!
const buttons = (root: HtmlNode) => findAll(root, (n) => n.tag === 'button')
const names = (root: HtmlNode) => buttons(root).map((b) => b.attrs['aria-label'] || textOf(b))
const hasClass = (root: HtmlNode, cls: string) => findAll(root, (n) => (n.attrs.class ?? '').split(' ').includes(cls))

describe('Schermo nel pannello', () => {
  it('in diretta mostra prima lo schermo, poi lo stato e le azioni', () => {
    const tree = screen('connected', { busy: true })
    expect(textOf(tree)).toBe('In direttaFerma e prendi il controllo')
    expect(names(tree)).toEqual(['Stacca in una finestra', 'Ferma e prendi il controllo'])
    const detach = byId(tree, 'bot-screen-detach')
    expect(textOf(detach)).toBe('')
    for (const token of ['h-control-sm', 'w-control-sm', 'rounded-control', 'text-muted-foreground']) expect(detach.attrs.class).toContain(token)
    expect(hasClass(detach, 'size-4')).toHaveLength(1)
    expect(buttons(tree)[1]!.attrs.title).toBe('Interrompe il lavoro del bot')
    const view = byId(tree, 'bot-screen-view')
    expect(view.parent!.attrs.class).toBe('aspect-48/29')
    expect(view.parent!.parent!.children[0]).toBe(view.parent)
    expect(view.attrs.style).toContain('pointer-events:none')
    expect(hasClass(tree, 'panel-edge')).toHaveLength(1)
    expect(hasClass(tree, 'rounded-menu')).toHaveLength(1)
    expect(hasClass(tree, 'size-btn-gap')).toHaveLength(1)
    expect(hasClass(tree, 'text-muted-foreground').some((n) => textOf(n) === 'In diretta')).toBe(true)
  })

  it('la richiesta del bot sostituisce la diretta e mette in evidenza la presa di controllo', () => {
    const tree = screen('connected', { request: true })
    expect(textOf(tree)).toBe('Ricerche ti chiede di intervenirePrendi il controllo')
    expect(names(tree)).toEqual(['Stacca in una finestra', 'Prendi il controllo'])
    expect(buttons(tree)[1]!.attrs.class).toContain('bg-primary')
    expect(hasClass(tree, 'size-btn-gap')).toHaveLength(0)
  })

  it('in controllo cambiano bordo, stato e pulsante. La nota segue la barra', () => {
    const tree = screen('connected', { control: true })
    expect(textOf(tree)).toBe('Lo stai usando tuHo finito')
    expect(names(tree)).toEqual(['Ingrandisci', 'Stacca in una finestra: il controllo torna al bot', 'Ho finito'])
    expect(hasClass(tree, 'ring-primary')).toHaveLength(1)
    const done = byId(tree, 'bot-screen-done')
    for (const token of ['h-control-sm', 'rounded-button', 'text-body', 'font-medium', 'bg-primary']) expect(done.attrs.class).toContain(token)
    const note = findAll(tree, (n) => n.tag === 'input')[0]!
    expect(note.attrs['aria-label']).toBe('Nota per il bot')
    expect(note.attrs.placeholder).toBe('Nota per il bot, facoltativa: che cosa hai fatto')
    for (const token of ['h-field', 'rounded-field', 'text-body', 'px-3']) expect(note.attrs.class).toContain(token)
    expect(note.parent!.tag).toBe('footer')
    expect(note.parent!.parent!.children.at(-1)).toBe(note.parent)
  })

  it('staccato lascia solo il riquadro di ritorno', () => {
    const tree = screen('idle', { detached: true })
    expect(textOf(tree)).toBe('Lo schermo è in una finestra a parteResta sopra le altre app.Riporta qui')
    expect(names(tree)).toEqual(['Riporta qui'])
    expect(hasClass(tree, 'border-dashed')[0]!.attrs.class).toContain('min-h-50')
    expect(byId(tree, 'bot-screen-view')).toBeUndefined()
  })

  it('la foto è velata, etichettata e non consente il controllo', () => {
    const tree = screen('idle', { still: true })
    expect(textOf(tree)).toBe('Ultima immagineNon è più in direttaApri')
    expect(hasClass(tree, 'grayscale')[0]!.attrs.class).toContain('opacity-35')
    expect(names(tree)).toEqual(['Stacca in una finestra', 'Apri'])
  })

  it('spento, in collegamento o in errore offre solo i comandi applicabili', () => {
    expect(names(screen('idle'))).toEqual(['Apri', 'Stacca in una finestra'])
    for (const phase of ['opening', 'connecting']) {
      const tree = screen(phase)
      expect(textOf(tree)).toBe('Mi collego allo schermo')
      expect(hasClass(tree, 'motion-safe:animate-spin')).toHaveLength(1)
      expect(names(tree)).toEqual(['Stacca in una finestra'])
    }
    const error = screen('error')
    expect(names(error)).toEqual(['Riprova', 'Stacca in una finestra'])
    expect(textOf(error)).toContain('Il lavoro del bot può essere ancora in corso.')
  })

  it('fuori dal pannello mantiene Chiudi a icona. Ogni azione usa Button', () => {
    const tree = screen('connected', { outside: true })
    const close = buttons(tree).at(-1)!
    expect(close.attrs['aria-label']).toBe('Chiudi')
    expect(textOf(close)).toBe('')
    for (const token of ['h-control-sm', 'w-control-sm', 'rounded-control']) expect(close.attrs.class).toContain(token)
    expect(hasClass(close, 'size-4')).toHaveLength(1)
    expect(src).not.toMatch(/<button\b|<input\b/)
    expect(stringsOf(src).filter((s) => /(^|\s)focus:|[\w-]+-\[[^\]]*\]/.test(s))).toEqual([])
    for (const btn of buttons(tree)) expect(btn.attrs['data-slot']).toBe('button')
  })

  it('il terminale resta scuro e la nota sui permessi lo segue', () => {
    scene.phase = 'closed'
    const tree = parseHtml(renderHtml(createElement(ComputerTerminal, { agentId: 'a' })))
    const terminal = byId(tree, 'computer-terminal')
    expect(terminal.parent!.children[0]).toBe(terminal)
    expect(terminal.parent!.attrs.class).toContain('panel-edge')
    for (const token of ['dark', 'rounded-menu', 'min-h-65', 'py-btn-inset', 'px-4']) expect(terminal.attrs.class).toContain(token)
    expect(textOf(tree)).toBe('Sessione chiusa.RiapriPer chi sa usarlo. Hai gli stessi permessi del bot.')
  })
})
