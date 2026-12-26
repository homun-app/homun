import { EventEmitter } from 'node:events'
import type { AppUpdater } from 'electron-updater'
import { afterEach, expect, it, vi } from 'vitest'
import { setMainLanguage } from '../i18n'
import { initUpdater, injectUpdaterForTests, installAfterDaemonStopped } from '../updater'

const dialog = vi.hoisted(() => vi.fn((_options: { detail: string }) => 1))
const windows: FakeWindow[] = []
class FakeWindow extends EventEmitter {
  static getAllWindows() { return [] }
  webContents = new EventEmitter()
  constructor() { super(); windows.push(this) }
  isDestroyed() { return false }
  loadURL() {}
  close() { this.emit('closed') }
}
vi.mock('electron', () => ({
  app: Object.assign(new EventEmitter(), { getVersion: () => '1.0.0' }),
  get BrowserWindow() { return FakeWindow },
  dialog: { showMessageBoxSync: dialog },
  nativeTheme: { shouldUseDarkColors: false }
}))

afterEach(() => {
  vi.useRealTimers()
  injectUpdaterForTests()
  setMainLanguage('it')
  dialog.mockClear()
  windows.length = 0
})

function start() {
  vi.useFakeTimers()
  const updater = Object.assign(new EventEmitter(), {
    currentVersion: { version: '1.0.0' },
    checkForUpdates: async () => null,
    downloadUpdate: async () => { throw Error('ENOSPC /private/update.zip') },
    quitAndInstall: vi.fn(() => { throw Error('ShipIt: /private/update.zip') })
  })
  injectUpdaterForTests(() => updater as unknown as AppUpdater)
  initUpdater()
  return updater
}

for (const [locale, check, space] of [
  ['en', 'Check for updates', 'space'],
  ['it', 'Controlla aggiornamenti', 'spazio']
] as const) {
  it(`explains how to return after Later and waits for consent in ${locale}`, () => {
    setMainLanguage(locale)
    const updater = start()
    updater.emit('update-downloaded', { version: '1.1.0' })
    expect(dialog.mock.calls[0]![0].detail).toContain(check)
    expect(updater.quitAndInstall).not.toHaveBeenCalled()
  })

  it(`gives a way back after a failed download in ${locale}`, async () => {
    setMainLanguage(locale)
    const updater = start()
    updater.emit('update-available', { version: '1.1.0' })
    windows[0]!.webContents.emit('will-navigate', { preventDefault() {} }, 'sandbot-update-action:download')
    await vi.advanceTimersByTimeAsync(0)
    const { detail } = dialog.mock.calls[0]![0]
    expect(detail).not.toMatch(/ENOSPC|private/)
    expect(detail).toContain(space)
    expect(detail).toContain(check)
  })

  it(`keeps installation diagnostics out of the dialog in ${locale}`, async () => {
    setMainLanguage(locale)
    start()
    await installAfterDaemonStopped()
    const { detail } = dialog.mock.calls[0]![0]
    expect(detail).not.toMatch(/ShipIt|private/)
    expect(detail).toContain(check)
  })
}
