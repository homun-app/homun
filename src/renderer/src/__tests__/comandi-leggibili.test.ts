import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import './render-helper-install'
import { createElement } from 'react'
import { parseHtml, renderHtml, findAll, textOf } from './render-helper'
import type { ActivityItem } from '../../../shared/types'
import { describe, expect, it, vi } from 'vitest'
import { SRC } from './design-scan'
const leggi = (rel: string): string => readFileSync(join(SRC, rel), 'utf8')

const data = vi.hoisted(() => ({ items: [] as ActivityItem[], expanded: null as string | null }))
vi.mock('react', async (orig) => {
  const react = await orig<typeof import('react')>()
  return { ...react, useState: (v: unknown) => react.useState(Array.isArray(v) ? data.items : v === null ? data.expanded : v) }
})

const { ComputerActivity } = await import('../components/ComputerActivity')
function activity(expanded: string | null = null, filter: 'all' | 'errors' = 'all') {
  const command: ActivityItem = {
    id: 'a', source: 'shell', agentId: 'bot', agentName: 'Ricerca', actor: 'bot', kind: 'shell',
    text: 'ls -la', description: 'Ha letto la cartella', status: 'done', exitCode: 0,
    startedAt: Date.now(), finishedAt: Date.now(), bytes: null
  }
  data.items = [
    command,
    { ...command, id: 'b', agentId: 'other', agentName: 'Anna', description: 'Ha unito i listini', text: 'cat x y', exitCode: 1 },
    { ...command, id: 'c', source: 'action', kind: 'write_file', text: 'Lavoro/listini.csv', status: 'ok', bytes: 42 }
  ]
  data.expanded = expanded
  return parseHtml(renderHtml(createElement(ComputerActivity, { agentId: 'bot', active: true, filter, onFilter: () => undefined, initial: [] })))
}

describe('Comandi', () => {
  const src = leggi('components/ComputerActivity.tsx')
  it('una riga per comando, con le parole leggibili; il comando esatto si apre sotto la sua riga', () => {
    const rows = findAll(activity(), (n) => n.attrs['data-testid'] === 'activity-row')
    expect(rows.map((n) => n.attrs['data-state'])).toEqual(['ok', 'error', 'ok'])
    expect(textOf(rows[0]!)).toMatch(/^Ha letto la cartella/)
    expect(textOf(activity())).not.toContain('ls -la')
    const open = findAll(activity('a'), (n) => (n.attrs.class ?? '').includes('font-mono') && textOf(n).includes('ls -la'))
    expect(open.length).toBeGreaterThan(0)
  })

  it('niente spunta verde sulle righe riuscite (né l\'icona Check, né il verde dello stato)', () => {
    expect(src).not.toMatch(/\bCheck\b/)
    expect(src).not.toMatch(/text-chart-2/)
    expect(src).not.toMatch(/tone="ok"/)
  })

  it('usa i titoli condivisi e dice chi è stato, se non è lui', () => {
    const tree = activity()
    const rows = findAll(tree, (n) => n.attrs['data-testid'] === 'activity-row')
    expect(textOf(rows[2]!)).toContain('Ha scritto listini.csv')
    expect(findAll(tree, (n) => n.attrs['data-testid'] === 'activity-author').map(textOf)).toEqual(['Anna,'])
  })

  it('«Solo errori» tiene soltanto il comando non riuscito, e senza errori non c’è', () => {
    const tree = activity(null, 'errors')
    expect(findAll(tree, (n) => n.attrs['data-testid'] === 'activity-row')).toHaveLength(1)
    expect(textOf(tree)).toContain('Ha unito i listini')
    const toggle = findAll(tree, (n) => n.attrs['data-testid'] === 'computer-activity-errors')
    expect(toggle.map(textOf)).toEqual(['Solo errori · 1'])
    expect(toggle[0]!.attrs['aria-pressed']).toBe('true')
  })

  it('il dettaglio conserva comando, percorso, dimensione e codice di uscita', () => {
    expect(textOf(activity('b'))).toMatch(/cat x y[\s\S]*Codice di uscita 1/)
    expect(textOf(activity('c'))).toMatch(/Lavoro\/listini\.csv[\s\S]*42 B/)
  })
})
