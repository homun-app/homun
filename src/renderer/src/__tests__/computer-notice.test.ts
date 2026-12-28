// Fase avviso-motore (AM3): l'avviso del pannello del bot in modalità box è
// PURO (lib/computer-notice.ts): dallo stato del motore e dalla fase della
// preparazione dice se c'è un avviso e quale. Un caso per riga. Il primo è
// il DIFETTO del 10/12: Apple pronto e Docker spento NON è un problema — il
// pannello diceva «Per il computer dei bot serve Docker Desktop» con il box
// che girava col motore di Apple.
import './render-helper-install'
import { createElement } from 'react'
import { findAll, parseHtml, renderHtml, setStoreStateForRender, textOf } from './render-helper'
import { describe, expect, it, beforeAll, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { i18n } from '@lingui/core'
import { itCatalogEntries } from './po-helper'
import { computerNotice, DOCKER_DESKTOP_URL } from '../lib/computer-notice'
import { engineStatusText, type EngineRowAction } from '../lib/engine-status'
import type { BoxSetupPhase, EngineStatusInfo } from '../../../shared/types'

vi.mock('../components/ComputerTerminal', () => ({ ComputerTerminal: () => null }))
const { ComputerPanel } = await import('../components/ComputerPanel')
const { useStore } = await import('../store')

/** Il motore Apple in uso (scelto dall'auto, o esplicito), pronto. */
const apple = (patch: Partial<EngineStatusInfo> = {}): EngineStatusInfo => ({
  setting: 'auto', chosen: 'apple-container', appleState: 'ready', dockerRunning: false, testPrefixInvalid: false, ...patch
})
/** Il motore scelto è Docker. */
const docker = (patch: Partial<EngineStatusInfo> = {}): EngineStatusInfo => ({
  setting: 'docker', chosen: 'docker', appleState: 'ready', dockerRunning: true, testPrefixInvalid: false, ...patch
})
/** L'avviso del MOTORE (fallisce se non è quello: niente, o il testo di Docker). */
const motore = (st: EngineStatusInfo, fase: BoxSetupPhase | null = null) => {
  const n = computerNotice(st, fase)
  if (n.kind !== 'engine') throw new Error(`atteso l'avviso del motore, ottenuto: ${n.kind}`)
  return n
}
/** L'azione dell'avviso del motore (undefined se l'avviso non è quello). */
const azione = (st: EngineStatusInfo, fase: BoxSetupPhase | null): EngineRowAction | undefined => {
  const n = computerNotice(st, fase)
  return n.kind === 'engine' ? n.action : undefined
}

beforeAll(() => {
  i18n.load('it', itCatalogEntries())
  i18n.activate('it')
})

describe('AM1: computerNotice — l’avviso del pannello dallo stato VERO del motore (pura)', () => {
  it('il difetto del 10/12: Apple PRONTO e Docker SPENTO → NESSUN avviso (il pannello diceva «serve Docker Desktop»)', () => {
    expect(computerNotice(apple({ dockerRunning: false }), null)).toEqual({ kind: 'none' })
    expect(i18n.t(engineStatusText(apple({ dockerRunning: false })).text)).toBe('Pronto (Apple container)')
  })

  it('Apple spento → «Spento» con l’azione «Accendi»', () => {
    const n = motore(apple({ appleState: 'stopped' }))
    expect(i18n.t(n.text)).toBe('Spento')
    expect(n.action).toBe('start')
  })

  it('Apple senza kernel → «Manca il sistema Linux consigliato da Apple» con l’azione «Installa il sistema»', () => {
    const n = motore(apple({ appleState: 'kernel-missing' }))
    expect(i18n.t(n.text)).toBe('Manca il sistema Linux consigliato da Apple')
    expect(n.action).toBe('kernel')
  })

  it('Apple da installare → «Da installare: serve macOS 26 o successivo» con l’azione «Installa»', () => {
    const n = motore(apple({ appleState: 'not-installed' }))
    expect(i18n.t(n.text)).toBe('Da installare: serve macOS 26 o successivo')
    expect(n.action).toBe('install')
  })

  it('preparazione in ERRORE → le parole restano, ma niente «Installa» (OBR4: fa la stessa cosa di «Riprova»)', () => {
    const daInstallare = apple({ appleState: 'not-installed' })
    const n = motore(daInstallare, 'error')
    expect(i18n.t(n.text)).toBe('Da installare: serve macOS 26 o successivo')
    expect(n.action).toBeNull()
    // fuori dall'errore «Installa» resta (mai partita, in corsa, annullata)
    for (const fase of ['idle', 'downloading', 'cancelled'] as const) {
      expect(azione(daInstallare, fase), fase).toBe('install')
    }
    // «Accendi» e «Installa il kernel» non sono la preparazione: restano anche nell'errore
    expect(azione(apple({ appleState: 'stopped' }), 'error')).toBe('start')
    expect(azione(apple({ appleState: 'kernel-missing' }), 'error')).toBe('kernel')
  })

  it('Apple non supportato → «Serve macOS 26 o successivo, con chip Apple», senza azione', () => {
    const n = motore(apple({ appleState: 'unsupported', chosen: null }))
    expect(i18n.t(n.text)).toBe('Serve macOS 26 o successivo, con chip Apple')
    expect(n.action).toBeNull()
  })

  it('Docker scelto e FERMO → il testo di Docker, col link a docker.com (l’unico caso in cui si nomina)', () => {
    const n = computerNotice(docker({ dockerRunning: false }), null)
    if (n.kind !== 'docker') throw new Error(`atteso l'avviso di Docker, ottenuto: ${n.kind}`)
    expect(i18n.t(n.text)).toBe('Per il computer dei bot serve Docker Desktop: installalo e aprilo, poi Riprova.')
    expect(i18n.t(n.linkLabel)).toBe('docker.com')
    expect(n.url).toBe('https://www.docker.com/products/docker-desktop/')
    expect(DOCKER_DESKTOP_URL).toBe(n.url)
  })

  it('Docker scelto e PRONTO → nessun avviso', () => {
    expect(computerNotice(docker(), null)).toEqual({ kind: 'none' })
  })

  it('stato non ancora letto (null) → nessun avviso: mai un lampo di quello sbagliato all’apertura', () => {
    expect(computerNotice(null, null)).toEqual({ kind: 'none' })
    expect(computerNotice(null, 'error')).toEqual({ kind: 'none' })
  })
})

describe('AM1: l’avviso dice le STESSE parole della riga delle Impostazioni (nessuna parola duplicata)', () => {
  it('Apple non pronto, anche con l’auto che non ha scelto nulla (chosen null): le parole e l’azione di engineStatusText', () => {
    for (const appleState of ['stopped', 'kernel-missing', 'not-installed', 'unsupported'] as const) {
      for (const chosen of ['apple-container', null]) {
        const st = apple({ appleState, chosen })
        const riga = engineStatusText(st)
        const n = motore(st)
        expect(n.text.id, appleState).toBe(riga.text.id)
        expect(n.action, appleState).toBe(riga.action)
        // nel motore Apple Docker non si nomina mai
        expect(i18n.t(n.text), appleState).not.toMatch(/docker/i)
      }
    }
  })

  it('«pronto» si decide UNA volta: con Apple pronto l’avviso non c’è qualunque cosa faccia Docker', () => {
    expect(computerNotice(apple({ dockerRunning: true }), null)).toEqual({ kind: 'none' })
    // e con Apple spento Docker acceso non lo tiene buono: l'auto sceglie Apple (BX1)
    expect(azione(apple({ appleState: 'stopped', dockerRunning: true }), null)).toBe('start')
  })
})

describe('AM2: il pannello usa la funzione (guardia sul sorgente: lo stato lo carica un effect, che nel render statico non gira)', () => {
  const SRC = readFileSync(fileURLToPath(new URL('../components/ComputerPanel.tsx', import.meta.url)), 'utf8')

  it('l’avviso viene da computerNotice, con la fase della preparazione dello store; in modalità host non c’è', () => {
    expect(SRC).toContain('computerNotice(engine, boxSetup?.phase ?? null)')
    expect(SRC).toContain("boxMode ? computerNotice(")
    expect(SRC).toContain("api.settingsGet<string>('sandbox.mode', 'host')")
  })

  it('i bottoni sono quelli delle Impostazioni: «Accendi», «Installa il kernel» (con la conferma), «Installa» (la preparazione dello store)', () => {
    expect(SRC).toContain("what === 'start' ? api.boxEngineStart() : api.boxEngineKernelInstall()")
    expect(SRC).toContain('window.confirm(')
    expect(SRC).toContain('void boxSetupStart()')
    expect(SRC).toContain('data-testid="computer-engine-start"')
    expect(SRC).toContain('data-testid="computer-engine-kernel"')
    expect(SRC).toContain('data-testid="computer-engine-install"')
  })

  it('«Riprova» c’è sempre e rilegge lo stato; mentre un’azione corre i bottoni sono disattivati, alla fine lo stato si rilegge', () => {
    expect(SRC).toContain('data-testid="computer-engine-retry"')
    expect(SRC).toContain('onClick={readEngineStatus}')
    expect(SRC).toContain('disabled={busy || reading}')
    // le due azioni rileggono lo stato alla fine (setBusy(false) e readEngineStatus nello stesso finally)
    expect(SRC.match(/setBusy\(false\)\s+readEngineStatus\(\)/g)?.length).toBe(2)
  })

  it('le schede disponibili seguono l’ordine del computer, con titolo e chiusura fuori dal pannello', () => {
    setStoreStateForRender(useStore, {
      agents: [{ id: 'a', name: 'Ricerche' }], computerPanel: { open: true, tab: 'activity', mode: 'view' }
    })
    const tree = parseHtml(renderHtml(createElement(ComputerPanel, { agentId: 'a', onClose: () => undefined, initial: { screen: true, terminal: true } })))
    const header = findAll(tree, (n) => n.tag === 'header')[0]!
    expect(header.attrs.class).toContain('panel-edge')
    expect(header.attrs.class).toContain('py-3')
    expect(textOf(header)).toContain('Computer del bot')
    const group = findAll(header, (n) => n.attrs.role === 'radiogroup')[0]!
    expect(group.attrs.class).toContain('rounded-segment')
    const buttons = findAll(group, (n) => n.attrs.role === 'radio')
    expect(buttons.map(textOf)).toEqual(['Schermo', 'File', 'Comandi', 'Terminale'])
    expect(buttons.map((b) => b.attrs['aria-checked'])).toEqual(['false', 'false', 'true', 'false'])
    expect(findAll(header, (n) => n.attrs['aria-label'] === 'Chiudi')).toHaveLength(1)
    const panel = parseHtml(renderHtml(createElement(ComputerPanel, { agentId: 'a', embedded: true, onClose: () => undefined, initial: { screen: false, terminal: false } })))
    expect(findAll(panel, (n) => n.attrs['aria-label'] === 'Torna indietro')).toHaveLength(1)
    expect(textOf(panel)).toMatch(/^Computer di RicercheFileComandi/)
    expect(textOf(panel)).toContain('Il computer di Ricerche è uno solo: qui vedi anche file e comandi delle altre sue chat.')
    // until it knows which ones there are it shows none: they never arrive one after the other
    const unread = parseHtml(renderHtml(createElement(ComputerPanel, { agentId: 'a', embedded: true, onClose: () => undefined })))
    expect(findAll(unread, (n) => n.attrs.role === 'radio')).toHaveLength(0)
  })
})
