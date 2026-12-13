// OB4 (fase onboarding-b): la preparazione in background DOPO la guida —
// una riga discreta nel pannello del bot principale, sotto «Computer»:
// «In preparazione… N%» mentre scarica (o senza percentuale nelle altre
// fasi), «Serve la tua password: Apri l'installazione» sull'attesa
// dell'Installer (il bottone RIAPRE l'installazione).
// A3.6 (fase aspetto): da PRONTA la riga non c'è più — lo dice la riga del
// Computer qui sopra; c'è SOLO mentre prepara o se la preparazione è fallita
// (l'errore in parole e «Riprova»).
// Render statico del componente VERO col store.
import './render-helper-install'
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, parseHtml, findAll } from './render-helper'
import { useStore } from '../store'
import type { BoxSetupState } from '../../../shared/types'

const { ComputerPrepRow } = await import('../components/ComputerPrepRow')

const setupState = (patch: Partial<BoxSetupState>): BoxSetupState => ({
  phase: 'idle', bytes: null, total: null, buildPhase: null, error: null, startedAt: null, skipped: [], phaseStartedAt: null,
  neededBytes: 3_400_000_000, ...patch
})

const byTestId = (tree: ReturnType<typeof parseHtml>, testId: string) =>
  findAll(tree, (n) => n.attrs['data-testid'] === testId)

const textOf = (n: ReturnType<typeof parseHtml>): string =>
  findAll(n, () => true).map((x) => x.text ?? '').join(' ')

const renderRow = (boxSetup: BoxSetupState | null, boxInUse: boolean | null = null): { html: string; tree: ReturnType<typeof parseHtml> } => {
  setStoreStateForRender(useStore, { boxSetup, boxInUse })
  const html = renderHtml(createElement(ComputerPrepRow))
  return { html, tree: parseHtml(html) }
}

describe('OB4: la riga della preparazione nel pannello del bot', () => {
  it('scarico: «In preparazione…» con la percentuale', () => {
    const { html } = renderRow(setupState({ phase: 'downloading', bytes: 250, total: 1000 }))
    expect(html).toContain('In preparazione… 25%')
  })

  it('le altre fasi che corrono: «In preparazione…» senza percentuale', () => {
    for (const phase of ['checking-space', 'verifying', 'starting-service', 'installing-kernel', 'building-image'] as const) {
      expect(renderRow(setupState({ phase })).html, phase).toContain('In preparazione…')
    }
  })

  it('attesa dell\'Installer: «Serve la tua password» col bottone «Apri l\'installazione»', () => {
    const { html, tree } = renderRow(setupState({ phase: 'awaiting-installer' }))
    expect(html).toContain('Serve la tua password')
    expect(byTestId(tree, 'bot-prep-open-installer').length).toBe(1)
    expect(html).toContain('Apri l’installazione')
  })

it('A3.6: a fine preparazione NESSUNA riga — non c\'è più il doppio «In attesa» / «Pronto»: lo dice la riga del Computer', () => {
    for (const boxInUse of [undefined, null, false, true]) {
      const { html, tree } = renderRow(setupState({ phase: 'ready' }), boxInUse)
      expect(html, String(boxInUse)).not.toContain('Pronto')
      expect(byTestId(tree, 'bot-prep-row').length, String(boxInUse)).toBe(0)
    }
  })

it('A3.6: preparazione FALLITA → la riga c\'è: l\'errore in parole e «Riprova» che riprova davvero', () => {
    const { html, tree } = renderRow(setupState({ phase: 'error', error: { phase: 'downloading', code: 'net', message: 'Rete assente' } }))
    const rows = byTestId(tree, 'bot-prep-row')
    expect(rows.length).toBe(1)
    expect(rows[0]!.attrs['data-prep-state']).toBe('failed')
    expect(html).not.toContain('In preparazione')
    expect(textOf(rows[0]!)).toContain('Rete assente')
    expect(html).toContain('Riprova')
    expect(byTestId(tree, 'bot-prep-retry').length).toBe(1)
    // senza messaggio dell'errore resta una frase sua, mai una riga vuota
    expect(textOf(renderRow(setupState({ phase: 'error' })).tree)).toContain('Preparazione non riuscita')
  })

it('MB4 (vale anche per l\'errore): computer del bot NON in uso → NESSUNA riga, nemmeno di errore (niente contraddizione con «Non in uso»)', () => {
    const { html, tree } = renderRow(setupState({ phase: 'error', error: { phase: 'downloading', code: 'net', message: 'Rete assente' } }), false)
    expect(html).not.toContain('Riprova')
    expect(byTestId(tree, 'bot-prep-row').length).toBe(0)
  })

  it('senza preparazione (o annullata): NESSUNA riga — niente rumore', () => {
    expect(renderRow(null).html).not.toContain('In preparazione')
    expect(renderRow(setupState({ phase: 'idle' })).html).not.toContain('In preparazione')
    expect(renderRow(setupState({ phase: 'cancelled' })).html).not.toContain('In preparazione')
  })
})
