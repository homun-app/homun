// The Apple CLI builds images in a computer of its own, the builder. It weighs more than the bots' computer
// and nobody needs it once the image is there. It is one per Mac, shared with every other program, so Homun
// takes away only the one it had made, and turns off only the one it had turned on.
import { execFile } from 'node:child_process'
import { appleBuilderDeleteArgv, appleBuilderFromLsJson, appleBuilderStopArgv, applePsArgv, appleRemoveImageArgv, type AppleBuilder } from './apple-container-argv'
import { getSetting, setSetting } from '../store/db'
import type { DockerRunner } from './index'

type Run = (argv: string[], opts: { timeoutMs: number }) => ReturnType<DockerRunner>

/** When the builder made by Homun was born: another one under the same name is not ours. */
const OURS = 'box.builder'

/** PURE: is someone running `container build` in this list of commands? */
export function buildRunningIn(ps: string): boolean {
  return ps.split('\n').some(l => /(?:^|\/)container(?:\s+--?\S+)*\s+build(?:\s|$)/.test(l.trim()))
}

const psDefault = (): Promise<string | null> => new Promise(done =>
  execFile('/bin/ps', ['-Axo', 'command='], { maxBuffer: 16 * 1024 * 1024, timeout: 10_000 }, (e, out) => done(e ? null : out)))
let ps = psDefault
export function setBuilderPsForTests(f: (() => Promise<string | null>) | null): void { ps = f ?? psDefault }

/** To be called before a build. Nothing here can make the build fail. */
export async function watchBuilder(run: Run): Promise<{ started: () => Promise<void>; ended: (ok: boolean) => Promise<void> }> {
  const look = async (): Promise<AppleBuilder | 'absent' | null> => {
    const r = await run(applePsArgv(), { timeoutMs: 15_000 }).catch(() => null)
    return r?.exitCode === 0 ? appleBuilderFromLsJson(r.stdout) : null
  }
  const before = await look()
  let noted = false
  // Written while the build runs: if Homun is closed halfway, the next one still knows whose builder it is.
  const note = async (): Promise<void> => {
    if (before !== 'absent' || noted) return
    const now = await look()
    if (noted || now === null || now === 'absent' || !now.created) return
    noted = true
    setSetting(OURS, now.created)
  }
  const ended = async (ok: boolean): Promise<void> => {
    await note()
    const now = await look()
    if (before === null || now === null || now === 'absent') return
    const ours = now.created !== null && now.created === getSetting<string | null>(OURS, null)
    const turnedOn = before === 'absent' || !before.running
    if (!ours && !turnedOn) return
    const others = await ps()
    if (others === null || buildRunningIn(others)) return
    // After a failed build it stays, turned off: what it had already prepared serves the next try.
    if (!ok || !ours) {
      await run(appleBuilderStopArgv(), { timeoutMs: 60_000 })
      return
    }
    const gone = await run(appleBuilderDeleteArgv(), { timeoutMs: 120_000 })
    if (gone.exitCode !== 0) { console.warn(`[sandbox] builder not removed: ${gone.stderr.slice(0, 200)}`); return }
    setSetting(OURS, null)
    if (now.image) await run(appleRemoveImageArgv(now.image), { timeoutMs: 60_000 })
  }
  const quiet = (f: () => Promise<void>) => (): Promise<void> => f().catch(e => console.warn('[sandbox] builder:', (e as Error)?.message))
  return { started: quiet(note), ended: ok => quiet(() => ended(ok))() }
}
