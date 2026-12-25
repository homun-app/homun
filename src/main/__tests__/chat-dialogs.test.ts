import { afterEach, expect, it, vi } from 'vitest'
import { app, dialog, type BrowserWindow } from 'electron'
import { chatDialogs, chatDialogOpen, restoreChatFocus } from '../chat-dialogs'

vi.mock('electron', () => ({
  app: { focus: vi.fn(), getPreferredSystemLanguages: () => ['en-US'] },
  dialog: { showSaveDialog: vi.fn(), showOpenDialog: vi.fn(), showMessageBox: vi.fn() }
}))
vi.mock('../store/boot-language', () => ({ readBootLanguage: () => 'system' }))
afterEach(() => vi.clearAllMocks())

it('keeps focus on the native panel, releases it on errors and never reopens a hidden window', async () => {
  const mac = process.platform === 'darwin'
  const dialogs = chatDialogs('synthetic')
  vi.mocked(dialog.showSaveDialog).mockImplementationOnce(async () => {
    expect(chatDialogOpen()).toBe(mac)
    if (mac) expect(app.focus).toHaveBeenCalledWith({ steal: true })
    return { canceled: true, filePath: '' }
  })
  expect(await dialogs.save()).toBeUndefined()
  expect(chatDialogOpen()).toBe(false)
  vi.mocked(dialog.showOpenDialog).mockRejectedValueOnce(Error('cancelled'))
  await expect(dialogs.select(true)).rejects.toThrow('cancelled')
  expect(chatDialogOpen()).toBe(false)
  vi.mocked(dialog.showMessageBox).mockResolvedValueOnce({ response: 0, checkboxChecked: false })
  expect(await dialogs.confirm()).toBe(false)
  expect(dialog.showMessageBox).toHaveBeenCalledWith(expect.objectContaining({ cancelId: 0, defaultId: 0, buttons: ['Cancel', 'Encrypt messages'] }))
  const focus = vi.fn()
  const window = { isDestroyed: () => false, isMinimized: () => false, isVisible: () => false, focus }
  restoreChatFocus(window as unknown as BrowserWindow)
  expect(focus).not.toHaveBeenCalled()
  window.isVisible = () => true
  restoreChatFocus(window as unknown as BrowserWindow)
  expect(focus).toHaveBeenCalledTimes(mac ? 1 : 0)
})
