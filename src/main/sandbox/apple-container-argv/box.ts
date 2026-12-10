// Sandbox — il contenitore del box: ps, start, stop, run, rm, isolamento, inspect e writable.
// apple-container-argv.ts riesporta i nomi pubblici di tutti i moduli.

import { CONTAINER_USER, BOX_MOUNT, PLUGINS_VOLUME, PLUGINS_MOUNT, BROWSER_VOLUME, BROWSER_MOUNT, type BoxLimits } from '../docker-argv'
import { appleNetworkOf } from './network'

// ---- il contenitore del box ----

/**
 * BAV1 (fase box-apple-cli-vera): l'elenco dei container in JSON, MAI coi
 * template Go — la CLI vera li rifiuta (`--format {{.name}}` esce 64: i
 * valori sono solo json/table/yaml/toml). L'elenco è l'array di oggetti
 * `{configuration:{id,…}, status:{state,…}, id}` della fixture ls-a-json:
 * l'esistenza si legge col parse puro (BAV2), non dalle righe.
 */
export function applePsArgv(): string[] {
  return ['ls', '-a', '--format', 'json']
}

export function appleStartArgv(container: string): string[] {
  return ['start', container]
}

export function appleStopArgv(container: string): string[] {
  return ['stop', container]
}

/**
 * La creazione del box (BX2): `run -d` — la CLI di Apple non separa create e
 * start come Docker. UTENTE non root (1000:1000, come CONTAINER_USER), limiti
 * --memory/--cpus (pids NON esiste nella CLI di Apple: il confine dei
 * processi è la VM del container — annotato nel REPORT), i TRE volumi di
 * oggi (box rw, plugin RO dal kernel, browser rw), la RETE dedicata interna.
 * BAV4 (fase box-apple-cli-vera): `--init` C'È nella CLI vera (run-help:
 * «Run an init process inside the container that forwards signals and reaps
 * processes») — la stessa ragione di G2 per Docker: PID 1 raccoglie gli
 * zombie dei comandi in background. Il box nato senza (useInit:false,
 * come quello creato dal vivo) si ricrea UNA volta, ragione 'senza-init'.
 * Niente --cap-drop/--security-opt nel NOSTRO argv; il confine è la VM.
 * BR1 (fase box-rete): SEMPRE esattamente un --network, con una rete di
 * Homun — `bridge` → homun-box, `none` → homun-box-isolated + --no-dns. Mai
 * la rete predefinita di Apple (NAT verso Internet): «senza rete» non si fa
 * omettendo il flag.
 */
export function appleBoxRunArgv(container: string, volume: string, network: 'bridge' | 'none', limits: BoxLimits, image: string): string[] {
  return [
    'run', '-d', '--init',
    '--name', container,
    '-u', CONTAINER_USER,
    '-m', limits.memory,
    '-c', String(limits.cpus),
    '--network', appleNetworkOf(network),
    ...(network === 'none' ? ['--no-dns'] : []),
    '-v', `${volume}:${BOX_MOUNT}`,
    '-v', `${PLUGINS_VOLUME}:${PLUGINS_MOUNT}:ro`,
    '-v', `${BROWSER_VOLUME}:${BROWSER_MOUNT}`,
    '-w', BOX_MOUNT,
    image,
    'sleep', 'infinity'
  ]
}

export function appleBoxRmArgv(container: string): string[] {
  return ['rm', '-f', container]
}

// ---- BR1 (fase box-rete): la modalità none isolata e VERIFICATA ----

/**
 * BR1, difesa in profondità: porta GIÙ ogni interfaccia del box tranne lo.
 * Stringa COSTANTE (nessuna interpolazione), gira COME ROOT (exec -u 0):
 * l'utente del bot (1000:1000, senza setuid dopo BX2) non può rialzarla.
 * Serve `ip` (iproute2) nell'immagine: c'è nel Dockerfile del box.
 */
export const APPLE_ISOLATE_LINK_DOWN_SH = 'for i in /sys/class/net/*; do n=${i##*/}; [ "$n" = lo ] || ip link set dev "$n" down; done'

/** BR1: il link down come ROOT, subito dopo il run -d e prima di ogni exec del bot. */
export function appleIsolateLinkDownArgv(container: string): string[] {
  return ['exec', '-u', '0', container, 'sh', '-c', APPLE_ISOLATE_LINK_DOWN_SH]
}

/**
 * BR1: la VERIFICA (sempre come ROOT): per ogni interfaccia diversa da lo,
 * /sys/class/net/<if>/operstate deve essere down. Stampa l'interfaccia che
 * non lo è ed esce diverso da zero: il chiamante fallisce CHIUSO (box
 * rimosso, azione del bot in parole) — mai un box none senza verifica.
 */
export const APPLE_ISOLATION_CHECK_SH = 'for i in /sys/class/net/*; do n=${i##*/}; [ "$n" = lo ] && continue; s=$(cat "$i/operstate" 2>/dev/null); [ "$s" = down ] || { echo "$n is $s"; exit 1; }; done'

/** BR1: la verifica operstate come ROOT, dopo il link down. */
export function appleIsolationCheckArgv(container: string): string[] {
  return ['exec', '-u', '0', container, 'sh', '-c', APPLE_ISOLATION_CHECK_SH]
}

/**
 * BAV2 (fase box-apple-cli-vera): l'inspect DEL box, l'unico spawn da cui
 * escono TUTTI i fatti del container esistente (init, immagine, mount, rete)
 * — l'array JSON VERO della fixture inspect-box, letto dal parse puro
 * parseAppleBoxInspect. Al posto dei quattro inspect -f di Docker.
 */
export function appleBoxInspectArgv(container: string): string[] {
  return ['inspect', container]
}

export function appleBoxWritableArgv(container: string): string[] {
  return ['exec', container, 'test', '-w', `${BOX_MOUNT}/workspace`]
}
