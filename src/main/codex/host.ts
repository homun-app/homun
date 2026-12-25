import { promisify } from 'node:util'
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Start } from './session'

const binary = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'
export const installed = (): boolean => process.platform === 'darwin' && existsSync(binary)

// Only the signed official host, with its own empty home. No PATH lookup,
// environment credentials, shared login, project files or system keychain.
export const startHost: Start = async (receive, failed) => {
  if (!installed()) throw Error('unavailable')
  await promisify(execFile)('/usr/bin/codesign', ['--verify', '-R=anchor apple generic and identifier "codex" and certificate leaf[subject.OU] = "2DC432GLL2"', binary],
    { timeout: 5000, env: {} })
  const home = mkdtempSync(join(tmpdir(), 'homun-quick-'))
  const cleanup = (): void => { rmSync(home, { recursive: true, force: true, maxRetries: 2 }) }
  const launch = () => spawn(binary, ['app-server', '-c', 'cli_auth_credentials_store="ephemeral"',
    '-c', 'analytics.enabled=false', '-c', 'check_for_update_on_startup=false'], {
    env: { HOME: home, TMPDIR: home, CODEX_HOME: join(home, 'codex'), PATH: '/usr/bin:/bin' },
    cwd: home, stdio: ['pipe', 'pipe', 'ignore']
  })
  let child: ReturnType<typeof launch>
  try { mkdirSync(join(home, 'codex'), { mode: 0o700 }); child = launch() } catch (e) { cleanup(); throw e }
  let closing = false
  let buffer = ''
  child.once('error', failed)
  child.stdin.once('error', failed)
  child.stdout.once('error', failed)
  child.once('close', () => {
    if (!closing) failed()
    try { cleanup() } catch { /* Never expose paths in a renderer error. */ }
  })
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (part: string) => {
    buffer += part
    if (buffer.length > 4_000_000) return failed()
    const lines = buffer.split('\n')
    buffer = lines.pop()!
    for (const line of lines) {
      if (closing) break
      try {
        const packet = JSON.parse(line)
        if (!packet || typeof packet !== 'object' || Array.isArray(packet)) return failed()
        // Resolve an RPC before processing subsequent events in the same chunk.
        setImmediate(() => { if (!closing) receive(packet) })
      } catch { return failed() }
    }
  })
  return {
    send(packet) { child.stdin.write(JSON.stringify(packet) + '\n') },
    close() {
      closing = true
      child.stdin.end()
      child.kill()
      const timer = setTimeout(() => { if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL') }, 2000)
      timer.unref()
    }
  }
}
