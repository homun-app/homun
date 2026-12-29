// The question of quit-flow.ts, as a native dialog on Homun's window. It needs the window:
// without one macOS cannot close the dialog when the time is up.
import { appendFileSync, readFileSync } from 'node:fs'
import { dialog, type BrowserWindow } from 'electron'
import { mainLanguage, mainStrings } from './i18n'
import type { QuitAnswer, QuitQuestion } from './quit-flow'

const WINDOW_READY_MS = 4_000
/** More bots than this are counted, not named. */
const NAMES_MAX = 3

export function quitQuestionText(question: Pick<QuitQuestion, 'names' | 'poweringOff'>): { message: string; detail: string } {
  const s = mainStrings().quit
  const { names, poweringOff } = question
  const list = new Intl.ListFormat(mainLanguage(), { type: 'conjunction' }).format(names)
  const working = names.length === 1 ? s.working.one : names.length > NAMES_MAX ? s.working.many : s.working.other
  return {
    message: names.length === 0 ? s.maybeWorking : working.replace('{names}', () => list).replace('{count}', String(names.length)),
    detail: poweringOff ? s.detailPowerOff : s.detail
  }
}

function visible(win: BrowserWindow): Promise<void> {
  if (win.isVisible()) return Promise.resolve()
  return new Promise((resolve) => {
    win.once('show', () => resolve())
    setTimeout(resolve, WINDOW_READY_MS)
  })
}

export async function askBeforeQuit(win: BrowserWindow, question: QuitQuestion): Promise<QuitAnswer> {
  const text = quitQuestionText(question)
  const s = mainStrings().quit
  // probes only: a native dialog cannot be pressed from a page, so a file holds the answer
  const { SANDBOT_TEST_USER_DATA: probe, SANDBOT_TEST_QUIT_ANSWER: answer, SANDBOT_TEST_QUIT_LOG: log } = process.env
  if (probe && answer) {
    if (log) appendFileSync(log, JSON.stringify(text) + '\n')
    return readFileSync(answer, 'utf8').trim() as QuitAnswer
  }
  await visible(win)
  if (question.signal.aborted) return 'cancel'
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning',
    ...text,
    buttons: [s.background, s.quit, s.cancel],
    defaultId: 0,
    cancelId: 2,
    signal: question.signal
  })
  return (['background', 'quit', 'cancel'] as const)[response] ?? 'cancel'
}
