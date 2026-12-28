// C1 (fase linguaggio): il rendering di Segmented — la scelta di
// un'impostazione, alta 36.
import './render-helper-install'
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderHtml, parseHtml, findAll, textOf } from './render-helper'
import { SegmentedFit, Segmented, entriesThatFit } from '../components/ui/segmented'

const OPS = [
  { value: 'sistema', label: 'Sistema' },
  { value: 'chiaro', label: 'Chiaro' },
  { value: 'scuro', label: 'Scuro' }
] as const

const rootOf = (props: Record<string, unknown>) => {
  const tree = parseHtml(renderHtml(createElement(Segmented, { options: OPS, onChange: () => undefined, ...props } as never)))
  return findAll(tree, (n) => n.attrs.role === 'radiogroup')[0]!
}

describe('C1: Segmented — la scelta di un\'impostazione, a 36', () => {
  it('è un radiogroup col nome accessibile; le voci sono radio con aria-checked', () => {
    const root = rootOf({ value: 'chiaro', label: 'Tema' })
    expect(root.attrs.role).toBe('radiogroup')
    expect(root.attrs['aria-label']).toBe('Tema')
    const voci = findAll(root, (n) => n.attrs.role === 'radio')
    expect(voci.map((v) => textOf(v))).toEqual(['Sistema', 'Chiaro', 'Scuro'])
    expect(voci.map((v) => v.attrs['aria-checked'])).toEqual(['false', 'true', 'false'])
  })

  it('ALTO 34 (h-row-side): è la scelta di un\'impostazione, non un filtro', () => {
    expect((rootOf({ value: null }).attrs.class ?? '').split(/\s+/)).toContain('h-row-side')
  })

  it('la voce attiva ha il fondo della voce scelta, le altre quello del passaggio; fill divide la larghezza', () => {
    const root = rootOf({ value: 'scuro' })
    const voci = findAll(root, (n) => n.attrs.role === 'radio')
    const k = (i: number): string[] => (voci[i]!.attrs.class ?? '').split(/\s+/)
    expect(k(2)).toContain('bg-secondary')
    expect(k(2)).not.toContain('hover:bg-accent')
    for (const i of [0, 1]) {
      expect(k(i)).toContain('hover:bg-accent')
      expect(k(i)).not.toContain('bg-secondary')
    }
    const pieno = rootOf({ value: null, fill: true })
    expect((pieno.attrs.class ?? '').split(/\s+/)).toContain('w-full')
  })
})

describe('SegmentedFit: nessuna voce tagliata', () => {
  const widths = [60, 150, 140, 130, 110, 100, 150]
  it('se c’è posto restano tutte in fila; se no le altre vanno nel menu, che ha sempre il suo posto', () => {
    const all = 840 + 6 * 4
    expect(entriesThatFit(widths, all, 4, 24)).toBe(7)
    const few = entriesThatFit(widths, all - 1, 4, 24)
    expect(few).toBeLessThan(7)
    expect(widths.slice(0, few).reduce((a, b) => a + b + 4, 150 + 24)).toBeLessThanOrEqual(all - 1)
    expect(entriesThatFit(widths, 10, 4, 24)).toBe(1)
  })
  it('prima della misura le voci ci sono tutte, senza menu', () => {
    const html = renderHtml(createElement(SegmentedFit, { options: OPS, value: 'chiaro', onChange: () => undefined, label: 'Categorie', more: 'Altro', testId: 'x' } as never))
    expect(findAll(parseHtml(html), (n) => n.attrs.role === 'radio')).toHaveLength(3)
    expect(html).not.toContain('x-more')
  })
})
