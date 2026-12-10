// Sandbox — la home del box e le immagini: ensure home, inspect, dimensione, build e ls dei volumi.
// apple-container-argv.ts riesporta i nomi pubblici di tutti i moduli.

import { boxHomePath } from '../docker-argv'

export function appleEnsureHomeArgv(container: string, agentId: string): string[] {
  return ['exec', container, 'mkdir', '-p', boxHomePath(agentId)]
}

export function appleImageInspectArgv(tag: string): string[] {
  return ['image', 'inspect', tag]
}

/**
 * La dimensione in byte della NOSTRA immagine (BX3): anche qui NESSUN
 * --format (BAV1) — l'inspect stampa il JSON VERO (fixture image-inspect) e
 * la dimensione si legge dal campo `variants[].size` col parse puro di BAV2.
 */
export function appleImageSizeArgv(tag: string): string[] {
  return ['image', 'inspect', tag]
}

/** OBD3 (fase onboarding-b-dettagli): --progress plain ESPLICITO — il formato #N si legge riga per riga. */
export function appleBuildArgv(tag: string, dockerfilePath: string, contextDir: string): string[] {
  return ['build', '--progress', 'plain', '-t', tag, '-f', dockerfilePath, contextDir]
}

/**
 * BAV1: l'elenco dei volumi in JSON. La CLI di Apple NON ha --filter (la
 * help vera non lo elenca): i nomi si filtrano qui, dal parse puro di BAV2
 * (`configuration.name` per voce — fixture volume-ls-json).
 */
export function appleVolumeLsArgv(_volume: string): string[] {
  return ['volume', 'ls', '--format', 'json']
}
