// Sandbox — il terminale del bot: programma Python e gestione dei pid.
// apple-container-argv.ts riesporta i nomi pubblici di tutti i moduli.

import { CONTAINER_USER, BOX_MOUNT, boxHomePath, TERMINAL_PROGRAM_PY, terminalPidDir } from '../docker-argv'

// ---- il terminale del bot ----

export function appleTerminalArgv(container: string, owner: string): string[] {
  const home = boxHomePath(owner)
  return ['exec', '-i', '-u', CONTAINER_USER, '-w', home, '-e', `HOME=${home}`, '-e', 'TERM=xterm-256color', container, 'python3', '-c', TERMINAL_PROGRAM_PY, home]
}

export function appleTermPidListArgv(container: string, owner: string): string[] {
  return ['exec', '-i', '-u', CONTAINER_USER, '-w', BOX_MOUNT, container, 'find', terminalPidDir(owner), '-maxdepth', '1', '-name', '*.pid', '-printf', '%f\\n']
}

export function appleTermPidCleanArgv(container: string, owner: string): string[] {
  return ['exec', '-i', '-u', CONTAINER_USER, '-w', BOX_MOUNT, container, 'find', terminalPidDir(owner), '-maxdepth', '1', '-name', '*.pid', '-delete']
}
