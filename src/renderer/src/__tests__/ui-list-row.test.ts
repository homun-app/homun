// C1 (fase linguaggio): il rendering di ListRow — la riga di elenco unica.
import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderHtml, parseHtml, findAll, textOf, type HtmlNode } from './render-helper'
import { ListRow } from '../components/ui/list-row'
import { Button } from '../components/ui/button'

const rootOf = (props: Record<string, unknown>): HtmlNode => {
  const tree = parseHtml(renderHtml(createElement(ListRow, { testId: 'riga-prova', ...props } as never)))
  return findAll(tree, (n) => n.attrs['data-testid'] === 'riga-prova')[0]!
}
/** The row's own element, with its handlers: the component has no hooks, so it is read without a page. */
const pressable = (node: unknown): { onKeyDown(e: object): void } | null => {
  const props = (node as { props?: { role?: string; children?: unknown } } | null)?.props
  if (!props) return null
  if (props.role === 'button') return props as never
  for (const child of [props.children].flat()) { const found = pressable(child); if (found) return found }
  return null
}
const cls = (props: Record<string, unknown>) => (rootOf(props).attrs.class ?? '').split(/\s+/)

describe('C1: ListRow — segno · titolo · sottotitolo · metadato · azione', () => {
  it('una riga ferma è una riga di impostazioni: respiro py-row-pad, nessun raggio; una che si apre ha il suo riquadro', () => {
    for (const segno of [undefined, '•']) {
      expect(cls({ titolo: 'x', segno })).toContain('py-row-pad')
      expect(cls({ titolo: 'x', segno })).not.toContain('rounded-field')
      for (const k of ['rounded-field', 'px-3', 'py-item-pad']) expect(cls({ titolo: 'x', segno, clickable: true })).toContain(k)
    }
  })

  it('il segno sta nella casa da 24 (il testo parte sempre dalla stessa ascissa); il sottotitolo è la riga grigia', () => {
    const root = rootOf({ titolo: 'Mattermost', segno: 'M', sottotitolo: 'Server MCP · sul Mac' })
    const casa = findAll(root, (n) => (n.attrs.class ?? '').includes('min-w-6'))[0]!
    expect(textOf(casa)).toBe('M')
    const sotto = findAll(root, (n) => (n.attrs.class ?? '').includes('text-small'))[0]!
    expect(textOf(sotto)).toBe('Server MCP · sul Mac')
    expect(sotto.attrs.class).toContain('text-muted-foreground')
  })

  it('il metadato è grigio, in text-small, e sta a destra; l\'azione dopo di lui', () => {
    const root = rootOf({ titolo: 'x', metadato: '2 min fa', azione: createElement(Button, { variant: 'secondary', size: 'sm' }, 'Apri') })
    const meta = findAll(root, (n) => textOf(n) === '2 min fa')[0]!
    expect(meta.attrs.class).toContain('text-small')
    expect(meta.attrs.class).toContain('text-muted-foreground')
    const azione = findAll(root, (n) => (n.attrs['data-slot'] ?? '') === 'button')[0]!
    expect(textOf(azione)).toBe('Apri')
    // riga ferma: 20 px (12 + 8) prima di ciò che sta a destra, una volta sola; riga che si apre: 12
    const k = (props: Record<string, unknown>, testo: string): string[] => (findAll(rootOf({ titolo: 'x', ...props }), (n) => n.tag === 'span' && textOf(n) === testo)[0]!.attrs.class ?? '').split(/\s+/)
    expect(k({ metadato: 'ieri', azione: 'Apri' }, 'ieri')).toContain('ml-2')
    expect(k({ metadato: 'ieri', azione: 'Apri' }, 'Apri')).not.toContain('ml-2')
    expect(k({ azione: 'Apri' }, 'Apri')).toContain('ml-2')
    expect(k({ azione: 'Apri', clickable: true }, 'Apri')).not.toContain('ml-2')
  })

  it('cliccabile: ruolo bottone, tasto, hover tenue SOLO dove si clicca', () => {
    const c = cls({ titolo: 'x', clickable: true })
    expect(c).toContain('cursor-pointer')
    expect(c).toContain('hover:bg-accent')
    const root = rootOf({ titolo: 'x', clickable: true })
    expect(root.attrs.role).toBe('button')
    expect(root.attrs.tabindex).toBe('0')
    expect(cls({ titolo: 'x' }).filter((k) => k.startsWith('hover:'))).toEqual([])
  })

  it('un tasto premuto su un pulsante dentro la riga è di quel pulsante: la riga si apre solo dal suo', () => {
    const open = vi.fn()
    const row = pressable(ListRow({ titolo: 'x', clickable: true, onClick: open, azione: 'Connetti' }))!
    const press = (inside: boolean): void => {
      const own = {}
      row.onKeyDown({ key: 'Enter', currentTarget: own, target: inside ? {} : own, preventDefault: () => undefined })
    }
    press(true); expect(open).not.toHaveBeenCalled()
    press(false); expect(open).toHaveBeenCalledTimes(1)
  })

  it('below sta SOTTO la riga, all\'ascissa del titolo (la casa vuota del segno, come la riga)', () => {
    const root = rootOf({ titolo: 'x', segno: 'M', below: 'il motivo per esteso' })
    const testo = textOf(root)
    expect(testo).toContain('il motivo per esteso')
    // nella riga sotto c'è la casa VUOTA da 24 del segno (aria-hidden), poi il testo alla sua ascissa
    const casaVuota = findAll(root, (n) => (n.attrs.class ?? '').split(' ').includes('w-6') && n.attrs['aria-hidden'] === 'true')
    expect(casaVuota.length).toBeGreaterThanOrEqual(1)
  })
})
