// A command is free where it cannot do harm. In the isolated computer that is
// everywhere. On the user's Mac it is this confinement: no network, no system
// services, reads limited to the system, the bot's own space and its linked
// folders, writes only in the bot's own space. Permissions follow it, not the
// name of the command. Nothing here ever falls back to running unconfined.
import { lstatSync, mkdirSync, realpathSync } from 'node:fs'
import { basename, delimiter, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { ShellAnalysis } from './shell-ast'
import { sensitiveZones } from './folder-boundary'
import { hostSandboxEngine, hostSearchEngine, shellWords, type HostSandboxEngine } from './host-engines'
import { macNeverAlwaysKey, macSandboxProfile } from './mac-command'

/** Programs that are useless without the network: they ask at once instead of failing confined first. */
const NETWORK_COMMANDS: ReadonlySet<string> = new Set([
  'curl', 'wget', 'ssh', 'scp', 'sftp', 'ftp', 'nc', 'telnet', 'ping', 'dig', 'nslookup', 'host', 'whois', 'traceroute',
  'gh', 'aws', 'gcloud', 'az', 'docker', 'podman', 'brew', 'npx', 'pipx',
  'git clone', 'git fetch', 'git pull', 'git push', 'git ls-remote', 'git submodule'
])
/** Package managers have offline uses: only what downloads or publishes needs the network. */
const PACKAGE_MANAGERS: ReadonlySet<string> = new Set(['npm', 'pnpm', 'yarn', 'pip', 'pip3', 'uv', 'gem', 'cargo'])
const PACKAGE_DOWNLOADS: ReadonlySet<string> = new Set(['install', 'i', 'ci', 'add', 'update', 'upgrade', 'publish', 'download', 'fetch', 'search', 'audit', 'sync', 'dlx', 'exec'])
/** Where people keep files: closed, except what the bot was given. */
const PRIVATE_ROOTS: readonly string[] = ['/Users', '/Volumes', '/private/tmp', '/private/var/folders']

let engine: HostSandboxEngine | null | undefined
let forced: boolean | undefined
/** Only for tests: they opt in, so that every other test keeps describing a system without confinement. */
export function setConfinementForTests(on: boolean | undefined): void { forced = on }
const engineOf = (): HostSandboxEngine | null => engine === undefined ? (engine = hostSandboxEngine()) : engine

export function confinementAvailable(): boolean {
  if (forced !== undefined) return forced
  return !process.env.VITEST && engineOf() !== null
}

/** Whether the line can do its work confined. PURE: the boundary itself is held by the sandbox, not by this reading. */
export function runsConfined(a: ShellAnalysis, input: Record<string, unknown>): boolean {
  if (input.outside === true || a.parseError || !a.commands.length || a.secretRefs.length) return false
  return !a.commands.some(c => {
    const name = c.name.slice(c.name.lastIndexOf('/') + 1)
    return (PACKAGE_MANAGERS.has(name) && c.argv.slice(1).some(word => PACKAGE_DOWNLOADS.has(word))) || NETWORK_COMMANDS.has(name) || NETWORK_COMMANDS.has(`${name} ${c.sub ?? ''}`) || macNeverAlwaysKey(c) !== null
  })
}

/**
 * The two folders a bot owns, at the place where the app made them. A command
 * can rename its own folder and leave a link there: then there is no space to
 * trust, and nothing is allowed on its account.
 */
export function ownSpaces(root: string, home: string): [home: string, workspace: string] | null {
  try {
    const base = realpathSync(root)
    const expected = [join(base, 'home', basename(home)), join(base, 'workspace')] as [string, string]
    return expected.every(path => lstatSync(path).isDirectory() && realpathSync(path) === path) ? expected : null
  } catch { return null }
}

/** The line with its environment replaced, for a launcher that would add the one of the app. */
export const withOnlyEnv = (line: { command: string; env: NodeJS.ProcessEnv }): string =>
  `exec /usr/bin/env -i ${Object.entries(line.env).map(([k, v]) => quoted(`${k}=${v ?? ''}`)).join(' ')} ${line.command}`

const quoted = (word: string): string => `'${word.replaceAll("'", `'"'"'`)}'`

/** The confined line for a shell, with an environment that carries nothing of the app. Throws when the sandbox cannot start. */
export async function confine(agentId: string, command: string): Promise<{ command: string; env: NodeJS.ProcessEnv }> {
  const sandbox = engineOf()
  if (!sandbox) throw new Error('Confinement is not available on this system.')
  const { boxDir, boxRoot } = await import('../sandbox')
  const { boundaryContext, linkedFolderPaths } = await import('./linked-folders')
  const spaces = ownSpaces(boxRoot(), boxDir(agentId))
  if (!spaces) throw new Error('The space of the bot was replaced with a link.')
  const [home, workspace] = spaces
  const tmp = join(home, '.tmp')
  // Not a write root of its own: a link left there would be followed outside.
  mkdirSync(tmp, { recursive: true })
  const ctx = boundaryContext()
  const rg = hostSearchEngine()?.ripgrepDir()
  const profile = macSandboxProfile({ ctx, writeFolders: [workspace], tmpDir: home })
  profile.filesystem.denyRead = [...PRIVATE_ROOTS, ctx.home, ...profile.filesystem.denyRead, ...sensitiveZones(ctx)]
  profile.filesystem.allowRead = [home, workspace, ...linkedFolderPaths(agentId), ...(rg ? [rg] : [])]
  const { argv } = await sandbox.wrap(command, profile, { commandId: randomUUID(), cwd: home })
  const env: NodeJS.ProcessEnv = { HOME: home, TMPDIR: tmp, TMP: tmp, TEMP: tmp, SHELL: '/bin/bash', WORKSPACE: workspace }
  for (const key of ['LANG', 'LC_ALL', 'LC_CTYPE', 'TZ', 'TERM', 'USER', 'LOGNAME']) if (process.env[key]) env[key] = process.env[key]
  env.PATH = [rg, process.env.PATH ?? '/usr/bin:/bin'].filter(Boolean).join(delimiter)
  // Last rule wins: the two folders stay where they are, so no command can swap
  // one for a link between a check and the next launch.
  const words = argv.length === 3 ? shellWords(argv[2]!) : [...argv]
  const at = words ? words.indexOf('-p') + 1 : 0
  if (!words || !at || !words[at]!.includes('(version 1)')) throw new Error('Unexpected sandbox command.')
  words[at] += `\n(deny file-write-unlink ${[home, workspace].map(p => `(literal ${JSON.stringify(p)})`).join(' ')})\n`
  return { command: words.map(quoted).join(' '), env }
}

export const CONFINED_LINE = 'Commands run confined: no internet, files only in your folder, the common one (in the shell: $WORKSPACE) and linked folders (read-only). For anything else set outside: true, which asks the user.'

const DENIED = /Operation not permitted|Permission denied|resolve host|Connection (?:refused|timed out)|Failed to connect|nodename nor servname|\[exit (?:6|7|28)\]|\/workspace/i
/** Tells the model why a confined command failed, before it retries the same way. PURE. */
export function withConfinedNote(output: string): string {
  return /\[exit (?!0\b)/.test(output.slice(-200)) && DENIED.test(output) ? `[this command ran confined: ${CONFINED_LINE.slice('Commands run confined: '.length)} For the web prefer web_fetch or the browser.]\n${output}` : output
}
