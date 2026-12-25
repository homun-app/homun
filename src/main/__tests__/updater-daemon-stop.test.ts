// Fase aggiorna-daemon (AD1–AD3): durante l'installazione di un aggiornamento
// il daemon si ferma e NESSUNO lo riaccende (né DaemonClient con la sua
// riconnessione automatica, né ensureDaemonRunning con uno spawn diretto).
// Client ws, spawn e AppUpdater finti: nessun processo vero, nessuna rete.
import { describe, expect, it, afterEach, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { AppUpdater } from 'electron-updater'
import {
  DaemonClient,
  ensureDaemonRunning,
  isInstallingUpdate,
  setInstallingUpdate,
  type WsLike
} from '../daemon-client'
import {
  INSTALL_QUIT_TIMEOUT_MS,
  initUpdater,
  injectUpdaterForTests,
  installAfterDaemonStopped,
  setUpdaterDaemonStopper,
  setUpdaterLifecycleLog,
  testUpdateInstallFromEnv
} from '../updater'
import type { LifecycleFields, LifecycleLine } from '../lifecycle-log'
import { serializeHelloOk } from '../../daemon/rpc'
import type { DaemonInfo } from '../../daemon/daemon-files'

const INDEX_SRC = readFileSync(fileURLToPath(new URL('../index.ts', import.meta.url)), 'utf8')
const UPDATER_SRC = readFileSync(fileURLToPath(new URL('../updater.ts', import.meta.url)), 'utf8')

class FakeWs implements WsLike {
  isConnected = false
  constructor(private readonly opts: { onText: (t: string) => void; onClose: () => void }) {}
  async connect(): Promise<void> { this.isConnected = true }
  send(text: string): void {
    if (text.includes('"hello"')) this.opts.onText(serializeHelloOk(true))
  }
  close(): void {
    this.isConnected = false
    this.opts.onClose()
  }
  drop(): void {
    this.isConnected = false
    this.opts.onClose()
  }
}

function makeFakeNet() {
  const sockets: FakeWs[] = []
  const info: DaemonInfo = { pid: 4242, port: 12345, token: 'tok', startedAt: 1 }
  const ensure = vi.fn(async () => info)
  const makeWs = (opts: { onText: (t: string) => void; onClose: () => void }): WsLike => {
    const ws = new FakeWs(opts)
    sockets.push(ws)
    return ws
  }
  return { sockets, ensure, makeWs }
}

function makeFakeLifecycle() {
  const entries: Array<{ event: string; fields?: LifecycleFields }> = []
  const log: LifecycleLine = {
    line(event, fields) {
      entries.push({ event, fields })
    },
    sinceBoot() {
      return 1234
    }
  }
  return { entries, log }
}

function makeFakeUpdater(onQuitAndInstall?: () => void) {
  const emitter = new EventEmitter()
  const quitAndInstall = vi.fn(() => { onQuitAndInstall?.() })
  const updater = Object.assign(emitter, {
    allowPrerelease: false,
    autoDownload: true,
    autoInstallOnAppQuit: true,
    currentVersion: { version: '0.3.1001-beta.29' },
    checkForUpdates: vi.fn(async () => ({ updateInfo: null })),
    quitAndInstall
  })
  return { updater: updater as unknown as AppUpdater, emitter, quitAndInstall }
}

afterEach(() => {
  vi.useRealTimers()
  injectUpdaterForTests()
  setInstallingUpdate(false)
  setUpdaterLifecycleLog(null)
  setUpdaterDaemonStopper({
    stopClient: () => undefined,
    stopDaemon: async () => true,
    waitDaemonExit: async () => true,
    resumeClient: () => undefined
  })
})

describe('AD1/AD3: stato «installo» su DaemonClient ed ensureDaemonRunning', () => {
  it('nello stato «installo», una chiusura della connessione NON chiama ensure né spawn, nemmeno dopo RECONNECT_DELAY_MS', async () => {
    vi.useFakeTimers()
    const net = makeFakeNet()
    const client = new DaemonClient({ makeWs: net.makeWs, ensure: net.ensure })
    await client.start()
    expect(net.ensure).toHaveBeenCalledTimes(1)

    setInstallingUpdate(true)
    // anche senza chiamare stop(), lo stato «installo» blocca ogni riconnessione
    net.sockets[0]!.drop()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(net.ensure).toHaveBeenCalledTimes(1)
    expect(net.sockets).toHaveLength(1)

    // e una chiamata RPC durante l'installazione rifiuta senza lanciare ensure
    await expect(client.call('settings:get', ['ui.language'])).rejects.toThrow(/aggiornamento in corso/)
    expect(net.ensure).toHaveBeenCalledTimes(1)

    // anche ensureDaemonRunning chiamato direttamente NON fa spawn
    const spawnFn = vi.fn()
    await expect(
      ensureDaemonRunning(undefined, { spawnFn: spawnFn as unknown as typeof import('node:child_process').spawn })
    ).rejects.toThrow(/aggiornamento in corso/)
    expect(spawnFn).not.toHaveBeenCalled()

    client.stop()
  })

  it('nello stato «installo», un timer di riconnessione già pianificato prima dell\'aggiornamento NON chiama ensure', async () => {
    vi.useFakeTimers()
    const net = makeFakeNet()
    const client = new DaemonClient({ makeWs: net.makeWs, ensure: net.ensure })
    await client.start()
    expect(net.ensure).toHaveBeenCalledTimes(1)

    // la socket cade PRIMA dello stato «installo»: pianifica setTimeout(2000)
    net.sockets[0]!.drop()
    // poi parte l'aggiornamento prima che scada RECONNECT_DELAY_MS
    setInstallingUpdate(true)
    await vi.advanceTimersByTimeAsync(5000)

    expect(net.ensure).toHaveBeenCalledTimes(1)
    expect(net.sockets).toHaveLength(1)
    client.stop()
  })

  it('fuori dallo stato «installo», la riconnessione automatica chiama ensure come sempre', async () => {
    vi.useFakeTimers()
    const net = makeFakeNet()
    const client = new DaemonClient({ makeWs: net.makeWs, ensure: net.ensure })
    const events: string[] = []
    client.onEvent((e) => events.push(e.type))

    await client.start()
    expect(net.ensure).toHaveBeenCalledTimes(1)
    expect(isInstallingUpdate()).toBe(false)

    net.sockets[0]!.drop()
    await vi.advanceTimersByTimeAsync(2100)
    expect(net.ensure).toHaveBeenCalledTimes(2)
    expect(net.sockets).toHaveLength(2)
    expect(events).toEqual(['reconnected'])
    client.stop()
  })

  it('il cablaggio di setUpdaterDaemonStopper in index.ts ferma il client prima del daemon (riproduzione beta.28 → beta.29)', async () => {
    vi.useFakeTimers()
    const net = makeFakeNet()
    const client = new DaemonClient({ makeWs: net.makeWs, ensure: net.ensure })
    await client.start()
    expect(net.ensure).toHaveBeenCalledTimes(1)

    const stopperStart = INDEX_SRC.indexOf('setUpdaterDaemonStopper(')
    const stopperBlock = INDEX_SRC.slice(stopperStart, stopperStart + 500)
    const stopsClient = /client\.stop\(\)/.test(stopperBlock)
    if (stopsClient) client.stop()

    net.sockets[0]!.drop()
    await vi.advanceTimersByTimeAsync(2500)

    expect(net.ensure).toHaveBeenCalledTimes(1)
    expect(stopsClient).toBe(true)
    expect(stopperBlock).toMatch(/stopRunningDaemon\(\)/)
    expect(stopperBlock).toMatch(/client\.waitDaemonExit\(/)
    expect(stopperBlock).toMatch(/client\.resume\(\)/)
  })
})

describe('AD1/AD3: ordine di installAfterDaemonStopped, righe del registro e rollback', () => {
  it('esegue nell\'ordine: stato «installo» → stopClient → stopDaemon → waitDaemonExit → quitAndInstall e scrive le righe nel registro', async () => {
    const order: string[] = []
    const lc = makeFakeLifecycle()
    setUpdaterLifecycleLog(lc.log)

    const fake = makeFakeUpdater(() => {
      order.push(`quitAndInstall(installing=${isInstallingUpdate()})`)
    })
    injectUpdaterForTests(() => fake.updater)
    setUpdaterDaemonStopper({
      stopClient: () => {
        order.push(`stopClient(installing=${isInstallingUpdate()})`)
      },
      stopDaemon: async () => {
        order.push(`stopDaemon(installing=${isInstallingUpdate()})`)
        return true
      },
      waitDaemonExit: async () => {
        order.push(`waitDaemonExit(installing=${isInstallingUpdate()})`)
        return true
      },
      resumeClient: () => {
        order.push('resumeClient')
      }
    })

    await installAfterDaemonStopped({ quitTimeoutMs: 60_000, onErrorDialog: () => undefined })

    expect(order).toEqual([
      'stopClient(installing=true)',
      'stopDaemon(installing=true)',
      'waitDaemonExit(installing=true)',
      'quitAndInstall(installing=true)'
    ])
    expect(fake.quitAndInstall).toHaveBeenCalledWith(false, true)
    expect(lc.entries.map((e) => e.event)).toEqual([
      'update-install-start',
      'update-daemon-stopped',
      'update-quit'
    ])
    const stoppedEntry = lc.entries.find((e) => e.event === 'update-daemon-stopped')!
    expect(stoppedEntry.fields?.ok).toBe(true)
    expect(typeof stoppedEntry.fields?.ms).toBe('number')
  })

  it.each(['timeout', 'error'])('blocks installation when daemon exit is unconfirmed (%s) and allows a retry', async failure => {
    const fake = makeFakeUpdater()
    const lc = makeFakeLifecycle()
    setUpdaterLifecycleLog(lc.log)
    injectUpdaterForTests(() => fake.updater)
    const resumed: boolean[] = []
    const errors: string[] = []
    const opts = { onErrorDialog: (detail: string) => errors.push(detail) }
    let retry = false
    setUpdaterDaemonStopper({
      stopClient: () => undefined,
      stopDaemon: async () => !retry,
      waitDaemonExit: async () => {
        if (retry) return true
        if (failure === 'error') throw Error('internal fixture detail')
        return false
      },
      resumeClient: () => { resumed.push(isInstallingUpdate()) }
    })

    await installAfterDaemonStopped(opts)
    expect(fake.quitAndInstall).not.toHaveBeenCalled()
    expect(fake.emitter.listenerCount('error')).toBe(0)
    expect(isInstallingUpdate()).toBe(false)
    expect(resumed).toEqual([false])
    expect(errors).toHaveLength(1)
    expect(errors[0]).not.toContain('internal fixture detail')
    expect(lc.entries.map(e => e.event)).toEqual([
      'update-install-start', 'update-daemon-stopped', 'update-install-rollback'
    ])

    // The stop request can fail even though the subsequent wait confirms exit.
    retry = true
    await installAfterDaemonStopped(opts)
    expect(fake.quitAndInstall).toHaveBeenCalledTimes(1)
    expect(resumed).toEqual([false])
    expect(errors).toHaveLength(1)
  })

  it('rollback su timeout: se quitAndInstall non chiude l\'app entro il tempo, esce dallo stato «installo», riconnette il client e mostra l\'errore', async () => {
    vi.useFakeTimers()
    const net = makeFakeNet()
    const client = new DaemonClient({ makeWs: net.makeWs, ensure: net.ensure })
    await client.start()
    expect(net.ensure).toHaveBeenCalledTimes(1)

    const lc = makeFakeLifecycle()
    setUpdaterLifecycleLog(lc.log)
    const fake = makeFakeUpdater() // quitAndInstall non chiude l'app
    injectUpdaterForTests(() => fake.updater)

    const errors: string[] = []
    const resumed = vi.fn(() => client.resume())
    setUpdaterDaemonStopper({
      stopClient: () => client.stop(),
      stopDaemon: async () => {
        net.sockets[0]!.drop()
        return true
      },
      waitDaemonExit: async () => true,
      resumeClient: resumed
    })

    await installAfterDaemonStopped({
      quitTimeoutMs: INSTALL_QUIT_TIMEOUT_MS,
      onErrorDialog: (detail) => errors.push(detail)
    })

    // prima della scadenza: stato ancora attivo, nessuna riconnessione
    await vi.advanceTimersByTimeAsync(INSTALL_QUIT_TIMEOUT_MS - 1000)
    expect(isInstallingUpdate()).toBe(true)
    expect(resumed).not.toHaveBeenCalled()
    expect(net.ensure).toHaveBeenCalledTimes(1)
    expect(errors).toEqual([])

    // scade il timeout: rollback completo
    await vi.advanceTimersByTimeAsync(1100)
    expect(isInstallingUpdate()).toBe(false)
    expect(resumed).toHaveBeenCalledTimes(1)
    expect(net.ensure).toHaveBeenCalledTimes(2)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatch(/did not quit/i)
    expect(lc.entries.some((e) => e.event === 'update-install-rollback')).toBe(true)

    client.stop()
  })

  it('rollback immediato se quitAndInstall lancia o se l\'updater emette error', async () => {
    const resumed = vi.fn()
    const errors: string[] = []

    // caso 1: lancio sincrono
    const throwing = makeFakeUpdater(() => { throw new Error('squirrel boom') })
    injectUpdaterForTests(() => throwing.updater)
    setUpdaterDaemonStopper({
      stopClient: () => undefined,
      stopDaemon: async () => true,
      waitDaemonExit: async () => true,
      resumeClient: resumed
    })
    await installAfterDaemonStopped({ quitTimeoutMs: 30_000, onErrorDialog: (d) => errors.push(d) })
    expect(isInstallingUpdate()).toBe(false)
    expect(resumed).toHaveBeenCalledTimes(1)
    expect(errors).toEqual(['squirrel boom'])

    // caso 2: evento 'error' dall'updater
    const failing = makeFakeUpdater()
    injectUpdaterForTests(() => failing.updater)
    await installAfterDaemonStopped({ quitTimeoutMs: 30_000, onErrorDialog: (d) => errors.push(d) })
    expect(isInstallingUpdate()).toBe(true)
    failing.emitter.emit('error', new Error('shipit signature invalid'))
    expect(isInstallingUpdate()).toBe(false)
    expect(resumed).toHaveBeenCalledTimes(2)
    expect(errors).toEqual(['squirrel boom', 'shipit signature invalid'])
  })
})

describe('AD2: autoInstallOnAppQuit disattivato (scelta b)', () => {
  it('initUpdater imposta autoInstallOnAppQuit = false (ShipIt non si arma mai all\'uscita normale)', () => {
    const fake = makeFakeUpdater()
    injectUpdaterForTests(() => fake.updater)
    initUpdater(async () => 'stable')
    expect(fake.updater.autoInstallOnAppQuit).toBe(false)
  })
})

describe('AD3: guardia sul sorgente di updater.ts e gancio di prova', () => {
  it('in updater.ts ogni chiamata .quitAndInstall( sta solo in installAfterDaemonStopped DOPO setInstallingUpdate(true)', () => {
    const fnStart = UPDATER_SRC.indexOf('export async function installAfterDaemonStopped')
    const fnEnd = UPDATER_SRC.indexOf('export function initUpdater', fnStart)
    expect(fnStart).toBeGreaterThan(-1)
    expect(fnEnd).toBeGreaterThan(fnStart)

    const installBody = UPDATER_SRC.slice(fnStart, fnEnd)
    const statePos = installBody.indexOf('setInstallingUpdate(true)')
    const quitPos = installBody.indexOf('.quitAndInstall(')
    expect(statePos, 'setInstallingUpdate(true) deve stare in installAfterDaemonStopped').toBeGreaterThan(-1)
    expect(quitPos, '.quitAndInstall( deve stare in installAfterDaemonStopped').toBeGreaterThan(statePos)

    // nessuna chiamata .quitAndInstall( fuori da installAfterDaemonStopped
    const outside = UPDATER_SRC.slice(0, fnStart) + UPDATER_SRC.slice(fnEnd)
    expect(outside).not.toMatch(/\.quitAndInstall\(/)
  })

  it('in updater.ts autoInstallOnAppQuit è impostato a false (mai a true)', () => {
    expect(UPDATER_SRC).toMatch(/autoInstallOnAppQuit\s*=\s*false/)
    expect(UPDATER_SRC).not.toMatch(/autoInstallOnAppQuit\s*=\s*true/)
  })

  it('testUpdateInstallFromEnv vale SOLO con SANDBOT_TEST_USER_DATA (spento nell\'app vera)', () => {
    expect(testUpdateInstallFromEnv({ SANDBOT_TEST_UPDATE_INSTALL: '1' })).toBe(false)
    expect(testUpdateInstallFromEnv({ SANDBOT_TEST_USER_DATA: '/Users/test/data' })).toBe(false)
    expect(testUpdateInstallFromEnv({ SANDBOT_TEST_USER_DATA: '/Users/test/data', SANDBOT_TEST_UPDATE_INSTALL: '0' })).toBe(false)
    expect(testUpdateInstallFromEnv({ SANDBOT_TEST_USER_DATA: '/Users/test/data', SANDBOT_TEST_UPDATE_INSTALL: '1' })).toBe(true)
  })
})
