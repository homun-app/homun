import { app, ipcMain, shell, type BrowserWindow } from 'electron'
import type { QuickAction, QuickReply } from '../../shared/codex-quick'
import { installed, startHost } from './host'
import { QuickSession } from './session'

export function registerQuick(main: () => BrowserWindow | undefined): void {
  const session = new QuickSession(startHost)
  let owner: Electron.WebContents | undefined
  function reset(): void {
    owner?.removeListener('did-start-loading', reset)
    owner?.removeListener('destroyed', reset)
    owner = undefined
    session.stop()
  }
  app.once('before-quit', () => { session.stop() })
  ipcMain.handle('codex:quick', async (event, action: QuickAction, text?: string): Promise<QuickReply> => {
    if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame ||
        main()?.webContents !== event.sender) return { status: 'failed' }
    if (owner && owner !== event.sender) reset()
    if (action === 'connect' && !owner) {
      owner = event.sender
      owner.once('did-start-loading', reset)
      owner.once('destroyed', reset)
    }
    if (action === 'disconnect') return session.stop()
    if (!installed()) return { status: 'unavailable' }
    if (action === 'status') return session.status()
    if (action === 'connect') return session.connect()
    if (action === 'open' && session.status().status === 'waiting') {
      try { await shell.openExternal('https://auth.openai.com/codex/device') }
      catch { return session.stop('failed') }
      return session.status()
    }
    if (action === 'ask' && typeof text === 'string') return session.ask(text)
    return { status: 'failed' }
  })
}
