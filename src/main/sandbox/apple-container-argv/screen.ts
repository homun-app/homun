// Sandbox — il desktop e lo schermo: VNC, pid, socket, display, bridge, xdotool, cattura e geometria.
// apple-container-argv.ts riesporta i nomi pubblici di tutti i moduli.

import { BROWSER_USER, BROWSER_MOUNT, browserStateDir, DOCKER_SCREEN_CONTROL_VNC_SH, SCREEN_BRIDGE_NODE_JS } from '../docker-argv'

// ---- desktop/schermo (X11 uguale: dentro la VM del container gira Linux) ----

export function appleScreenControlVncArgv(container: string, owner: string, display: string): string[] {
  return ['exec', '-d', '-u', BROWSER_USER, '-w', browserStateDir(owner), container, 'sh', '-c', DOCKER_SCREEN_CONTROL_VNC_SH, 'sh', display]
}

export function appleScreenControlPidReadArgv(container: string, owner: string): string[] {
  return ['exec', '-i', '-u', BROWSER_USER, '-w', BROWSER_MOUNT, container, 'cat', '--', `${browserStateDir(owner)}/vnc-control.pid`]
}

export function appleScreenSocketReadyArgv(container: string, socketPath: string): string[] {
  return ['exec', '-u', BROWSER_USER, container, 'test', '-S', socketPath]
}

export function appleScreenDisplayReadArgv(container: string, owner: string): string[] {
  return ['exec', '-i', '-u', BROWSER_USER, '-w', BROWSER_MOUNT, container, 'cat', '--', `${browserStateDir(owner)}/display`]
}

export function appleScreenBridgeArgv(socketPath: string, container: string): string[] {
  return ['exec', '-i', '-u', BROWSER_USER, container, 'node', '-e', SCREEN_BRIDGE_NODE_JS, socketPath]
}

export function appleXdotoolArgv(container: string, display: string, xauthority: string, args: string[]): string[] {
  return ['exec', '-u', BROWSER_USER, '-e', `DISPLAY=${display}`, '-e', `XAUTHORITY=${xauthority}`, container, 'xdotool', ...args]
}

export function appleScreenCaptureArgv(container: string, display: string, xauthority: string, owner: string, name: string): string[] {
  return ['exec', '-u', BROWSER_USER, '-e', `DISPLAY=${display}`, '-e', `XAUTHORITY=${xauthority}`, container, 'import', '-window', 'root', `png:${browserStateDir(owner)}/${name}`]
}

export function appleScreenGeometryArgv(container: string, display: string, xauthority: string): string[] {
  return ['exec', '-u', BROWSER_USER, '-e', `DISPLAY=${display}`, '-e', `XAUTHORITY=${xauthority}`, container, 'xdotool', 'getdisplaygeometry']
}
