// Fase comandi leggibili (C3–C7): le decisioni dell'interfaccia che non
// devono tornare indietro — lette dal sorgente e dall'albero renderizzato
// statico (ambiente node: niente effect, così le righe si provano sulla
// funzione pura in lib/__tests__/activity-row.test.ts).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SRC } from './design-scan'
const leggi = (rel: string): string => readFileSync(join(SRC, rel), 'utf8')

describe('fase comandi leggibili: la scheda Comandi (C3–C6)', () => {
  const src = leggi('components/ComputerActivity.tsx')

  it('il titolo non è mai in monospazio: font-mono sta solo sui <pre> del dettaglio (comando intero, percorso, coda)', () => {
    const righeMono = src.split('\n').filter((l) => l.includes('font-mono'))
    expect(righeMono.length).toBeGreaterThan(0)
    for (const l of righeMono) expect(l, l).toMatch(/<pre className="[^"]*font-mono/)
  })

  it('niente spunta verde sulle righe riuscite (né l\'icona Check, né il verde dello stato)', () => {
    expect(src).not.toMatch(/\bCheck\b/)
    expect(src).not.toMatch(/text-chart-2/)
    expect(src).not.toMatch(/tone="ok"/)
  })

  it('la riga legge il modello condiviso ed è COMPATTA come tutte le righe del pannello (C8: 36, icona su L, titolo a 400 — prima la misura default, che faceva le righe a 56 col titolo a 500)', () => {
    expect(src).toContain("from '../lib/activity-row'")
    expect(src).toContain('activityRowModel(item, agentId)')
    expect(src).toContain('title={activityTitleText(row.title, (m) => i18n.t(m))}')
    expect(src).toContain('subtitle={row.by ?? undefined}')
    expect(src).toContain('<FlatRow\n                            size="compact"')
    expect(src).not.toContain('size="default"')
    // la vecchia pillola grigia del nome non c'è più
    expect(src).not.toMatch(/rounded-control bg-muted/)
  })

  it('lo stato: «errore» con il tono destructive, le altre parole in grigio, niente per le riuscite', () => {
    expect(src).toContain("import { activityDayGroups, activityRowModel, activityStateWord, activityTitleText, isActivityError, type ActivityRowState } from '../lib/activity-row'")
    expect(src).toContain('const statusBadge = (state: ActivityRowState) => {')
    expect(src).toContain('const word = activityStateWord(state)')
    expect(src).toContain('if (!word) return null')
    expect(src).toContain('<Text as="span" size="caption" tone={word.tone} shrink={false}>{i18n.t(word.label)}</Text>')
  })

  it('C4: i giorni con lo STESSO pezzo della Libreria del pannello (stesse classi, stesso spazio)', () => {
    const libreria = leggi('components/RightPanel.tsx')
    const pezzoGiorno = '<Text size="caption" tone="muted" weight="medium" shrink={false}>'
    expect(src).toContain(pezzoGiorno)
    expect(libreria).toContain(pezzoGiorno)
    // il gruppo: titolo, gap-section-head, poi l'elenco a filo — come in Libreria
    expect(src).toContain('<div key={g.key} className="flex flex-col gap-section-head">')
    expect(libreria).toContain('<div key={g.key} className="flex flex-col gap-section-head">')
    expect(src).toContain('activityDayGroups(')
  })

  it('C6/C8.3: niente terza riga di pillole — il filtro è UN interruttore «Errori · N» nella riga delle sotto-schede (l\'header di ComputerPanel)', () => {
    // nella scheda: la riga di pillole «Tutto · Errori» non c'è più; il filtro arriva dal pannello
    expect(src).not.toContain('FilterChipsRow')
    expect(src).not.toContain('FilterChipsScelta')
    expect(src).not.toContain('<Trans>Tutto</Trans>')
    expect(src).not.toContain('computer-activity-filters')
    expect(src).toContain('filter: ActivityFilter')
    // «errori» senza più errori mostra tutte le voci
    expect(src).toContain("activityDayGroups(filter === 'errors' && errorCount > 0 ? items.filter(isActivityError) : items)")
    expect(src).toContain('onErrorCountChange(r.items.filter(isActivityError).length)')
    // nel pannello: l'interruttore quiet sta nell\'header — solo nella scheda Comandi e solo con almeno un errore
    const pannello = leggi('components/ComputerPanel.tsx')
    expect(pannello).toContain("import { FilterChipsRow, FilterChipsScelta, FilterChipsInterruttore } from './ui/filter-chips'")
    expect(pannello).toContain("{tab === 'activity' && activityErrors > 0 && (")
    expect(pannello).toContain('<FilterChipsInterruttore\n            variant="quiet"\n            className="ml-auto"\n            active={activityFilter === \'errors\'}\n            count={activityErrors}')
    expect(pannello).toContain('<Trans>Errori</Trans>')
    const header = pannello.slice(pannello.indexOf('<header'), pannello.indexOf('</header>'))
    expect(header).toContain('<FilterChipsInterruttore')
    expect(header).not.toContain('<Trans>Tutto</Trans>')
  })

  it('C5: il dettaglio porta il comando intero, il percorso con la dimensione e il codice di uscita', () => {
    expect(src).toContain('<pre className="whitespace-pre-wrap break-all font-mono text-small">{item.text}</pre>')
    expect(src).toContain('{item.bytes !== null && item.bytes > 0 && <Text size="caption" tone="muted" shrink={false}>{formatSize(item.bytes)}</Text>}')
    expect(src).toContain('{item.exitCode !== null && item.exitCode !== 0 && (')
  })
})

describe('fase comandi leggibili: il gruppo Comandi del Riepilogo (C7)', () => {
  const pannello = leggi('components/RightPanel.tsx')
  const da = pannello.indexOf('<SummaryGroup id="commands"')
  const a = pannello.indexOf('<SummaryGroup id="computer"')
  expect(da).toBeGreaterThan(0)
  expect(a).toBeGreaterThan(da)
  const gruppo = pannello.slice(da, a)

  it('il titolo e lo stato vengono dalla stessa funzione della scheda Comandi', () => {
    expect(pannello).toContain("import { activityRowModel, activityStateWord, activityTitleText } from '../lib/activity-row'")
    expect(gruppo).toContain('const row = activityRowModel(cmd, agentId)')
    expect(gruppo).toContain('title={activityTitleText(row.title, (m) => i18n.t(m))}')
    expect(gruppo).toContain('const word = activityStateWord(row.state)')
    expect(gruppo).toContain('{word && <Text as="span" size="caption" tone={word.tone} shrink={false}>{i18n.t(word.label)}</Text>}')
  })

  it('niente monospazio, niente spunta e niente icona di errore: il comando grezzo non si mostra', () => {
    expect(gruppo).not.toContain('font-mono')
    expect(gruppo).not.toMatch(/lucide-check|<Check\b/)
    expect(gruppo).not.toContain('<XCircle')
    expect(gruppo).not.toMatch(/\{cmd\.text\}/)
  })
})
