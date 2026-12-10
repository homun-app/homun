// Sandbox — i volumi dedicati e i plugin: creazione, copia, mkdir, chown, chmod e rimozione dell'helper.
// apple-container-argv.ts riesporta i nomi pubblici di tutti i moduli.

import { PLUGINS_VOLUME, PLUGINS_MOUNT } from '../docker-argv'

// ---- volumi dedicati e plugin ----

export function applePluginsVolumeCreateArgv(): string[] {
  return ['volume', 'create', PLUGINS_VOLUME]
}

export function applePluginCopyCreateArgv(helper: string, image: string): string[] {
  return ['run', '--name', helper, '-v', `${PLUGINS_VOLUME}:/p`, image, 'true']
}

export function applePluginsMkdirArgv(image: string, parentBoxPath: string): string[] {
  return ['run', '--rm', '-u', '0', '-v', `${PLUGINS_VOLUME}:/p`, image, 'mkdir', '-p', '--', `/p${parentBoxPath.slice(PLUGINS_MOUNT.length)}`]
}

export function applePluginCpArgv(localDir: string, helper: string, boxPath: string): string[] {
  return ['cp', localDir, `${helper}:/p${boxPath.slice(PLUGINS_MOUNT.length)}`]
}

export function applePluginsChownArgv(image: string, boxPath: string): string[] {
  return ['run', '--rm', '-u', '0', '-v', `${PLUGINS_VOLUME}:/p`, image, 'chown', '-R', '0:0', '--', `/p${boxPath.slice(PLUGINS_MOUNT.length)}`]
}

export function applePluginsChmodArgv(image: string, boxPath: string): string[] {
  return ['run', '--rm', '-u', '0', '-v', `${PLUGINS_VOLUME}:/p`, image, 'chmod', '-R', 'a+rX,a-w', '--', `/p${boxPath.slice(PLUGINS_MOUNT.length)}`]
}

export function applePluginsRmHelperArgv(helper: string): string[] {
  return ['rm', '-f', helper]
}
