import { EventEmitter } from 'node:events'
import { expect, it, vi } from 'vitest'
import { registerQuick } from '../ipc'
import { QuickSession } from '../session'
const mocks = vi.hoisted(() => ({ handle: vi.fn(), openExternal: vi.fn() }))
vi.mock('electron', () => ({ app: { once: vi.fn() }, ipcMain: { handle: mocks.handle }, shell: { openExternal: mocks.openExternal } }))
vi.mock('../host', () => ({ installed: () => true, startHost: vi.fn() }))
it('restricts operations to the main frame and ends the session on reload', async () => {
  const sender = Object.assign(new EventEmitter(), { mainFrame: {} })
  registerQuick(() => ({ webContents: sender } as unknown as Electron.BrowserWindow))
  const call = mocks.handle.mock.calls[0][1]
  const connect = vi.spyOn(QuickSession.prototype, 'connect').mockResolvedValue({status:'connecting'})
  const stop = vi.spyOn(QuickSession.prototype, 'stop')
  try {
    expect(await call({sender, senderFrame:{}},'connect')).toEqual({status:'failed'})
    expect(await call({sender:{ mainFrame:sender.mainFrame },senderFrame:sender.mainFrame},'connect')).toEqual({status:'failed'})
    expect(connect).not.toHaveBeenCalled()
    const main = {sender, senderFrame:sender.mainFrame}
    await call(main,'connect')
    expect(connect).toHaveBeenCalledOnce()
    await call(main,'open')
    expect(mocks.openExternal).not.toHaveBeenCalled()
    sender.emit('did-start-loading')
    expect(stop).toHaveBeenCalledOnce()
  } finally { vi.restoreAllMocks() }
})
