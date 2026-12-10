// Sandbox — i server MCP stdio nel box e la rimozione delle cartelle.
// docker-argv.ts riesporta i nomi pubblici di tutti i moduli.

import { CONTAINER_USER, BOX_CONTAINER } from './box'
import { PLUGINS_VOLUME, PLUGINS_MOUNT, pluginsContainerPath } from './mounts'

/**
 * Fase 13 (punto 2): l'argv del server MCP stdio di registro/plugin NEL BOX
 * (puro) — come il launcher del browser ma SENZA wrapper né setsid (lezione
 * I2: il processo di docker exec è già leader di sessione). Il comando è
 * `npx -y <identifier>@<version>` con la versione FISSATA a quella del
 * registro; le variabili d'ambiente passano come `-e NOME` col SOLO nome: il
 * valore viaggia nell'ambiente del processo figlio del client docker, MAI in
 * argv (regola dei segreti). L'aggiunta di fase 13 correzioni: anche
 * `-e HOME=<home del bot>` come execDocker — il valore non è un segreto e
 * senza HOME la cache di npx finisce nella home di sistema dell'utente 1000.
 */
export function dockerStdioMcpArgv(opts: { workdir: string; command: string; args?: string[]; envKeys?: string[]; home?: string }): string[] {
  const argv = ['exec', '-i', '-u', CONTAINER_USER, '-w', opts.workdir, '-e', `HOME=${opts.home ?? opts.workdir}`]
  for (const key of opts.envKeys ?? []) argv.push('-e', key)
  argv.push(BOX_CONTAINER, opts.command, ...(opts.args ?? []))
  return argv
}

/**
 * Fase 13 (punto 4) + M4: rimozione della NOSTRA copia del plugin alla
 * disinstallazione. I path NUOVI (`/plugins/…`) passano dal one-shot ROOT sul
 * volume dei plugin (il box lo ha montato :ro, non può cancellarceli da
 * solo); i path VECCHI (`/box/plugins/…`, record di prima della correzione)
 * restano sull'exec nel box rw — argv PURO sul path esatto in entrambi i
 * casi (mai volumi interi, mai dati utente).
 */
export function dockerRmDirArgv(boxPath: string, image: string): string[] {
  if (boxPath.startsWith(`${PLUGINS_MOUNT}/`)) {
    return ['run', '--rm', '-u', '0', '-v', `${PLUGINS_VOLUME}:/p`, image, 'rm', '-rf', '--', pluginsContainerPath(boxPath)]
  }
  return ['exec', BOX_CONTAINER, 'rm', '-rf', '--', boxPath]
}
