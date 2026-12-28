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
  return parseHtml(renderHtml(createElement(ComputerActivity, { agentId: 'bot', active: true, filter, onFilter: () => undefined })))
}

describe('Comandi', () => {
  const src = leggi('components/ComputerActivity.tsx')
  it('il comando esatto resta in monospazio nei dettagli, separato dal titolo leggibile', () => {
    const tree = activity()
    const rows = findAll(tree, (n) => n.attrs['data-testid'] === 'activity-row')
    expect(rows).toHaveLength(3)
    expect(textOf(rows[0]!)).toContain('Ha letto la cartellaRiuscito')
    for (const row of rows) {
      expect(row.attrs.role).toBe('button')
      expect(row.attrs.class).toContain('py-row-pad')
      expect(findAll(row, (n) => n.attrs.class?.includes('font-mono') ?? false)).toHaveLength(0)
      expect(findAll(row, (n) => n.attrs.class?.includes('tabular-nums') ?? false)).toHaveLength(1)
    }
    const details = findAll(tree, (n) => n.tag === 'details')[0]!
    expect(details.attrs.open).toBeUndefined()
    expect(textOf(details.children[0]!)).toBe('Mostra i comandi esatti')
    expect(details.children[1]!.text).toBe('ls -la\ncat x y')
    expect(details.children[1]!.attrs.class).toContain('font-mono')
  })

  it('niente spunta verde sulle righe riuscite (né l\'icona Check, né il verde dello stato)', () => {
    expect(src).not.toMatch(/\bCheck\b/)
    expect(src).not.toMatch(/text-chart-2/)
    expect(src).not.toMatch(/tone="ok"/)
  })

  it('usa i titoli condivisi e mostra l’autore sulla seconda riga', () => {
    expect(src).toContain('activityRowModel(item, agentId)')
    const tree = activity()
    const rows = findAll(tree, (n) => n.attrs['data-testid'] === 'activity-row')
    expect(textOf(rows[2]!)).toContain('Ha scritto listini.csv')
    const col = rows[1]!.children[0]!
    expect(textOf(col.children[0]!)).toBe('Ha unito i listini')
    expect(textOf(col.children[1]!)).toBe('Non riuscito · Anna')
    expect(col.children[1]!.attrs.class).toContain('text-muted-foreground')
    expect(col.children[1]!.attrs.class).not.toContain('bg-')
  })

  it('Errori conserva solo il comando non riuscito anche nei dettagli', () => {
    const tree = activity(null, 'errors')
    expect(findAll(tree, (n) => n.attrs['data-testid'] === 'activity-row')).toHaveLength(1)
    expect(textOf(tree)).not.toContain('ls -la')
    expect(textOf(tree)).toContain('cat x y')
    expect(findAll(tree, (n) => n.attrs.class?.includes('text-destructive') ?? false).map(textOf)).toEqual(['Non riuscito'])
  })

  it('C4: i giorni sono titoli piccoli, con l’elenco sotto', () => {
    const pezzoGiorno = '<Text size="caption" tone="muted" weight="medium" shrink={false}>'
    expect(src).toContain(pezzoGiorno)
    // il gruppo: titolo, gap-section-head, poi l'elenco a filo
    expect(src).toContain('<div key={g.key} className="flex flex-col gap-section-head">')
    expect(src).toContain('activityDayGroups(')
  })

  it('«Errori · N» sta sopra l\'elenco, non accanto alle voci di Computer: lì le tagliava', () => {
    const errors = (tree: ReturnType<typeof parseHtml>) => findAll(tree, (n) => n.attrs['data-testid'] === 'computer-activity-errors')
    expect(errors(activity()).map(textOf)).toHaveLength(1)
    expect(textOf(errors(activity())[0]!)).toContain('Errori')
    const pannello = leggi('components/ComputerPanel.tsx')
    expect(pannello.slice(pannello.indexOf('<header'), pannello.indexOf('</header>'))).not.toContain('FilterChips')
    // «errori» senza più errori mostra tutte le voci
    expect(src).toContain("activityDayGroups(filter === 'errors' && errorCount > 0 ? items.filter(isActivityError) : items)")
  })

  it('il dettaglio conserva comando, percorso, dimensione e codice di uscita', () => {
    const detail = (id: string) => findAll(activity(id), (n) => n.attrs['data-flat-row-detail'] !== undefined)[0]!
    expect(textOf(detail('b'))).toContain('cat x yCodice di uscita 1')
    expect(textOf(detail('c'))).toContain('Lavoro/listini.csv42 B')
    expect(detail('b').children[0]!.children[0]!.attrs.class).toContain('font-mono')
  })
})
