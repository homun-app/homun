// The engine of Windows 11: the Linux containers that Microsoft ships inside WSL (wslc.exe, since WSL 3.0.1), the
// twin of Apple `container`. Nothing else to install, no account and no licence to buy.
//
// Its command line follows the one of Docker, so the operations of the box stay those of docker-argv and wslcArgv
// rewrites only what differs. Three protections of Docker have no option here, and each gets an equivalent:
//   no-new-privileges -> every process of the box starts through `setpriv --no-new-privs`;
//   --pids-limit      -> a limit on processes, which Linux counts per user and not per container;
//   --init            -> a first process that collects the children left behind.
// Two commands answer otherwise (seen in WSL 3.0.5): `exec -d` is accepted and waits all the same, so the box itself
// puts the command aside; `cp` copies into a folder that is there, and never gives the copy another name.
// Answers are read as JSON: the templates of Docker do not exist here.
import { existsSync } from 'node:fs'
import { win32 } from 'node:path'
import type { BoxEngine, BoxEngineArgv, BoxEngineReads, CliRunResult } from './engine'
import { dockerEngine } from './docker-engine'
import { BOX_IMAGE_REPO, BROWSER_MOUNT, PLUGINS_MOUNT } from './docker-argv'

/** The name by which a container reaches the loopback of the PC. */
export const WSLC_HOST = 'host.wslc.internal'

const NO_NEW_PRIVS = ['setpriv', '--no-new-privs', '--']

/** The first process of the box: it waits for ever, ends when asked, and the shell collects every orphan while it waits. */
export const WSLC_PID1_SH = 'trap "exit 0" TERM INT; while :; do sleep 3600 & wait $!; done'

/** Starts a command on its own and comes back at once: nothing of it stays attached to who asked. */
const ASIDE = ['sh', '-c', 'setsid "$@" </dev/null >/dev/null 2>&1 &', 'sh']

const FLAGS = new Set(['-i', '-d', '-t', '--rm'])
const VALUES = new Set(['-u', '--user', '-w', '-e', '-v', '--name', '--cap-drop', '--memory', '--cpus', '--network', '--ulimit'])

/** A command for Docker, for this engine. Doing it twice changes nothing. An option it does not know stops here, rather than being lost. */
export function wslcArgv(argv: string[]): string[] {
  const verb = argv[0]
  if (verb === 'cp') return cpArgv(argv)
  if (verb !== 'create' && verb !== 'run' && verb !== 'exec') return argv
  const out: string[] = [verb]
  let locked = verb === 'exec'
  let init = false
  let aside = false
  let i = 1
  for (; i < argv.length && argv[i]!.startsWith('-'); i++) {
    const option = argv[i]!
    if (option === '-d' && verb === 'exec') { aside = true; continue }
    if (FLAGS.has(option)) { out.push(option); continue }
    if (option === '--init') { init = true; continue }
    const value = argv[++i]
    if (value === undefined) throw new Error(`${verb}: ${option} without a value`)
    if (option === '--security-opt' && value === 'no-new-privileges') locked = true
    else if (option === '--pids-limit') out.push('--ulimit', `nproc=${value}:${value}`)
    // the first mount of an empty volume copies the folder of the image: the box fills its volume before
    else if (option === '-v') out.push(option, value.replace(/:nocopy$/, ''))
    else if (VALUES.has(option)) out.push(option, value)
    else throw new Error(`${verb}: ${option} ${value} has no equivalent in WSL containers`)
  }
  const target = argv[i]
  if (target === undefined) throw new Error(`${verb}: no container`)
  const command = init ? ['sh', '-c', WSLC_PID1_SH] : argv.slice(i + 1)
  const done = NO_NEW_PRIVS.every((word, n) => command[n] === word)
  return [...out, target, ...(locked && !done ? NO_NEW_PRIVS : []), ...(aside ? ASIDE : []), ...command]
}

/** A folder copied with the name it already has goes into the one that holds it: the final slash says it was done. */
function cpArgv(argv: string[]): string[] {
  const [, source = '', target = ''] = argv
  if (argv.length !== 3 || target.endsWith('/')) return argv
  const at = target.lastIndexOf('/')
  if (at < 0 || win32.basename(source) !== target.slice(at + 1)) throw new Error(`cp: ${target} does not keep the name of ${source}`)
  return ['cp', source, target.slice(0, at + 1)]
}

/** Where the installer of Microsoft puts it. Not looked for in the PATH: another program could answer to the name. */
export function wslcCliPath(env: NodeJS.ProcessEnv = process.env): string {
  if (env.SANDBOT_TEST_USER_DATA && env.SANDBOT_TEST_WSLC_CLI) return env.SANDBOT_TEST_WSLC_CLI
  return env.HOMUN_WSLC_PATH ?? win32.join(env.ProgramW6432 ?? env.ProgramFiles ?? 'C:\\Program Files', 'WSL', 'wslc.exe')
}

/**
 * The command of Microsoft that puts the Linux containers on the PC, without adding a Linux of its own. Windows itself
 * asks for the permission of an administrator. Where WSL is already there, only its update brings a newer one.
 */
export function wslInstallCommand(env: NodeJS.ProcessEnv = process.env, exists: (path: string) => boolean = existsSync): { file: string; argv: string[] } {
  return {
    file: win32.join(env.SystemRoot ?? 'C:\\Windows', 'System32', 'wsl.exe'),
    argv: exists(win32.join(win32.dirname(wslcCliPath(env)), 'wsl.exe')) ? ['--update'] : ['--install', '--no-distribution']
  }
}

