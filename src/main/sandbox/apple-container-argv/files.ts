// Sandbox — i file del box: lettura, scrittura, elenco, realpath, find, base64, test di un percorso, rimozione e copia.
// apple-container-argv.ts riesporta i nomi pubblici di tutti i moduli.

import { CONTAINER_USER, BOX_MOUNT, PLUGINS_VOLUME, PLUGINS_MOUNT, DOCKER_WRITE_SH, DOCKER_WRITE_B64_SH, FIND_LIST_PRINTF } from '../docker-argv'

// ---- file del box: stessa forma di Docker (sh -c COSTANTI, argv posizionali) ----

export function appleReadFileArgv(container: string, path: string): string[] {
  return ['exec', '-i', '-w', BOX_MOUNT, container, 'cat', '--', path]
}

export function appleWriteFileArgv(container: string, path: string): string[] {
  return ['exec', '-i', '-w', BOX_MOUNT, container, 'sh', '-c', DOCKER_WRITE_SH, 'sh', path]
}

export function appleListDirArgv(container: string, path: string): string[] {
  return ['exec', '-i', '-w', BOX_MOUNT, container, 'ls', '-la', '--', path]
}

export function appleRealpathArgv(container: string, path: string): string[] {
  return ['exec', '-i', '-u', CONTAINER_USER, '-w', BOX_MOUNT, container, 'realpath', '-e', '--', path]
}

export function appleFindListArgv(container: string, path: string): string[] {
  return ['exec', '-i', '-u', CONTAINER_USER, '-w', BOX_MOUNT, container, 'find', path, '-mindepth', '1', '-maxdepth', '1', '-printf', FIND_LIST_PRINTF]
}

export function appleReadB64Argv(container: string, path: string): string[] {
  return ['exec', '-i', '-u', CONTAINER_USER, container, 'base64', '-w', '0', '--', path]
}

export function appleWriteB64Argv(container: string, path: string): string[] {
  return ['exec', '-i', '-u', CONTAINER_USER, '-w', BOX_MOUNT, container, 'sh', '-c', DOCKER_WRITE_B64_SH, 'sh', path]
}

export function appleTestPathArgv(container: string, flag: '-f' | '-e' | '-d', path: string): string[] {
  return ['exec', '-u', CONTAINER_USER, container, 'test', flag, path]
}

/** La rimozione di una cartella: plugin → one-shot ROOT sul volume; box → exec. */
export function appleRmDirArgv(boxPath: string, image: string, container: string): string[] {
  if (boxPath.startsWith(`${PLUGINS_MOUNT}/`)) {
    return ['run', '--rm', '-u', '0', '-v', `${PLUGINS_VOLUME}:/p`, image, 'rm', '-rf', '--', `/p${boxPath.slice(PLUGINS_MOUNT.length)}`]
  }
  return ['exec', container, 'rm', '-rf', '--', boxPath]
}

/** cp box → Mac (stessa forma di Docker). */
export function appleCpFromBoxArgv(container: string, boxPath: string, macPath: string): string[] {
  return ['cp', `${container}:${boxPath}`, macPath]
}
