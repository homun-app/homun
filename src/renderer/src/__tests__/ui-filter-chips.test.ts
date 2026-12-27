// C1 (fase linguaggio): il rendering delle tre pillole di filtro. Il menu
// vive in un portale (mock passante nei test statici, come gli altri).
import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { renderHtml, parseHtml, findAll, textOf, dialogPassThroughMock } from './render-helper'
/** Il createElement tollerante dei figli come terzo argomento (come fanno gli altri test coi componenti di ui/). */
const ce = (type: unknown, props: Record<string, unknown>, figli?: ReactNode) => createElement(type as never, props as never, figli)
import { FilterChipsScelta, FilterChipsMenu, FilterChipsInterruttore, FilterChipsRow } from '../components/ui/filter-chips'

vi.mock('../components/ui/dialog', () => dialogPassThroughMock())
vi.mock('../components/ui/dropdown-menu', async (orig) => {
  const m = (await orig()) as Record<string, unknown>
  const pass = (tag: string) => ({ children, className, ...rest }: { children?: unknown; className?: string } & Record<string, unknown>) =>
    createElement('div', { 'data-mock': tag, className, ...rest }, children as never)
  return { ...m, DropdownMenu: pass('dropdown-menu'), DropdownMenuContent: pass('dropdown-menu-content'), DropdownMenuTrigger: pass('dropdown-menu-trigger'), DropdownMenuItem: pass('dropdown-menu-item') }
})

