// A command is free where it cannot do harm. In the isolated computer that is
// everywhere. On the user's Mac it is this confinement: no network, no system
// services, reads limited to the system, the bot's own space and its linked
// folders, writes only in the bot's own space. Permissions follow it, not the
// name of the command. Nothing here ever falls back to running unconfined.
import { spawn } from 'node:child_process'
import { lstatSync, mkdirSync, realpathSync } from 'node:fs'
import { basename, delimiter, dirname, join, sep } from 'node:path'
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
/** Services the library leaves reachable and office work does not need: keychain, launching apps, power, system log and messages. */
const CLOSED_SERVICES: readonly string[] = ['com.apple.securityd.xpc', 'com.apple.SecurityServer', 'com.apple.coreservices.launchservicesd',
  'com.apple.PowerManagement.control', 'com.apple.logd', 'com.apple.system.logger', 'com.apple.distributed_notifications@Uv3']
/** Where the app keeps logs, results and process ids of the bot's jobs: it trusts them, so the bot cannot write them. */
const APP_RECORDS = '.sandbot'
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
export async function confine(agentId: string, command: string, readRoots: readonly string[] = []): Promise<{ command: string; env: NodeJS.ProcessEnv }> {
  const sandbox = engineOf()
  if (!sandbox) throw new Error('Confinement is not available on this system.')
  const { boxDir, boxRoot } = await import('../sandbox')
  const { boundaryContext, linkedFolderPaths } = await import('./linked-folders')
  const spaces = ownSpaces(boxRoot(), boxDir(agentId))
  if (!spaces) throw new Error('The space of the bot was replaced with a link.')
  const [home, workspace] = spaces
  const records = join(home, APP_RECORDS)
  for (const path of [records, join(records, 'shells')]) {
    try { mkdirSync(path) } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e }
    if (!lstatSync(path).isDirectory()) throw new Error('The records of the app were replaced with a link.')
  }
  const tmp = join(home, '.tmp')
  // Not a write root of its own: a link left there would be followed outside.
  mkdirSync(tmp, { recursive: true })
  const ctx = boundaryContext()
  const rg = hostSearchEngine()?.ripgrepDir()
  const profile = macSandboxProfile({ ctx, writeFolders: [workspace], tmpDir: home })
  profile.filesystem.denyRead = [...PRIVATE_ROOTS, ctx.home, ...profile.filesystem.denyRead, ...sensitiveZones(ctx)]
  profile.filesystem.allowRead = [home, workspace, ...readRoots, ...linkedFolderPaths(agentId), ...(rg ? [rg] : [])]
  const { argv } = await sandbox.wrap(command, profile, { commandId: randomUUID(), cwd: home })
  const env: NodeJS.ProcessEnv = { HOME: home, TMPDIR: tmp, TMP: tmp, TEMP: tmp, SHELL: '/bin/bash', WORKSPACE: workspace }
  for (const key of ['LANG', 'LC_ALL', 'LC_CTYPE', 'TZ', 'TERM', 'USER', 'LOGNAME']) if (process.env[key]) env[key] = process.env[key]
  env.PATH = [rg, process.env.PATH ?? '/usr/bin:/bin'].filter(Boolean).join(delimiter)
  const literals = (kind: string, values: readonly string[]): string => values.map(v => `(${kind} ${JSON.stringify(v)})`).join(' ')
  // Last rule wins, but only against the same operation: the library allows
  // create and unlink by name, so they are denied by name. The two folders stay where they are, so no command can swap
  // one for a link between a check and the next launch.
  const words = argv.length === 3 ? shellWords(argv[2]!) : [...argv]
  const at = words ? words.indexOf('-p') + 1 : 0
  if (!words || !at || !words[at]!.includes('(version 1)')) throw new Error('Unexpected sandbox command.')
  words[at] += `\n(deny file-write-unlink ${literals('literal', [home, workspace])})\n(deny file-write* file-write-create file-write-unlink file-write-data ${literals('subpath', [records])})\n(deny mach-lookup ${literals('global-name', CLOSED_SERVICES)})\n`
  const line = words.map((word, i) => i < at && word.startsWith('TMPDIR=') ? `TMPDIR=${tmp}` : word)
  return { command: line.map(quoted).join(' '), env }
}

/** Well above what a turn can show (100k characters), well below what would weigh on the app. */
const MAX_READ_BYTES = 16 * 1024 * 1024

async function runInside(agentId: string, script: string, args: string[], input: string | null, readRoots: readonly string[] = []): Promise<string> {
  const line = await confine(agentId, `/bin/sh -c ${quoted(script)} sh ${args.map(quoted).join(' ')}`, readRoots)
  return new Promise((done, fail) => {
    const child = spawn('/bin/sh', ['-c', line.command], { env: line.env, stdio: ['pipe', 'pipe', 'pipe'], timeout: 30_000 })
    const out: Buffer[] = []
    let err = '', size = 0
    child.stdout.on('data', (d: Buffer) => {
      if ((size += d.length) <= MAX_READ_BYTES) { out.push(d); return }
      child.kill('SIGKILL')
      fail(new Error(`The file is too large to read whole (over ${MAX_READ_BYTES / 1024 / 1024} MB): take the part you need with a command.`))
    })
    child.stderr.on('data', (d: Buffer) => { if (err.length < 2000) err += d.toString() })
    child.stdin.on('error', () => undefined)
    child.stdin.end(input ?? '')
    child.on('error', fail)
    child.on('close', code => code === 0 ? done(Buffer.concat(out).toString('utf8')) : fail(new Error(err.trim() || 'The file operation did not finish.')))
  })
}

/**
 * The bot's files, read and written from inside the confinement: a command
 * still running can swap a folder for a link after the path was checked, and
 * only the system can refuse at the moment of use.
 */
export const confinedRead = (agentId: string, path: string, readRoots: readonly string[] = []): Promise<string> =>
  runInside(agentId, 'exec cat -- "$1"', [path], null, readRoots)
export async function confinedWrite(agentId: string, path: string, content: string): Promise<void> {
  const tmp = join(dirname(path), `.${basename(path)}.sandbot-tmp-${randomUUID().slice(0, 8)}`)
  await runInside(agentId, 'mkdir -p -- "$1" && cat > "$2" && mv -f -- "$2" "$3"', [dirname(path), tmp, path], content)
}
/** Whether a path of the bot is one the app keeps for itself. PURE. */
export const isAppRecord = (path: string, home: string): boolean => {
  const at = path.toLowerCase(), records = join(home, APP_RECORDS).toLowerCase()
  return at === records || at.startsWith(records + sep)
}

export const CONFINED_LINE = 'Commands run confined: no internet, files only in your folder, the common one (in the shell: $WORKSPACE) and linked folders (read-only). For anything else set outside: true, which asks the user.'

const DENIED = /Operation not permitted|Permission denied|resolve host|Connection (?:refused|timed out)|Failed to connect|nodename nor servname|\[exit (?:6|7|28)\]|\/workspace/i
/** Tells the model why a confined command failed, before it retries the same way. PURE. */
export function withConfinedNote(output: string): string {
  return /\[exit (?!0\b)/.test(output.slice(-200)) && DENIED.test(output) ? `[this command ran confined: ${CONFINED_LINE.slice('Commands run confined: '.length)} For the web prefer web_fetch or the browser.]\n${output}` : output
}
