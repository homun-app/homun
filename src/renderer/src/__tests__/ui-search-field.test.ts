// C1 (fase linguaggio): il rendering di SearchField — l'unica ricerca dell'app.
import './render-helper-install'
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderHtml, parseHtml, findAll } from './render-helper'
import { SearchField } from '../components/ui/search-field'

const campoOf = (props: Record<string, unknown>) => {
  const tree = parseHtml(renderHtml(createElement(SearchField, { value: '', onChange: () => undefined, ...props } as never)))
  return findAll(tree, (n) => n.tag === 'input')[0]!
}
const etichettaOf = (props: Record<string, unknown>) => {
  const tree = parseHtml(renderHtml(createElement(SearchField, { value: '', onChange: () => undefined, ...props } as never)))
  return findAll(tree, (n) => n.tag === 'label')[0]!
}

describe('C1: SearchField — l\'unica ricerca', () => {
  it('36 px (h-control), fondo tenue, raggio dei controlli, la lente dentro', () => {
    const c = (etichettaOf({}).attrs.class ?? '').split(/\s+/)
    for (const k of ['h-row-side', 'bg-popover', 'border-input', 'rounded-field', 'w-72']) expect(c).toContain(k)
    const tree = parseHtml(renderHtml(createElement(SearchField, { value: '', onChange: () => undefined } as never)))
    expect(findAll(tree, (n) => n.tag === 'svg').length).toBe(1)
  })

  it('il campo è type=search col valore controllato, il segnaposto e il nome accessibile', () => {
    const campo = campoOf({ value: 'mate', placeholder: 'Cerca tra plugin e skill', ariaLabel: 'Cerca tra plugin e skill' })
    expect(campo.attrs.type).toBe('search')
    expect(campo.attrs.value).toBe('mate')
    expect(campo.attrs.placeholder).toBe('Cerca tra plugin e skill')
    expect(campo.attrs['aria-label']).toBe('Cerca tra plugin e skill')
  })

  it('i due modi: la ricerca larga nasconde la crocetta del sistema e tiene la sua misura; la compatta la tiene per svuotarsi e si stringe col suo contenitore', () => {
    const k = (n: { attrs: Record<string, string | undefined> }): string[] => (n.attrs.class ?? '').split(/\s+/)
    const crocettaNascosta = '[&::-webkit-search-cancel-button]:hidden'
    const parole = (compact: boolean): string[] => k(campoOf({ compact })).map((c) => c.replace(/&amp;/g, '&'))
    expect(parole(false)).toContain(crocettaNascosta)
    expect(parole(true)).not.toContain(crocettaNascosta)
    expect(k(etichettaOf({}))).toContain('shrink-0')
    for (const c of ['w-full', 'min-w-0', 'shrink']) expect(k(etichettaOf({ compact: true })), c).toContain(c)
    for (const c of ['w-72', 'shrink-0']) expect(k(etichettaOf({ compact: true })), c).not.toContain(c)
    for (const compact of [false, true]) {
      expect(campoOf({ compact }).attrs['data-slot']).toBe('input')
      expect(k(etichettaOf({ compact }))).toContain('focus-within:border-ring')
      expect(k(campoOf({ compact }))).toContain('text-body')
    }
  })

  it('il testid va sul CAMPO (è lui che le sonde cercano)', () => {
    expect(campoOf({ testId: 'plugin-search' }).attrs['data-testid']).toBe('plugin-search')
  })

  it('senza casa (bare): 32 di altezza, lente da 18, testo da 15, nessun bordo suo', () => {
    const k = (n: { attrs: Record<string, string | undefined> }): string[] => (n.attrs.class ?? '').split(/\s+/)
    for (const c of ['h-control', 'gap-nav-inset', 'text-chat', 'flex-1']) expect(k(etichettaOf({ bare: true })), c).toContain(c)
    for (const c of ['border', 'bg-popover', 'w-72', 'rounded-field']) expect(k(etichettaOf({ bare: true })), c).not.toContain(c)
    expect(k(campoOf({ bare: true }))).toContain('text-chat')
    expect(k(findAll(etichettaOf({ bare: true }), (n) => n.tag === 'svg')[0]!)).toContain('size-icon')
  })
})
