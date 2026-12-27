// K2 (fase conversione-chat): il rendering di Tag — l'etichetta piccola di
// stato accanto a un titolo.
import './render-helper-install'
import { describe, expect, it } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { renderHtml, parseHtml, textOf, findAll, type HtmlNode } from './render-helper'
import { compileRenderer, deadClasses } from './tailwind-compile'
import { Tag } from '../components/ui/tag'

const ce = (type: unknown, props: Record<string, unknown> | null, figli?: ReactNode): React.ReactElement =>
  createElement(type as never, (props ?? {}) as never, figli)
const render = (props: Record<string, unknown>): HtmlNode => {
  const tree = parseHtml(renderHtml(ce(Tag, props, 'token scaduto')))
  return findAll(tree, (n) => n.attrs['data-slot'] === 'tag')[0]!
}
const classes = (node: HtmlNode): string[] => (node.attrs.class ?? '').split(/\s+/).filter((t) => t !== '')

describe('K2: Tag — l’etichetta di stato', () => {
  it('uno span segnato data-slot, parole senza riquadro, che si legge e basta (non è un bottone)', () => {
    const n = render({})
    expect(n.tag).toBe('span')
    expect(n.attrs['data-slot']).toBe('tag')
    expect(textOf(n)).toBe('token scaduto')
    for (const k of ['inline-flex', 'shrink-0', 'items-center', 'text-body']) expect(classes(n), k).toContain(k)
    expect(classes(n).filter((k) => /^(bg|border|rounded|p[xytrbl]?)-|^(border|rounded)$/.test(k))).toEqual([])
  })

  it('il tono è chiuso: neutro (il default) · attesa · errore · riuscito — solo il colore del testo', () => {
    const FIRME: Record<string, string[]> = {
      muted: ['text-muted-foreground'],
      waiting: ['text-waiting'],
      error: ['text-destructive'],
      ok: ['text-chart-2']
    }
    for (const [tone, firma] of Object.entries(FIRME)) {
      const c = classes(render({ tone }))
      for (const f of firma) expect(c, tone).toContain(f)
      expect(c.filter((k) => /^(bg|border|rounded|p[xytrbl]?)-|^(border|rounded)$/.test(k)), `${tone}: senza riquadro`).toEqual([])
      for (const other of Object.values(FIRME).flat()) if (!firma.includes(other)) expect(c, `${tone} non ha ${other}`).not.toContain(other)
    }
    for (const f of FIRME.muted!) expect(classes(render({}))).toContain(f)
  })

  it('il testid passa attraverso; senza, nessun attributo vuoto', () => {
    expect(render({ testId: 'tag-prova' }).attrs['data-testid']).toBe('tag-prova')
    expect('data-testid' in render({}).attrs).toBe(false)
  })

  it('nessuna classe morta', async () => {
    const tutte = new Set<string>()
    for (const tone of ['muted', 'waiting', 'error', 'ok']) for (const c of classes(render({ tone }))) tutte.add(c)
    const css = await compileRenderer([...tutte])
    expect(deadClasses(css, [...tutte])).toEqual([])
  })
})
