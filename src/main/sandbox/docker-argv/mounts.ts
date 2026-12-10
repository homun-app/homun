// Sandbox — i volumi e i mount dei plugin nel box, e i controlli sui mount del box.
// docker-argv.ts riesporta i nomi pubblici di tutti i moduli.

import { TEST_BOX_PREFIX } from './box'
import { BROWSER_MOUNT } from './browser'

// ---- M4: il volume DEDICATO dei plugin, in SOLA LETTURA dal kernel ----

/** Il volume persistente dei plugin di terzi (montato /plugins:ro nel box). */
export const PLUGINS_VOLUME = TEST_BOX_PREFIX ? `${TEST_BOX_PREFIX}-plugins` : 'sandbot-plugins'

/** Punto di montaggio del volume dei plugin nel container del box. */
export const PLUGINS_MOUNT = '/plugins'

/** Il volume dei plugin si crea se manca (volume create è idempotente). */
export function dockerPluginsVolumeCreateArgv(): string[] {
  return ['volume', 'create', PLUGINS_VOLUME]
}

/**
 * Un path del box (`/plugins/…`) visto da un one-shot col volume montato in
 * `/p` (puro).
 */
export function pluginsContainerPath(boxPath: string): string {
  return `/p${boxPath.slice(PLUGINS_MOUNT.length)}`
}

/** M4: il contenitore usa-e-getta della copia, col volume dei plugin rw in /p. */
export function dockerPluginCopyCreateArgv(helper: string, image: string): string[] {
  return ['create', '--name', helper, '-v', `${PLUGINS_VOLUME}:/p`, image, 'true']
}

/** M4: mkdir del PADRE della copia come ROOT (docker cp crea il figlio, non il padre). */
export function dockerPluginsMkdirArgv(image: string, parentBoxPath: string): string[] {
  return ['run', '--rm', '-u', '0', '-v', `${PLUGINS_VOLUME}:/p`, image, 'mkdir', '-p', '--', pluginsContainerPath(parentBoxPath)]
}

/** M4: docker cp della cartella del plugin nel contenitore usa-e-getta (volume rw). */
export function dockerPluginCpArgv(localDir: string, helper: string, boxPath: string): string[] {
  return ['cp', localDir, `${helper}:${pluginsContainerPath(boxPath)}`]
}

/** M4: chown root:root ricorsivo della copia, come ROOT (docker cp conserva l'uid del Mac). */
export function dockerPluginsChownArgv(image: string, boxPath: string): string[] {
  return ['run', '--rm', '-u', '0', '-v', `${PLUGINS_VOLUME}:/p`, image, 'chown', '-R', '0:0', '--', pluginsContainerPath(boxPath)]
}

/** M4: sola lettura per TUTTI (a+rX, a-w) come ROOT: la impone il volume :ro vista dal box. */
export function dockerPluginsChmodArgv(image: string, boxPath: string): string[] {
  return ['run', '--rm', '-u', '0', '-v', `${PLUGINS_VOLUME}:/p`, image, 'chmod', '-R', 'a+rX,a-w', '--', pluginsContainerPath(boxPath)]
}

/** M4: il contenitore usa-e-getta si rimuove SEMPRE, anche dopo un errore. */
export function dockerPluginsRmHelperArgv(helper: string): string[] {
  return ['rm', '-f', helper]
}

/**
 * M4: i mount del container del box (inspect -f, argv puro). N1 (fase 13
 * correzioni 3): si legge `.Mounts`, la vista EFFETTIVA dei mount — un
 * container creato con `-v volume:/path` (come dockerBoxCreateArgv) NON
 * compare in `.HostConfig.Mounts` (che elenca solo i `--mount`: output
 * sempre vuoto → ricreazione a OGNI comando), mentre `.Mounts` vale per
 * `-v` e `--mount` indistintamente. Sul box vero l'output è
 * `/box:rw /browser:rw /plugins:ro ` in un ORDINE che dipende da Docker
 * (Binds: `sandbot-box:/box:nocopy`, `sandbot-plugins:/plugins:ro`,
 * `sandbot-browser:/browser`) — i controlli non assumono l'ordine.
 */
export function dockerBoxMountsArgv(container: string): string[] {
  return ['inspect', '-f', '{{range .Mounts}}{{.Destination}}:{{if .RW}}rw{{else}}ro{{end}} {{end}}', container]
}

/**
 * M4 (puro): il container ha il volume dei plugin montato `/plugins` in
 * SOLA LETTURA? L'output di dockerBoxMountsArgv è `/box:rw /plugins:ro …`;
 * qualunque altra cosa (vuoto, errore) NON ricrea (come G2: la ricreazione è
 * ottimale, non vitale — un inspect fallito non deve fermare i bot).
 */
export function boxHasPluginsMountRo(inspectOutput: string): boolean {
  return inspectOutput.trim().split(/\s+/).includes(`${PLUGINS_MOUNT}:ro`)
}

/**
 * P2 (puro): il container ha il volume del browser montato `/browser` in
 * LETTURA/SCRITTURA? L'output di dockerBoxMountsArgv è `/box:rw /browser:rw
 * /plugins:ro ` e l'ORDINE delle voci dipende da Docker: il controllo non lo
 * assume. Qualunque altra cosa (vuoto, errore) NON ricrea (come M4/G2).
 */
export function boxHasBrowserMountRw(inspectOutput: string): boolean {
  return inspectOutput.trim().split(/\s+/).includes(`${BROWSER_MOUNT}:rw`)
}
