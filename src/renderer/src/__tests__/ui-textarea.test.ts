// C1 (fase linguaggio): il rendering di Textarea.
import './render-helper-install'
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderHtml, parseHtml, findAll } from './render-helper'
import { compileRenderer, deadClasses } from './tailwind-compile'
import { Input } from '../components/ui/input'
import { Select } from '../components/ui/select'
import { Textarea } from '../components/ui/textarea'

const cls = (props: Record<string, unknown>) => {
  const tree = parseHtml(renderHtml(createElement(Textarea, props as never)))
  return (findAll(tree, (n) => n.tag === 'textarea')[0]!.attrs.class ?? '').split(/\s+/)
}
const tutteLeClassi = async (): Promise<string[]> => {
  const tutte = new Set<string>([...cls({}), ...cls({ surface: 'card' })])
  const css = await compileRenderer([...tutte])
  return deadClasses(css, [...tutte])
}

describe('C1: Textarea — l\'area di testo, gemella dell\'Input', () => {
  it('porta le classi del campo (FIELD_CLASS): bordo, raggio dei controlli, testo del corpo', () => {
    const c = cls({ min: undefined })
    for (const k of ['rounded-field', 'border-input', 'text-body', 'outline-0']) expect(c).toContain(k)
    expect(c).not.toContain('h-control') // l'altezza NON è fissa: cresce col testo
  })

  it('l\'altezza minima è una variante chiusa: sm 64 (default) · md 96 · lg 160', () => {
    expect(cls({})).toContain('min-h-16')
    expect(cls({ min: 'md' })).toContain('min-h-24')
    expect(cls({ min: 'lg' })).toContain('min-h-40')
  })

  it('si può ridimensionare in verticale (resize-y), mai in orizzontale', () => {
    expect(cls({})).toContain('resize-y')
    expect(cls({})).not.toContain('resize')
    expect(cls({}).filter((c) => c === 'resize-x' || c === 'resize')).toEqual([])
  })
})

describe('il fuoco dei campi: uno per ogni forma, e si vede anche quando il campo è sbagliato', () => {
  const classiDi = (Pezzo: unknown): string[] => {
    const tree = parseHtml(renderHtml(createElement(Pezzo as never, { 'aria-invalid': true } as never)))
    return (findAll(tree, (n) => ['input', 'textarea', 'select'].includes(n.tag))[0]!.attrs.class ?? '').split(/\s+/)
  }

  it('nelle classi FUSE nessun outline-none accanto a un anello: lo spegnerebbe (la guardia legge le righe, qui le classi arrivano da due file)', () => {
    for (const Pezzo of [Input, Textarea, Select]) {
      const c = classiDi(Pezzo)
      expect(c).not.toContain('outline-none')
      for (const k of ['focus-visible:border-ring', 'aria-invalid:focus-visible:outline-2', 'aria-invalid:focus-visible:outline-offset-2', 'aria-invalid:focus-visible:outline-ring']) expect(c, k).toContain(k)
    }
    for (const k of ['focus-visible:outline-2', 'focus-visible:outline-offset-2', 'focus-visible:outline-ring']) expect(classiDi(Select), k).toContain(k)
  })

  it('nel CSS compilato outline-0 toglie lo spessore ma non lo stile: l’anello che viene dopo lo può riaccendere', async () => {
    const css = await compileRenderer(classiDi(Select))
    const base = css.slice(css.indexOf('.outline-0 {'), css.indexOf('}', css.indexOf('.outline-0 {')))
    expect(base).toContain('outline-width: 0')
    expect(base).not.toContain('--tw-outline-style: none')
    expect(css.indexOf('.focus-visible\\:outline-2')).toBeGreaterThan(css.indexOf('.outline-0 {'))
    expect(css.indexOf('.aria-invalid\\:focus-visible\\:outline-2')).toBeGreaterThan(css.indexOf('.outline-0 {'))
    expect(deadClasses(css, classiDi(Select))).toEqual([])
  })
})

describe('K4a (fase conversione-chat): Textarea surface="card" — l\'area DENTRO una card in chat', () => {
  it('la bozza in modifica: lo stesso incavo di CardBlock (fondo card, nessun bordo visibile) con l\'anello del fuoco del sistema; il resto del campo non cambia', () => {
    const c = cls({ surface: 'card' })
    for (const k of ['bg-popover', 'border', 'border-input', 'rounded-field', 'text-body', 'resize-y', 'outline-0', 'focus-visible:border-ring', 'aria-invalid:focus-visible:outline-2']) expect(c, k).toContain(k)
    expect(c).not.toContain('border-transparent')
    expect(c).not.toContain('bg-transparent')
    // un fondo e un colore del bordo, uno solo
    expect(c.filter((x) => /^bg-/.test(x))).toEqual(['bg-popover'])
    expect(c.filter((x) => /^border-[a-z]/.test(x))).toEqual(['border-input'])
  })

  it('senza surface resta il campo di sempre: bordo input, fondo trasparente', () => {
    for (const k of ['border-input', 'bg-popover']) expect(cls({})).toContain(k)
    expect(cls({})).not.toContain('bg-card')
    expect(cls({})).not.toContain('border-transparent')
    // sulla pagina e in una card è lo stesso campo, per scelta
    expect(cls({})).toEqual(cls({ surface: 'card' }))
  })

  it('nessuna classe morta, dentro la card e fuori', async () => {
    expect(await tutteLeClassi()).toEqual([])
  })
})
