// Sandbox — il browser del bot: volume, root, writable, profilo, lock, MCP col gateway e file.
// apple-container-argv.ts riesporta i nomi pubblici di tutti i moduli.

import { CONTAINER_USER, BROWSER_USER, BROWSER_VOLUME, BROWSER_MOUNT, boxHomePath, browserStateDir, browserPidFile, browserProfilePath, DOCKER_BROWSER_WRAPPER_SH, DOCKER_BROWSER_DESKTOP_WRAPPER_SH, DOCKER_BROWSER_PID_BOOT_SH, DOCKER_WRITE_B64_SH, browserMcpFlags } from '../docker-argv'
import { browserMcpFlagsWithGateway } from './network'

// ---- il browser del bot (wrapper e flag di Docker; il proxy al GATEWAY) ----

export function appleBrowserVolumeCreateArgv(): string[] {
  return ['volume', 'create', BROWSER_VOLUME]
}

export function appleBrowserRootArgv(image: string, browserRootSh: string): string[] {
  return ['run', '--rm', '-v', `${BROWSER_VOLUME}:${BROWSER_MOUNT}`, image, 'sh', '-c', browserRootSh]
}

export function appleBrowserWritableArgv(container: string): string[] {
  return ['exec', '-u', BROWSER_USER, container, 'test', '-O', BROWSER_MOUNT, '-a', '-w', BROWSER_MOUNT]
}

export function appleBrowserOldProfileRmArgv(container: string, owner: string): string[] {
  return ['exec', '-u', CONTAINER_USER, container, 'rm', '-rf', '--', `${boxHomePath(owner)}/.browser/profile`]
}

/**
 * BRB2 (fase browser-riavvio-box): i lock di Chromium e di xauth di un
 * avvio precedente si tolgono COME 1001 prima del browser principale —
 * argv puri col profilo e la cartella del proprietario, come Docker.
 */
export function appleBrowserLocksRmArgv(container: string, owner: string): string[] {
  return [
    'exec', '-u', BROWSER_USER, container, 'rm', '-f', '--',
    `${browserProfilePath(owner)}/SingletonLock`,
    `${browserProfilePath(owner)}/SingletonSocket`,
    `${browserProfilePath(owner)}/SingletonCookie`,
    `${browserStateDir(owner)}/Xauthority-c`,
    `${browserStateDir(owner)}/Xauthority-l`
  ]
}

/**
 * Il launcher del server MCP del browser (BX2): gli STESSI wrapper e flag di
 * Docker (le stringhe COSTANTI), come 1001 nel volume /browser, col proxy al
 * GATEWAY della rete interna al posto di host.docker.internal.
 */
export function appleBrowserMcpArgv(agentId: string, proxyPort: number, opts: { child?: boolean; owner?: string; gateway?: string }, container: string): string[] {
  const owner = opts.owner ?? agentId
  const flags = opts.gateway
    ? browserMcpFlagsWithGateway(agentId, proxyPort, opts.gateway, opts)
    : browserMcpFlags(agentId, proxyPort, opts)
  return [
    'exec', '-i',
    '-u', BROWSER_USER,
    '-w', BROWSER_MOUNT,
    container,
    'sh', '-c', opts.child ? DOCKER_BROWSER_WRAPPER_SH : DOCKER_BROWSER_DESKTOP_WRAPPER_SH, 'sh',
    browserPidFile(owner, opts.child === true ? agentId : undefined),
    ...flags
  ]
}

export function appleBrowserReadFileArgv(container: string, path: string): string[] {
  return ['exec', '-i', '-u', BROWSER_USER, '-w', BROWSER_MOUNT, container, 'cat', '--', path]
}

/**
 * BRB1 (fase browser-riavvio-box): la lettura pid+boot in UN SOLO exec come
 * 1001 — lo script COSTANTE è quello di docker-argv (dentro il box gira
 * Linux uguale), il path del pid file come argomento posizionale.
 */
export function appleBrowserPidBootReadArgv(container: string, pidFile: string): string[] {
  return ['exec', '-i', '-u', BROWSER_USER, '-w', BROWSER_MOUNT, container, 'sh', '-c', DOCKER_BROWSER_PID_BOOT_SH, 'sh', pidFile]
}

export function appleBrowserReadB64Argv(container: string, path: string): string[] {
  return ['exec', '-u', BROWSER_USER, container, 'base64', '-w', '0', '--', path]
}

export function appleBrowserRmFileArgv(container: string, path: string): string[] {
  return ['exec', '-u', BROWSER_USER, container, 'rm', '-f', '--', path]
}

export function appleBrowserStatSizeArgv(container: string, path: string): string[] {
  return ['exec', '-u', BROWSER_USER, container, 'stat', '-c', '%s', '--', path]
}

export function appleBrowserPutB64Argv(container: string, path: string): string[] {
  return ['exec', '-i', '-u', BROWSER_USER, '-w', BROWSER_MOUNT, container, 'sh', '-c', DOCKER_WRITE_B64_SH, 'sh', path]
}

export function appleBrowserRmDirArgv(container: string, path: string): string[] {
  return ['exec', '-u', BROWSER_USER, container, 'rm', '-rf', '--', path]
}
