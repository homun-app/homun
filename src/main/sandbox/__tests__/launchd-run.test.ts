// A command run by launchd instead of by the app. launchctl is faked: the fake
// reads the job the app wrote and runs it, as launchd would.
import { describe, expect, it } from 'vitest'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname } from 'node:path'
import { jobPlist, runThroughLaunchd } from '../launchd-run'

const unescape = (s: string): string => s.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&amp;', '&')

describe('runThroughLaunchd', () => {
  const calls: string[][] = []
  let folder = ''
  const launchctl = async (args: string[]): Promise<number> => {
    calls.push(args)
    if (args[0] !== 'bootstrap') return 0
    folder = dirname(args[2]!)
    expect(statSync(folder).mode & 0o077).toBe(0)
    const program = readFileSync(args[2]!, 'utf8').split('<key>ProgramArguments</key>')[1]!.split('</array>')[0]!
    const argv = [...program.matchAll(/<string>([\s\S]*?)<\/string>/g)].map(m => unescape(m[1]!))
    spawn(argv[0]!, argv.slice(1), { stdio: 'ignore' })
    return 0
  }

  it('returns the output and exit code of the command, passes words as they are, and leaves nothing behind', async () => {
    calls.length = 0
    const r = await runThroughLaunchd('/bin/sh', ['-c', 'echo "$1"; echo guasto >&2; exit 3', 'x', `a & <b> "c" 'd'`], 10_000, { launchctl, pollMs: 20 })
    expect(r).toEqual({ stdout: `a & <b> "c" 'd'\n`, stderr: 'guasto\n', exitCode: 3 })
    expect(calls.map(c => c[0])).toEqual(['bootstrap', 'bootout'])
    expect(calls[1]![1]).toContain('/app.homun.desktop.once.')
    expect(existsSync(folder)).toBe(false)
  })
  it('gives up in time, and says so when launchd refuses the job', async () => {
    expect((await runThroughLaunchd('/bin/sleep', ['5'], 150, { launchctl, pollMs: 20 })).exitCode).toBeNull()
    expect(existsSync(folder)).toBe(false)
    const refused = await runThroughLaunchd('/bin/echo', ['x'], 5_000, { launchctl: async () => 5, pollMs: 20 })
    expect(refused).toMatchObject({ exitCode: null })
  })
  it.skipIf(process.platform !== 'darwin')('writes a job the system can read, that runs once', () => {
    const out = execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', '-'], { input: jobPlist('x.y', ['/bin/echo', `<&>"'`]), encoding: 'utf8' })
    expect(JSON.parse(out)).toEqual({ Label: 'x.y', ProgramArguments: ['/bin/echo', `<&>"'`], RunAtLoad: true, ProcessType: 'Interactive' })
  })
})
