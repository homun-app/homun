import './render-helper-install'
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderHtml, parseHtml, textOf } from './render-helper'
import { MemoryEngineNotice } from '../components/MemoryEngineNotice'

const render = (engine: Parameters<typeof MemoryEngineNotice>[0]['engine']): string =>
  textOf(parseHtml(renderHtml(createElement(MemoryEngineNotice, { engine }))))
const PRIMA = 'Motore della memoria non disponibile. Le memorie non si leggono né si scrivono finché non torna.'

describe('E1: l’avviso del motore della memoria', () => {
  it('col motivo space dice quanto liberare, in GB per eccesso: «…liberane 2 GB»', () => {
    expect(render({ available: false, reason: 'space', neededBytes: 1_500_000_000 })).toBe(
      'Spazio sul disco insufficiente. La memoria resta invariata. Libera 2 GB per aggiornarla in sicurezza.'
    )
    expect(render({ available: false, reason: 'space', neededBytes: 7_000_000_001 })).toBe(
      'Spazio sul disco insufficiente. La memoria resta invariata. Libera 8 GB per aggiornarla in sicurezza.'
    )
  })

  it('meno di un GB, o un valore che non arriva, si dice 1 GB (mai 0)', () => {
    expect(render({ available: false, reason: 'space', neededBytes: 1 })).toMatch(/Libera 1 GB per aggiornarla in sicurezza\.$/)
    expect(render({ available: false, reason: 'space' })).toMatch(/Libera 1 GB per aggiornarla in sicurezza\.$/)
  })

  it('gli altri motivi restano la frase di prima (il motore non c’è), col motivo o senza', () => {
    for (const reason of ['module', 'open', 'closed', undefined] as const) {
      expect(render({ available: false, ...(reason ? { reason } : {}) })).toBe(PRIMA)
    }
  })

  it('col motore disponibile non disegna nulla', () => {
    expect(renderHtml(createElement(MemoryEngineNotice, { engine: { available: true, version: '0.6.19-beta.1' } }))).toBe('')
  })

  // E3: una cella aggiornata da un Engramma più recente del .node (SCHEMA_TOO_NEW)
  it('E3: col motivo schema-too-new dice di aggiornare Homun — è la memoria che non si tocca, non lui', () => {
    expect(render({ available: false, reason: 'schema-too-new' })).toBe(
      'Una versione più recente di Engramma ha aggiornato questa memoria. La memoria resta invariata. Aggiorna Homun per aprirla.'
    )
  })

  it('la sezione Memoria mostra l’avviso al posto del testo fisso di prima', () => {
    const src = readFileSync(join(import.meta.dirname, '..', 'components', 'MemoryPanel.tsx'), 'utf8')
    expect(src).toContain('<MemoryEngineNotice engine={overview.engine} />')
    // il testo fisso non resta due volte: vive nel componente dell'avviso
    expect(src).not.toContain('Motore della memoria non disponibile')
  })
})