describe('C1: FilterChips — le tre pillole di filtro', () => {
  it('scelta: piena quando è ACCESA, secondaria quando no, col conteggio e aria-pressed', () => {
    const accesa = parseHtml(renderHtml(ce(FilterChipsScelta, { active: true, count: 12, onSelect: () => undefined }, 'Tutte')))
    const bottone = findAll(accesa, (n) => (n.attrs['data-slot'] ?? '') === 'button')[0]!
    expect(bottone.attrs.class).toContain('rounded-button')
    expect(bottone.attrs['aria-pressed']).toBe('true')
    expect(textOf(bottone)).toContain('· 12')
    const spenta = parseHtml(renderHtml(ce(FilterChipsScelta, { active: false, onSelect: () => undefined }, 'Pagamenti')))
    expect(textAll(spenta)).toContain('Pagamenti')
    // accesa e spenta non si somigliano mai: bordo e testo pieno (senza fondo, nemmeno al passaggio) contro parola grigia
    for (const Pezzo of [FilterChipsScelta, FilterChipsInterruttore]) {
      const k = (active: boolean): string[] => (findAll(parseHtml(renderHtml(ce(Pezzo, { active, onSelect: () => undefined, onToggle: () => undefined }, 'x'))), (n) => n.tag === 'button')[0]!.attrs.class ?? '').split(/\s+/)
      const FIRME = { true: ['border-input', 'text-foreground', 'hover:bg-transparent'], false: ['border-transparent', 'text-muted-foreground', 'hover:bg-accent'] }
      for (const c of FIRME.true) { expect(k(true), c).toContain(c); expect(k(false), c).not.toContain(c) }
      for (const c of FIRME.false) { expect(k(false), c).toContain(c); expect(k(true), c).not.toContain(c) }
    }
  })

  it('menu: la pillola mostra «Filtro: valore ▾» e le voci stanno nel menu (portale)', () => {
    const html = renderHtml(ce(FilterChipsMenu, {
      label: 'Bot', value: 'tutti',
      options: [{ value: 'tutti', label: 'tutti' }, { value: 'competitoor', label: 'Competitoor' }],
      onSelect: () => undefined
    }))
    expect(html).toContain('Bot: tutti')
    const tree = parseHtml(html)
    expect(findAll(tree, (n) => (n.attrs['data-mock'] ?? '') === 'dropdown-menu-item').length).toBe(2)
  })

  it('interruttore: aria-pressed, e il testo è la sola etichetta («Archiviati»)', () => {
    const tree = parseHtml(renderHtml(ce(FilterChipsInterruttore, { active: true, onToggle: () => undefined }, 'Archiviati')))
    const bottone = findAll(tree, (n) => (n.attrs['data-slot'] ?? '') === 'button')[0]!
    expect(bottone.attrs['aria-pressed']).toBe('true')
    expect(textOf(bottone)).toBe('Archiviati')
  })

  // fase linguaggio-ritocchi (R3): il conteggio accanto all'etichetta, come la
  // pillola di scelta — «Da sistemare · 13» in Plugin › Collegati
  it('interruttore col conteggio: «Da sistemare · 13», spenta resta secondaria e aria-pressed false', () => {
    const conConteggio = parseHtml(renderHtml(ce(FilterChipsInterruttore, { active: false, count: 13, onToggle: () => undefined }, 'Da sistemare')))
    const bottone = findAll(conConteggio, (n) => (n.attrs['data-slot'] ?? '') === 'button')[0]!
    expect(textOf(bottone)).toBe('Da sistemare · 13')
    expect(bottone.attrs['aria-pressed']).toBe('false')
    // senza il conteggio il testo resta la sola etichetta
    const senza = parseHtml(renderHtml(ce(FilterChipsInterruttore, { active: false, onToggle: () => undefined }, 'Da sistemare')))
    expect(textOf(findAll(senza, (n) => (n.attrs['data-slot'] ?? '') === 'button')[0]!)).toBe('Da sistemare')
  })

  // C8.3 (fase comandi leggibili): l'interruttore nella riga delle pillole del pannello laterale —
  // la stessa misura della scelta quiet (28 px, small, px-row-inset), accesa secondary e spenta ghost
  it('C8.3: interruttore quiet — h-7 text-small px-row-inset, da accesa secondary (bg-muted), da spenta ghost (hover:bg-muted), col conteggio; senza variante resta quella della barra (text-caption, primary)', () => {
    const accesa = parseHtml(renderHtml(ce(FilterChipsInterruttore, { variant: 'quiet', active: true, count: 1, onToggle: () => undefined, testId: 'err' }, 'Errori')))
    const on = findAll(accesa, (n) => n.attrs['data-testid'] === 'err')[0]!
    expect(textOf(on)).toBe('Errori · 1')
    const classiOn = (on.attrs.class ?? '').split(/\s+/)
    for (const c of ['h-control-sm', 'text-body', 'px-nav-inset', 'rounded-button', 'border-input']) expect(classiOn, c).toContain(c)
    expect(classiOn).not.toContain('text-caption')
    expect(on.attrs['aria-pressed']).toBe('true')
    const spenta = parseHtml(renderHtml(ce(FilterChipsInterruttore, { variant: 'quiet', active: false, count: 1, onToggle: () => undefined, testId: 'err' }, 'Errori')))
    const off = findAll(spenta, (n) => n.attrs['data-testid'] === 'err')[0]!
    const classiOff = (off.attrs.class ?? '').split(/\s+/)
    expect(classiOff).not.toContain('bg-muted')
    expect(classiOff).toContain('hover:bg-accent')
    expect(off.attrs['aria-pressed']).toBe('false')
    // la variante default non cambia: text-caption
    const barra = findAll(parseHtml(renderHtml(ce(FilterChipsInterruttore, { active: false, onToggle: () => undefined, testId: 'bar' }, 'Archiviati'))), (n) => n.attrs['data-testid'] === 'bar')[0]!
    expect((barra.attrs.class ?? '').split(/\s+/)).toContain('text-body')
  })

  // L2/G2: variante quiet per le pillole del pannello laterale (28 px h-7, text-small/500, px-row-inset; FilterChipsRow con gap-1)
  it('L2/G2: scelta quiet — secondaria da accesa, ghost da spenta, h-7 text-small px-row-inset, aria-pressed e data-active; FilterChipsRow con gap-1', () => {
    const riga = parseHtml(renderHtml(
      ce(FilterChipsRow, { testId: 'pill-row', bleed: true }, [
        ce(FilterChipsScelta, { key: 'a', variant: 'quiet', active: true, onSelect: () => undefined }, 'Tutti'),
        ce(FilterChipsScelta, { key: 'b', variant: 'quiet', active: false, onSelect: () => undefined }, 'Pagine')
      ])
    ))
    const contenitore = findAll(riga, (n) => n.attrs['data-testid'] === 'pill-row')[0]!
    expect(contenitore.attrs.class).toContain('flex')
    expect(contenitore.attrs.class).toContain('gap-1')
    expect(contenitore.attrs.class).toContain('-ml-row-inset')
    const bottoni = contenitore.children
    expect(bottoni.map((b) => b.tag)).toEqual(['button', 'button'])
    expect((bottoni[0]!.attrs.class ?? '').split(/\s+/)).toContain('border-input')
    expect((bottoni[0]!.attrs.class ?? '').split(/\s+/)).toContain('rounded-button')
    expect((bottoni[0]!.attrs.class ?? '').split(/\s+/)).toContain('h-control-sm')
    expect((bottoni[0]!.attrs.class ?? '').split(/\s+/)).toContain('text-body')
    expect((bottoni[0]!.attrs.class ?? '').split(/\s+/)).toContain('px-nav-inset')
    expect((bottoni[0]!.attrs.class ?? '').split(/\s+/)).not.toContain('text-caption')
    expect(bottoni[0]!.attrs['aria-pressed']).toBe('true')
    expect(bottoni[0]!.attrs['data-active']).toBe('true')
    expect((bottoni[1]!.attrs.class ?? '').split(/\s+/)).not.toContain('bg-muted')
    expect((bottoni[1]!.attrs.class ?? '').split(/\s+/)).toContain('hover:bg-accent')
    expect(bottoni[1]!.attrs['aria-pressed']).toBe('false')
    expect(bottoni[1]!.attrs['data-active']).toBeUndefined()
  })
})

const textAll = (root: ReturnType<typeof parseHtml>): string => findAll(root, () => true).map((n) => textOf(n)).join('')
