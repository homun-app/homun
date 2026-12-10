// Sandbox — lo schermo del box: VNC, bridge, xdotool, cattura e geometria.
// docker-argv.ts riesporta i nomi pubblici di tutti i moduli.

import { BROWSER_MOUNT, BROWSER_USER, browserStateDir, browserControlPidFile } from './browser'
import { BOX_CONTAINER } from './box'

// ---- fase 19a (V2-V6): il desktop del bot — x11vnc di controllo, xdotool, cattura ----

/**
 * Il secondo x11vnc, quello di CONTROLLO (senza -viewonly), avviato SOLO durante
 * la presa di controllo (V3.1) con docker exec -d come 1001 nella cartella del
 * proprietario. Il pid va nel file (per ucciderlo a fine controllo col kill di
 * gruppo): il processo di docker exec è già leader di sessione, quindi il pid
 * scritto è anche il pgid. Il display number viaggia come $1 (il file display
 * lo scrive il wrapper del desktop). Stessa forma di socket unix della vista:
 * NESSUNA porta TCP nel container (L1: gli stessi flag `-rfbport 0
 * -rfbportv6 -1 -noipv6 -unixsock`, ché senza `-viewonly` questo è il server
 * che COMANDA il browser in cui l'utente ha fatto login).
 */
export const DOCKER_SCREEN_CONTROL_VNC_SH = [
  // BRB1: il pid col BOOT_ID del kernel (come i wrapper del browser: anche
  // questo pid file serve a uccidere un processo e vive nel volume /browser)
  'echo "$$ $(cat /proc/sys/kernel/random/boot_id 2>/dev/null)" >./vnc-control.pid',
  // T8.1 (fase 19b): come la vista, lo stderr del x11vnc di CONTROLLO va nel
  // suo file (riscritto a ogni avvio), non nel log del daemon
  'exec x11vnc -display ":$1" -auth ./Xauthority -rfbport 0 -rfbportv6 -1 -noipv6 -unixsock ./vnc-control.sock -shared -forever -nopw -quiet 2>./x11vnc-control.log'
].join('\n')

/** L'argv dell'avvio del x11vnc di controllo (V3.1), come 1001, via docker exec -d. */
export function dockerScreenControlVncArgv(owner: string, display: string): string[] {
  return [
    'exec', '-d',
    '-u', BROWSER_USER,
    '-w', browserStateDir(owner),
    BOX_CONTAINER,
    'sh', '-c', DOCKER_SCREEN_CONTROL_VNC_SH, 'sh',
    display
  ]
}

/** Il pid file del x11vnc di controllo è letto COME 1001 (path come argomento di cat). */
export function dockerScreenControlPidReadArgv(container: string, owner: string): string[] {
  return ['exec', '-i', '-u', BROWSER_USER, '-w', BROWSER_MOUNT, container, 'cat', '--', browserControlPidFile(owner)]
}

/** Attesa di un socket unix del desktop: test -S COME 1001 (argv puro). */
export function dockerScreenSocketReadyArgv(container: string, socketPath: string): string[] {
  // verifica dal vivo: `test` di coreutils NON accetta `--` ("binary operator
  // expected", exit 2: lo schermo non risultava MAI pronto). Il path è
  // costruito dal daemon ed è sempre assoluto (inizia con /): niente `--`
  return ['exec', '-u', BROWSER_USER, container, 'test', '-S', socketPath]
}

/** Lettura del numero di display scelto da -displayfd (file display del wrapper). */
export function dockerScreenDisplayReadArgv(container: string, owner: string): string[] {
  return ['exec', '-i', '-u', BROWSER_USER, '-w', BROWSER_MOUNT, container, 'cat', '--', `${browserStateDir(owner)}/display`]
}

/**
 * Il PONTE del desktop (V3.2): script node COSTANTE di poche righe che collega
 * il socket unix dello schermo allo stdio del `docker exec -i` — net.connect +
 * pipe nei due sensi, exit alla chiusura. ARGV puri, nessuna shell; `<socket>`
 * viaggia come argv[1] dello script.
 */
export const SCREEN_BRIDGE_NODE_JS = [
  "const s = require('node:net').connect(process.argv[1]);",
  's.on(\'error\', () => process.exit(1));',
  's.on(\'close\', () => process.exit(0));',
  "s.on('connect', () => { process.stdin.pipe(s); s.pipe(process.stdout); });",
  "process.stdin.on('end', () => s.end());",
  "process.stdin.on('error', () => process.exit(1));"
].join('\n')

/**
 * L'argv del ponte (V3.2): docker exec -i COME 1001:1001, node -e <PONTE>
 * <socket>. Lo stdio del processo è il canale binario WebSocket ↔ socket unix
 * (vnc-view.sock o vnc-control.sock, secondo la capability).
 */
export function dockerScreenBridgeArgv(socketPath: string): string[] {
  return ['exec', '-i', '-u', BROWSER_USER, BOX_CONTAINER, 'node', '-e', SCREEN_BRIDGE_NODE_JS, socketPath]
}

/**
 * Il comando di un'azione del computer use nel box (V6): xdotool con
 * DISPLAY/XAUTHORITY del desktop, argv PURI (nessuna shell). `args` è la coda
 * dell'argv DOPO xdotool, costruita da computerActionXdotoolArgs (pura).
 */
export function dockerXdotoolArgv(display: string, xauthority: string, args: string[]): string[] {
  return [
    'exec', '-u', BROWSER_USER,
    '-e', `DISPLAY=${display}`,
    '-e', `XAUTHORITY=${xauthority}`,
    BOX_CONTAINER,
    'xdotool', ...args
  ]
}

/**
 * La cattura dello schermo del bot (V6): `import -window root png:-` di
 * ImageMagick scrive su un file nella cartella di 1001 (il PNG binario nel
 * canale stdout di una stringa JS si corromperebbe: si legge poi in base64 con
 * dockerBrowserReadB64Argv e si cancella, come copyBrowserScreenshot).
 */
export function dockerScreenCaptureArgv(display: string, xauthority: string, owner: string, name: string): string[] {
  return [
    'exec', '-u', BROWSER_USER,
    '-e', `DISPLAY=${display}`,
    '-e', `XAUTHORITY=${xauthority}`,
    BOX_CONTAINER,
    'import', '-window', 'root', `png:${browserStateDir(owner)}/${name}`
  ]
}

/** La geometria dello schermo del bot (xdotool getdisplaygeometry → "1280 960"). */
export function dockerScreenGeometryArgv(display: string, xauthority: string): string[] {
  return [
    'exec', '-u', BROWSER_USER,
    '-e', `DISPLAY=${display}`,
    '-e', `XAUTHORITY=${xauthority}`,
    BOX_CONTAINER,
    'xdotool', 'getdisplaygeometry'
  ]
}