/** True when the answer of `wslc version --format json` is 3.0.1 or later, the first one that is not a preview. */
export function wslcVersionOk(stdout: string): boolean {
  const version = (json(stdout) as { Client?: { Version?: unknown } } | null)?.Client?.Version
  if (typeof version !== 'string') return false
  const [major = 0, minor = 0, patch = 0] = version.split('.').map(Number)
  return major > 3 || (major === 3 && (minor > 0 || patch >= 1))
}

export async function probeWslc(run: (file: string, argv: string[], timeoutMs: number) => Promise<CliRunResult>): Promise<boolean> {
  const r = await run(wslcCliPath(), ['version', '--format', 'json'], 10_000).catch(() => null)
  return r?.exitCode === 0 && wslcVersionOk(r.stdout)
}

function json(text: string): unknown {
  try { return JSON.parse(text) } catch { return null }
}

/** The lists come as one object on each line. null: an answer that cannot be read. */
function rows(stdout: string): Array<Record<string, unknown>> | null {
  const all = stdout.split('\n').filter((line) => line.trim()).map(json)
  return all.every((row) => typeof row === 'object' && row !== null) ? all as Array<Record<string, unknown>> : null
}

interface Inspected {
  Config?: { Image?: string; Cmd?: string[] | null }
  HostConfig?: { NetworkMode?: string }
  Mounts?: Array<{ Destination?: string; ReadWrite?: boolean }>
  Size?: number
}

const first = (stdout: string): Inspected | null => {
  const all = json(stdout)
  return Array.isArray(all) && typeof all[0] === 'object' ? all[0] as Inspected | null : null
}

const psArgv = (): string[] => ['ps', '-a', '--no-trunc', '--format', 'json']
const volumeLsArgv = (): string[] => ['volume', 'ls', '--format', 'json']
const imageSizeArgv = (tag: string): string[] => ['image', 'inspect', tag]
const volumeNames = (stdout: string): string[] | null => rows(stdout)?.map((v) => String(v.Name)) ?? null

const reads: BoxEngineReads = {
  psArgv,
  psExists: (stdout, container) => rows(stdout)?.some((c) => c.Names === container) ?? false,
  boxState: (stdout, container) => {
    const all = rows(stdout)
    if (!all) return 'unknown'
    const box = all.find((c) => c.Names === container)
    return !box ? 'missing' : box.State === 'running' ? 'running' : 'stopped'
  },
  boxInspectArgv: (container) => ['inspect', container],
  boxFacts: (stdout, opts) => {
    const box = first(stdout)
    if (!box) return null
    const image = box.Config?.Image
    const mount = (path: string) => box.Mounts?.find((m) => m.Destination === path)
    const mounted = (box.Mounts?.length ?? 0) > 0
    const imageOk = opts.imageKnown && image ? image === opts.expectedImage : undefined
    return {
      initOk: box.Config?.Cmd ? box.Config.Cmd.includes(WSLC_PID1_SH) : true,
      imageOk,
      staleImage: imageOk === false && image!.startsWith(`${BOX_IMAGE_REPO}:`) ? image! : null,
      pluginsMountOk: mounted ? mount(PLUGINS_MOUNT)?.ReadWrite === false : undefined,
      browserMountOk: mounted ? mount(BROWSER_MOUNT)?.ReadWrite === true : undefined,
      // a network that cannot be read is not an isolated one
      networkOk: box.HostConfig?.NetworkMode ? box.HostConfig.NetworkMode === opts.networkName : opts.networkName === 'none' ? false : undefined
    }
  },
  volumeLsArgv,
  volumeNames,
  imageSizeArgv,
  imageSizeBytes: (stdout) => {
    const size = first(stdout)?.Size
    return typeof size === 'number' ? size : null
  }
}

/** Every operation of Docker, rewritten. */
const translated = Object.fromEntries(
  Object.entries(dockerEngine.argv).map(([name, build]) => [name, (...args: unknown[]) => {
    const argv = (build as (...a: unknown[]) => string[] | string[][])(...args)
    return typeof argv[0] === 'string' ? wslcArgv(argv as string[]) : argv
  }])
) as unknown as BoxEngineArgv

export const wslcEngine: BoxEngine = {
  id: 'wslc',
  command: () => wslcCliPath(),
  childEnv: (env) => Object.fromEntries(Object.entries(env).filter((e): e is [string, string] => e[1] !== undefined)),
  translate: wslcArgv,
  hostName: WSLC_HOST,
  argv: {
    ...translated,
    // their answers are templates: this engine reads the same facts from JSON, in `reads`
    boxInitCheck: undefined,
    boxMounts: undefined,
    containerImage: undefined,
    containerNetwork: undefined,
    ps: psArgv,
    volumeLs: volumeLsArgv,
    imageSize: imageSizeArgv,
    pruneSafe: () => [['image', 'prune', '-f']],
    browserMcp: (...args) => translated.browserMcp(...args)
      .map((word) => word.startsWith('http://host.docker.internal:') ? word.replace('host.docker.internal', WSLC_HOST) : word)
  },
  reads,
  networkNameOf: (network) => network,
  /** Read, create when missing, read again: another start may have made it in between. */
  ensureVolume: async (run, name) => {
    const there = async (): Promise<boolean> => {
      const ls = await run(volumeLsArgv(), { timeoutMs: 60_000 })
      return ls.exitCode === 0 && (volumeNames(ls.stdout)?.includes(name) ?? false)
    }
    if (await there()) return
    const create = await run(['volume', 'create', name], { timeoutMs: 30_000 })
    if (create.exitCode !== 0 && !(await there())) throw new Error(`creation of volume ${name} failed: ${create.stderr || `exit ${create.exitCode}`}`)
  },
  browserPidBootRead: (container, pidFile) => wslcArgv(dockerEngine.browserPidBootRead(container, pidFile))
}
