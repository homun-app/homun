// C1 (fase linguaggio): il rendering di Icon — l'icona lucide alla misura
// dei token, scritta dal pezzo.
import './render-helper-install'
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { Plus, Settings } from 'lucide-react'
import { renderHtml, parseHtml, findAll } from './render-helper'
import { Icon } from '../components/ui/icon'
import * as glyphs from '../components/ui/glyphs'

const svgOf = (props: Record<string, unknown>) => {
  const tree = parseHtml(renderHtml(createElement(Icon, props as never)))
  return findAll(tree, (n) => n.tag === 'svg')[0]!
}

describe('C1: Icon — solo lucide, la misura scritta dal pezzo', () => {
  it('sm (default) è 18 px (size-icon), lg è 20 px (size-5): mai i 24 di fabbrica', () => {
    expect((svgOf({ icon: Plus }).attrs.class ?? '').split(/\s+/)).toContain('size-icon')
    expect((svgOf({ icon: Plus, size: 'lg' }).attrs.class ?? '').split(/\s+/)).toContain('size-5')
    expect((svgOf({ icon: Settings }).attrs.class ?? '')).not.toContain('size-6')
  })

  it('è aria-hidden di default (l\'etichetta accessibile sta nel bottone che la porta)', () => {
    expect(svgOf({ icon: Plus }).attrs['aria-hidden']).toBe('true')
  })
})

describe('glyphs: le forme dei mockup', () => {
  it('ognuna è un\'icona Lucide: classe, tratto, griglia da 24, e nessuna è vuota', () => {
    const voci = Object.entries(glyphs)
    expect(voci).toHaveLength(47)
    for (const [nome, icona] of voci) {
      const svg = findAll(parseHtml(renderHtml(createElement(Icon, { icon: icona }))), (n) => n.tag === 'svg')[0]!
      const c = (svg.attrs.class ?? '').split(/\s+/)
      for (const k of ['lucide', 'size-icon']) expect(c, nome).toContain(k)
      expect(svg.attrs.viewBox ?? svg.attrs.viewbox, nome).toBe('0 0 24 24')
      expect(svg.attrs['aria-hidden'], nome).toBe('true')
      expect(svg.children.filter((n) => n.tag !== '#text').length, nome).toBeGreaterThan(0)
    }
  })
})
