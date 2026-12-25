import { app, dialog, type BrowserWindow } from 'electron'
import type { ChatDialogs } from '../daemon/chat-keys'
import { UI } from '../shared/ui-messages'
import { formatUi, ui, type UiMessageDescriptor } from '../shared/ui-text'
import { resolveUiLanguage } from '../shared/ui-language'
import { readBootLanguage } from './store/boot-language'

import { bringWindowToFront } from './show-policy'

let presenting = false
export function chatDialogOpen() { return presenting }

async function present<T>(show: () => Promise<T>): Promise<T> {
  if (process.platform !== 'darwin') return show()
  if (presenting) throw Error('A chat dialog is already open')
  presenting = true
  try {
    app.focus({ steal: true })
    return await show()
  } finally { presenting = false }
}

export function restoreChatFocus(win?: BrowserWindow) {
  if (process.platform === 'darwin' && win && !win.isDestroyed() && win.isVisible() && !win.isMinimized()) {
    bringWindowToFront(win, app, process.platform)
  }
}

export function chatDialogs(dir: string): ChatDialogs {
  const text = (descriptor: UiMessageDescriptor) =>
    formatUi(ui(descriptor), resolveUiLanguage(readBootLanguage(dir), app.getPreferredSystemLanguages()))
  return {
    async save() {
      const result = await present(() => dialog.showSaveDialog({
        title: text(UI.chatKeySave),
        defaultPath: 'Homun-recovery.key'
      }))
      return result.canceled ? undefined : result.filePath
    },
    async select(recovery) {
      const title = text(recovery ? UI.chatKeyUnlock : UI.chatKeyVerify)
      const result = await present(() => dialog.showOpenDialog({ title, message: title, properties: ['openFile'] }))
      return result.canceled ? undefined : result.filePaths[0]
    },
    async invalid() {
      await present(() => dialog.showMessageBox({ type: 'error', message: text(UI.chatKeyInvalid) }))
    },
    async confirm() {
      const { response } = await present(() => dialog.showMessageBox({
        type: 'warning', defaultId: 0, cancelId: 0,
        buttons: [text(UI.chatKeyCancel), text(UI.chatKeyEnable)],
        message: text(UI.chatKeyConfirm),
        detail: text(UI.chatKeyDetails)
      }))
      return response === 1
    }
  }
}
