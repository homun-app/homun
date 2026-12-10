// Sandbox — l'esecuzione nel box: exec, exec in background, kill del gruppo, stat e server MCP stdio.
// apple-container-argv.ts riesporta i nomi pubblici di tutti i moduli.

import { CONTAINER_USER, BOX_MOUNT, DOCKER_BG_WRAPPER_SH, type DockerExecOptions, type DockerKillSignal } from '../docker-argv'

// ---- exec (stessa forma di Docker: il manuale dichiara -i -u -w -e -d) ----

/** L'env nell'argv: stessa regola dei segreti di Docker (solo il NOME). */
function pushEnvArgv(argv: string[], env: Record<string, string>): void {
  for (const [key, value] of Object.entries(env)) {
    argv.push('-e', key.startsWith('SANDBOT_SECRET_') ? key : `${key}=${value}`)
  }
}

export function appleExecArgv(container: string, command: string, opts: DockerExecOptions = {}): string[] {
  const argv = ['exec', '-i', '-w', opts.workdir ?? BOX_MOUNT]
  pushEnvArgv(argv, opts.env ?? {})
  argv.push(container, 'sh', '-c', command)
  return argv
}

export function appleExecBackgroundArgv(
  container: string,
  command: string,
  opts: DockerExecOptions,
  paths: { log: string; exit: string; pid: string }
): string[] {
  const argv = ['exec', '-d', '-w', opts.workdir ?? BOX_MOUNT]
  pushEnvArgv(argv, opts.env ?? {})
  argv.push(container, 'sh', '-c', DOCKER_BG_WRAPPER_SH, 'sh', command, paths.log, paths.exit, paths.pid)
  return argv
}

export function appleKillGroupArgv(container: string, pgid: number, signal: DockerKillSignal, user: string = CONTAINER_USER): string[] {
  return ['exec', '-u', user, container, 'kill', `-${signal}`, '--', `-${pgid}`]
}

export function appleStatSizeArgv(container: string, path: string): string[] {
  return ['exec', '-i', '-w', BOX_MOUNT, container, 'stat', '-c', '%s', '--', path]
}

export function appleStdioMcpArgv(opts: { workdir: string; command: string; args?: string[]; envKeys?: string[]; home?: string }, container: string): string[] {
  const argv = ['exec', '-i', '-u', CONTAINER_USER, '-w', opts.workdir, '-e', `HOME=${opts.home ?? opts.workdir}`]
  for (const key of opts.envKeys ?? []) argv.push('-e', key)
  argv.push(container, opts.command, ...(opts.args ?? []))
  return argv
}
