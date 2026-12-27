// C1 (fase linguaggio): il rendering di Switch — l'interruttore di
// acceso/spento, con le misure di sempre.
import './render-helper-install'
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderHtml, parseHtml, findAll } from './render-helper'
import { Switch } from '../components/ui/switch'

const swOf = (props: Record<string, unknown>) => {
  const tree = parseHtml(renderHtml(createElement(Switch, { label: 'Attivo', ...props } as never)))
  return findAll(tree, (n) => n.attrs.role === 'switch')[0]!
}

describe('C1: Switch — acceso/spento, nient\'altro', () => {
  it('è un interruttore accessibile: role switch, aria-checked, il nome in aria-label', () => {
    const sw = swOf({ checked: true, onChange: () => undefined })
    expect(sw.attrs.role).toBe('switch')
    expect(sw.attrs['aria-checked']).toBe('true')
    expect(sw.attrs['aria-label']).toBe('Attivo')
  })

  it('la pista è 36 per 22 e il bersaglio è 40 per 34 (la zona invisibile attorno), la pallina è 16 da spento e da acceso', () => {
    const k = (swOf({ checked: false, onChange: () => undefined }).attrs.class ?? '').split(/\s+/)
    for (const c of ['h-5.5', 'w-9', 'relative', 'before:absolute', 'before:-inset-x-0.5', 'before:-inset-y-1.5']) expect(k, c).toContain(c)
    for (const checked of [false, true]) {
      const sw = swOf({ checked, onChange: () => undefined })
      expect(sw.children).toHaveLength(1)
      for (const c of ['absolute', 'size-4', 'rounded-full']) expect((sw.children[0]!.attrs.class ?? '').split(/\s+/), c).toContain(c)
    }
  })

  it('spento la pista ha il colore dei bordi, acceso il verde', () => {
    const k = (checked: boolean): string[] => (swOf({ checked, onChange: () => undefined }).attrs.class ?? '').split(/\s+/)
    expect(k(false)).toContain('bg-input')
    expect(k(false)).not.toContain('bg-primary')
    expect(k(true)).toContain('bg-primary')
  })

  it('la pallina sta a 3 px dai bordi: 22 = 3 + 16 + 3 in altezza, e da accesa si sposta di 14 (36 = 3 + 14 + 16 + 3)', () => {
    const pallina = (checked: boolean): string[] => (swOf({ checked, onChange: () => undefined }).children[0]!.attrs.class ?? '').split(/\s+/)
    for (const c of ['top-seg-pad', 'left-seg-pad']) for (const acceso of [false, true]) expect(pallina(acceso), c).toContain(c)
    expect(pallina(true)).toContain('translate-x-3.5')
    expect(pallina(false)).not.toContain('translate-x-3.5')
  })
})
