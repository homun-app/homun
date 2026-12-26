// Runs one command as a job of launchd, not as a child of the app. macOS can
// refuse to a child of the app what it allows to the same command started by
// the system: on macOS 27 `container system start` could not write its own
// apiserver.plist when Homun asked, and could from anywhere else.
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CliRunResult } from './engine'

const xml = (s: string): string => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

/** The job: once, now, never restarted. PURE. */
export function jobPlist(label: string, argv: readonly string[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${xml(label)}</string>
<key>ProgramArguments</key><array>${argv.map(a => `<string>${xml(a)}</string>`).join('')}</array>
<key>RunAtLoad</key><true/>
<key>ProcessType</key><string>Interactive</string>
</dict></plist>
`
}

/** The exit file appears whole, and only when the output is complete. */
const WRAPPER = 'd=$1; shift; "$@" >"$d/out" 2>"$d/err" </dev/null; echo $? >"$d/exit.part"; mv "$d/exit.part" "$d/exit"'

const systemLaunchctl = (args: string[]): Promise<number> => new Promise(done => {
  execFile('/bin/launchctl', args, { timeout: 10_000 }, error => done(error ? (typeof error.code === 'number' ? error.code : 1) : 0))
})

export async function runThroughLaunchd(
  file: string, argv: readonly string[], timeoutMs: number,
  deps: { launchctl(args: string[]): Promise<number>; pollMs: number } = { launchctl: systemLaunchctl, pollMs: 200 }
): Promise<CliRunResult> {
  const domain = `gui/${process.getuid?.() ?? 0}`
  const label = `app.homun.desktop.once.${randomUUID()}`
  const folder = mkdtempSync(join(tmpdir(), 'homun-once-')) // 0700
  const read = (name: string): string | null => { try { return readFileSync(join(folder, name), 'utf8') } catch { return null } }
  try {
    const plist = join(folder, 'job.plist')
    writeFileSync(plist, jobPlist(label, ['/bin/sh', '-c', WRAPPER, 'sh', folder, file, ...argv]), { mode: 0o600 })
    const loaded = await deps.launchctl(['bootstrap', domain, plist])
    if (loaded !== 0) return { stdout: '', stderr: `launchd refused the job (${loaded})`, exitCode: null }
    const until = Date.now() + timeoutMs
    let code: string | null
    while ((code = read('exit')) === null && Date.now() < until) await new Promise(next => setTimeout(next, deps.pollMs))
    await deps.launchctl(['bootout', `${domain}/${label}`])
    return { stdout: read('out') ?? '', stderr: read('err') ?? '', exitCode: code === null ? null : Number(code) }
  } finally { rmSync(folder, { recursive: true, force: true }) }
}
