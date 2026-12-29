// What happens when the person quits Homun or turns the Mac off. Closing the window
// leaves the bots at work. Quitting stops everything: bots, routines and the bots'
// computer. If a bot is working, Homun asks first. While the Mac is turning off the
// question lasts thirty seconds, so that a restart at night is never held up.
// The decision lives here, with everything injected. index.ts has the real parts.

/** Who is working right now. null: the engine did not answer. */
export interface WorkNow { working: boolean; names: string[] }

export type QuitAnswer = 'background' | 'quit' | 'cancel'

export interface QuitQuestion {
  /** empty: someone is working, or could be, but there is no name to give */
  names: string[]
  poweringOff: boolean
  /** closes the question: time is up, or it must be asked again in other words */
  signal: AbortSignal
}

export interface QuitFlowDeps {
  work(): Promise<WorkNow | null>
  ask(question: QuitQuestion): Promise<QuitAnswer>
  /** closes the windows and leaves the icon in the menu bar */
  toBackground(): void
  /** the person did not quit: the engine forgets that the Mac was turning off */
  stay(): void
  /** the decision is made: windows and icon go away while the engine stops */
  leaving(): void
  /** stops bots, routines and the bots' computer */
  stopEverything(): Promise<void>
  /** app.quit(): comes back through beforeQuit, which now lets it pass */
  quit(): void
  /** an update or a move to Applications closes the app by itself */
  passes(): boolean
  now(): number
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
  log(step: string, fields?: Record<string, string | number | boolean | undefined>): void
}

/** How long the question lasts while the Mac is turning off. */
export const POWER_OFF_ANSWER_MS = 30_000
/** The quit that belongs to a power off arrives right after its notice. */
const POWER_OFF_FRESH_MS = 120_000

export function createQuitFlow(deps: QuitFlowDeps) {
  let allowed = false
  let deciding = false
  let powerOffAt: number | null = null
  let question: AbortController | null = null

  const poweringOff = (): boolean => powerOffAt !== null && deps.now() - powerOffAt < POWER_OFF_FRESH_MS

  async function askUntilAnswered(names: string[]): Promise<QuitAnswer> {
    for (;;) {
      const off = poweringOff()
      const control = new AbortController()
      question = control
      let expired = false
      const timer = off ? deps.setTimeout(() => { expired = true; control.abort() }, POWER_OFF_ANSWER_MS) : null
      try {
        const answer = await deps.ask({ names, poweringOff: off, signal: control.signal })
        if (expired) return 'quit'
        // The Mac started to turn off with the question open: ask again, with the time limit.
        if (control.signal.aborted) continue
        return answer
      } finally {
        if (timer !== null) deps.clearTimeout(timer)
        question = null
      }
    }
  }

  async function decide(): Promise<void> {
    const work = await deps.work().catch(() => null)
    if (work === null || work.working) {
      const answer = await askUntilAnswered(work?.names ?? [])
      deps.log('quit-answer', { answer, 'power-off': poweringOff() })
      if (answer !== 'quit') {
        powerOffAt = null
        deps.stay()
        if (answer === 'background') deps.toBackground()
        return
      }
    }
    allowed = true
    deps.leaving()
    try {
      await deps.stopEverything()
    } catch (e) {
      deps.log('quit-stop-failed', { reason: e instanceof Error ? e.message : String(e) })
    }
    deps.quit()
  }

  return {
    /** The Mac said that it is turning off. */
    powerOff(): void {
      powerOffAt = deps.now()
      question?.abort()
    },
    /** From here the app closes without questions and leaves the engine as it is. */
    letGo(): void { allowed = true },
    /** On before-quit. True: the app may close now. */
    beforeQuit(event: { preventDefault(): void }): boolean {
      if (allowed || deps.passes()) return true
      event.preventDefault()
      if (!deciding) {
        deciding = true
        void decide()
          .catch((e) => {
            // the question itself failed: never leave the person unable to quit
            deps.log('quit-failed', { reason: e instanceof Error ? e.message : String(e) })
            allowed = true
            deps.quit()
          })
          .finally(() => { deciding = false })
      }
      return false
    }
  }
}

type QuitFlow = ReturnType<typeof createQuitFlow>
