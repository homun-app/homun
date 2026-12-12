// R10 (fase ritocchi-beta31): funzioni pure di stato del controllo dello schermo
// condivise tra scheda Computer (BotScreen) e finestra staccata (PipView):
// un solo controllore alla volta, stesse regole e stesse parole.
import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { callsOf } from './render-helper-install'
import * as BotScreenMod from '../components/BotScreen'

describe('R10: funzioni di stato del controllo dello schermo (pure)', () => {
  const isBusy = (BotScreenMod as Record<string, unknown>).isAgentBusyForControl as (s: string | null | undefined) => boolean
  const offer = (BotScreenMod as Record<string, unknown>).screenControlOffer as (p: {
    surface: 'panel' | 'pip'
    pipOpenForAgent: boolean
    browserConnected: boolean
    mode: 'view' | 'control'
    busy: boolean
  }) => string
  const controller = (BotScreenMod as Record<string, unknown>).activeScreenController as (p: {
    pipOpenForAgent: boolean
    panelMode: 'view' | 'control'
    pipMode: 'view' | 'control'
  }) => string
  const startControl = (BotScreenMod as Record<string, unknown>).startScreenControl as (
    agentId: string,
    busy: boolean,
    openControl: () => Promise<void>
  ) => Promise<void>

  it('esporta le funzioni di stato condivise', () => {
    expect(typeof isBusy).toBe('function')
    expect(typeof offer).toBe('function')
    expect(typeof controller).toBe('function')
    expect(typeof startControl).toBe('function')
  })

  it('isAgentBusyForControl riconosce i tre stati occupati e nient\'altro', () => {
    expect(isBusy('thinking')).toBe(true)
    expect(isBusy('running')).toBe(true)
    expect(isBusy('paused-for-approval')).toBe(true)
    expect(isBusy('idle')).toBe(false)
    expect(isBusy('offline')).toBe(false)
    expect(isBusy(undefined)).toBe(false)
    expect(isBusy(null)).toBe(false)
  })

  it('con PiP chiusa: solo la scheda Computer offre il controllo (take / stop-and-take / done)', () => {
    expect(offer({ surface: 'panel', pipOpenForAgent: false, browserConnected: true, mode: 'view', busy: false })).toBe('take')
    expect(offer({ surface: 'panel', pipOpenForAgent: false, browserConnected: true, mode: 'view', busy: true })).toBe('stop-and-take')
    expect(offer({ surface: 'panel', pipOpenForAgent: false, browserConnected: false, mode: 'view', busy: false })).toBe('none')
    expect(offer({ surface: 'panel', pipOpenForAgent: false, browserConnected: true, mode: 'control', busy: false })).toBe('done')
    expect(offer({ surface: 'panel', pipOpenForAgent: false, browserConnected: false, mode: 'control', busy: false })).toBe('done')
    expect(offer({ surface: 'pip', pipOpenForAgent: false, browserConnected: true, mode: 'view', busy: false })).toBe('none')
  })

  it('con PiP aperta: SOLO la PiP offre il controllo, la scheda Computer non lo offre mai (un solo controllore)', () => {
    expect(offer({ surface: 'pip', pipOpenForAgent: true, browserConnected: true, mode: 'view', busy: false })).toBe('take')
    expect(offer({ surface: 'pip', pipOpenForAgent: true, browserConnected: true, mode: 'view', busy: true })).toBe('stop-and-take')
    expect(offer({ surface: 'pip', pipOpenForAgent: true, browserConnected: false, mode: 'view', busy: false })).toBe('none')
    expect(offer({ surface: 'pip', pipOpenForAgent: true, browserConnected: true, mode: 'control', busy: false })).toBe('done')
    // la scheda Computer non offre MAI né «Prendi il controllo» né «Ho finito» mentre lo schermo è nella PiP
    expect(offer({ surface: 'panel', pipOpenForAgent: true, browserConnected: true, mode: 'view', busy: false })).toBe('none')
    expect(offer({ surface: 'panel', pipOpenForAgent: true, browserConnected: true, mode: 'view', busy: true })).toBe('none')
    expect(offer({ surface: 'panel', pipOpenForAgent: true, browserConnected: true, mode: 'control', busy: false })).toBe('none')
  })

  it('activeScreenController garantisce al massimo un controllore alla volta', () => {
    expect(controller({ pipOpenForAgent: false, panelMode: 'view', pipMode: 'view' })).toBe('none')
    expect(controller({ pipOpenForAgent: false, panelMode: 'control', pipMode: 'view' })).toBe('panel')
    expect(controller({ pipOpenForAgent: false, panelMode: 'view', pipMode: 'control' })).toBe('none')
    expect(controller({ pipOpenForAgent: true, panelMode: 'view', pipMode: 'view' })).toBe('none')
    expect(controller({ pipOpenForAgent: true, panelMode: 'view', pipMode: 'control' })).toBe('pip')
    expect(controller({ pipOpenForAgent: true, panelMode: 'control', pipMode: 'control' })).toBe('pip')
    expect(controller({ pipOpenForAgent: true, panelMode: 'control', pipMode: 'view' })).toBe('none')
  })

  it('startScreenControl interrompe il bot prima di aprire il controllo SOLO se è occupato', async () => {
    const open1 = vi.fn(async () => undefined)
    await startControl('bot-1', false, open1)
    expect(callsOf('interrupt')).toHaveLength(0)
    expect(open1).toHaveBeenCalledTimes(1)

    const order: string[] = []
    const open2 = vi.fn(async () => { order.push('open') })
    await startControl('bot-1', true, open2)
    expect(callsOf('interrupt').map((c) => c.args)).toEqual([['bot-1']])
    expect(open2).toHaveBeenCalledTimes(1)
    expect(order).toEqual(['open'])
  })
})
