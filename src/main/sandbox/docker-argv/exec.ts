// Sandbox — l'esecuzione nel box: exec, file, env dei segreti, comandi in background e kill.
// docker-argv.ts riesporta i nomi pubblici di tutti i moduli.

import { CONTAINER_USER, BOX_MOUNT, boxHomePath } from './box'

export interface DockerExecOptions {
  workdir?: string
  /**
   * Variabili per il container: le chiavi NON segrete (es. HOME del bot)
   * viaggiano col VALORE nell'argv (`-e KEY=VALORE` — il valore non è un
   * segreto); le chiavi SANDBOT_SECRET_* passano come `-e KEY` SENZA valore,
   * letto dall'ambiente del processo docker (F2: il client docker del Mac
   * continua a usare la SUA HOME per trovare ~/.docker).
   */
  env?: Record<string, string>
}

/** Una chiave env è un SEGRETO (valore solo nell'env del processo, mai in argv)? */
export function isSecretEnvKey(key: string): boolean {
  return key.startsWith('SANDBOT_SECRET_')
}

/**
 * L'env del processo docker sull'HOST (F2): quello del daemon + i SOLI
 * segreti. HOME del bot e le altre variabili non segrete non ci entrano più:
 * il client docker legge ~/.docker (contesti, socket di Docker Desktop,
 * Colima, OrbStack) dalla HOME del daemon, non dalla home del bot nel box.
 */
export function dockerClientEnv(env: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(env).filter(([key]) => isSecretEnvKey(key)))
}

/** Aggiunge all'argv i `-e`: i segreti col solo NOME, le altre KEY=VALORE. */
function pushEnvArgv(argv: string[], env: Record<string, string>): void {
  for (const [key, value] of Object.entries(env)) {
    argv.push('-e', isSecretEnvKey(key) ? key : `${key}=${value}`)
  }
}

/**
 * H2: la home del bot DENTRO il container, prima di ogni exec. Il one-shot di
 * init crea /box/workspace e /box/home ma NON le home dei singoli bot, e gli
 * exec girano `-w /box/home/<agentId>`: senza home l'OCI runtime rifiuta il
 * chdir (rc 127) e il comando non parte. ARGV PURI: l'agentId è già validato
 * come id, mkdir -p è idempotente, nessuna shell.
 */
export function dockerEnsureHomeArgv(container: string, agentId: string): string[] {
  return ['exec', container, 'mkdir', '-p', boxHomePath(agentId)]
}

/**
 * `docker exec -i -w <home del bot> [-e …] <container> sh -c <command>` — il
 * comando del modello resta un unico elemento argv. Il default del `-w` è
 * BOX_MOUNT, che esiste SEMPRE (Q1, fase 14 correzioni 2: regola del modulo —
 * il workdir di un exec non è mai una cartella che può non esserci).
 */
export function dockerExecArgv(container: string, command: string, opts: DockerExecOptions = {}): string[] {
  const argv = ['exec', '-i', '-w', opts.workdir ?? BOX_MOUNT]
  pushEnvArgv(argv, opts.env ?? {})
  argv.push(container, 'sh', '-c', command)
  return argv
}

/** Lettura file: il path è un argomento di cat, mai shell. */
export function dockerReadFileArgv(container: string, path: string): string[] {
  return ['exec', '-i', '-w', BOX_MOUNT, container, 'cat', '--', path]
}

/**
 * Scrittura byte-exact e ATOMICA (§5.2 + fase 11 punto 1): la stringa
 * `sh -c` è COSTANTE — il path entra come argomento posizionale ($1) e il
 * contenuto arriva via stdin. La scrittura avviene su un file temporaneo
 * NELLA STESSA cartella e poi rinomina: un altro bot non legge mai un file
 * a metà (il rename è atomico).
 */
export const DOCKER_WRITE_SH = 'mkdir -p "$(dirname "$1")" && cat > "$1.sandbot-tmp" && mv -f "$1.sandbot-tmp" "$1"'

export function dockerWriteFileArgv(container: string, path: string): string[] {
  return ['exec', '-i', '-w', BOX_MOUNT, container, 'sh', '-c', DOCKER_WRITE_SH, 'sh', path]
}

export function dockerListDirArgv(container: string, path: string): string[] {
  return ['exec', '-i', '-w', BOX_MOUNT, container, 'ls', '-la', '--', path]
}

/** Esistenza per nome esatto: filtro con anchor regex, niente `| grep` su stringhe. */
export function dockerPsArgv(container: string): string[] {
  return ['ps', '-a', '--format', '{{.Names}}', '--filter', `name=^/${container}$`]
}

/** Esistenza di un volume per nome esatto (migrazione dai vecchi volumi). */
export function dockerVolumeLsArgv(volume: string): string[] {
  return ['volume', 'ls', '--format', '{{.Name}}', '--filter', `name=^/${volume}$`]
}

export function dockerStartArgv(container: string): string[] {
  return ['start', container]
}

/** G2: l'init (tini) del container esistente — `inspect -f` stampa true/false, argv puro. */
export function dockerBoxInitCheckArgv(container: string): string[] {
  return ['inspect', '-f', '{{.HostConfig.Init}}', container]
}

/**
 * BR3 (fase box-rete): la RETE del container esistente — `inspect -f` stampa
 * il NetworkMode col quale è nato ('bridge', 'none', …). La rete si legge
 * solo alla creazione: se non è più quella della modalità corrente, il box
 * si RICREA (solo il container, i volumi mai).
 */
export function dockerContainerNetworkArgv(container: string): string[] {
  return ['inspect', '-f', '{{.HostConfig.NetworkMode}}', container]
}

/**
 * CC2 (fase computer-card): il box GIRA? — `inspect -f` stampa true/false,
 * argv puro come gli altri inspect di oggi. NON entra nell'argv map del
 * motore (il contratto BX5 resta a 66 chiavi): lo chiama solo la lettura
 * dello stato del box (box-runtime.ts), col ps di oggi per l'esistenza.
 */
export function dockerContainerRunningArgv(container: string): string[] {
  return ['inspect', '-f', '{{.State.Running}}', container]
}

/** G2: rimozione del SOLO container da ricreare (il volume non si tocca MAI). */
export function dockerBoxRmArgv(container: string): string[] {
  return ['rm', '-f', container]
}

/**
 * G2 (puro): il container esistente va RICREATO perché è nato senza --init?
 * L'output di dockerBoxInitCheckArgv è `true`/`false`; qualunque altra cosa
 * (vuoto, errore, testo inatteso) NON ricrea: si tiene il container che
 * funziona, la ricreazione è ottimale non vitale.
 */
export function boxNeedsRecreateForInit(inspectOutput: string): boolean {
  return inspectOutput.trim() === 'false'
}

/**
 * H1: controllo della scrivibilità del box dopo lo start — argv PURO, `test
 * -w` gira nel container CON l'utente del container: se fallisce, meglio un
 * errore chiaro qui che permessi negati sparsi a ogni write-file.
 */
export function dockerBoxWritableArgv(container: string): string[] {
  return ['exec', container, 'test', '-w', `${BOX_MOUNT}/workspace`]
}

/**
 * Who owns the folder of the bots, asked as root when the check above fails: that check fails also when the bots
 * have no process left to start, and then the folder is fine. One process and no shell, so that an answer is an answer:
 * the number of the owner, nothing when the folder is missing, an error when the box could not start even this.
 */
export function dockerBoxOwnerArgv(container: string): string[] {
  return ['exec', '-u', '0', container, 'find', BOX_MOUNT, '-maxdepth', '1', '-name', 'workspace', '-printf', '%U']
}

// ---- fase 11 (punto 3): comandi in background con docker exec -d ----

/**
 * Il wrapper COSTANTE del comando in background (puro): il comando, il log,
 * l'exit code e il pid entrano come argomenti posizionali ($1..$4). Il
 * comando gira con `sh -c "$1"` (un comando con spazi e && è un COMANDO, non
 * un nome di programma) dentro un GRUPPO DI PROCESSI suo: con setsid (c'è in
 * ubuntu:24.04) il pid scritto è quello del GRUPPO, così il kill termina
 * anche i figli (es. npm run build → node); senza setsid (macOS host) il
 * gruppo è quello del wrapper, che la modalità host avvia già detached. Il
 * wrapper crea la cartella dei file e scrive pid ed exit file LUI: la fine
 * del comando non dipende dal daemon (sopravvive al riavvio, F3).
 */
export const DOCKER_BG_WRAPPER_SH = [
  'mkdir -p "$(dirname "$2")"',
  'if command -v setsid >/dev/null 2>&1; then',
  '  setsid sh -c "$1" >"$2" 2>&1 &',
  '  cmd=$!',
  '  echo "$cmd" >"$4"',
  'else',
  '  sh -c "$1" >"$2" 2>&1 &',
  '  cmd=$!',
  '  echo "$$" >"$4"',
  'fi',
  'wait "$cmd"',
  'echo "$?" >"$3"'
].join('\n')

export function dockerExecBackgroundArgv(
  container: string,
  command: string,
  opts: DockerExecOptions,
  paths: { log: string; exit: string; pid: string }
): string[] {
  const argv = ['exec', '-d', '-w', opts.workdir ?? BOX_MOUNT]
  pushEnvArgv(argv, opts.env ?? {})
  argv.push(container, 'sh', '-c', DOCKER_BG_WRAPPER_SH, 'sh', command, paths.log, paths.exit, paths.pid)
  return argv
}

/**
 * Kill del GRUPPO di processi del comando nel container (F1 + G1): ARGV PURI,
 * niente `sh -c` — in ubuntu:24.04 /bin/sh è dash e il suo kill INTERNO non
 * accetta `--` (`sh: 1: kill: Illegal number: -`). Senza shell docker exec
 * esegue il /usr/bin/kill di procps, che lo accetta: il pid del file è il
 * pgid (setsid), l'operando negativo termina tutto il gruppo. '0' è il segnale
 * di sola ESISTENZA (il controllo dopo la grazia), TERM e KILL come in host.
 * P2 (fase 14 correzioni): il kill degli orfani del browser passa `user`
 * 1001:1001 — il server MCP del browser è di pwuser, e un kill come 1000
 * riceverebbe EPERM lasciando l'orfano col SingletonLock del profilo.
 */
export type DockerKillSignal = 'TERM' | 'KILL' | 'HUP' | '0'

export function dockerKillGroupArgv(container: string, pgid: number, signal: DockerKillSignal, user: string = CONTAINER_USER): string[] {
  return ['exec', '-u', user, container, 'kill', `-${signal}`, '--', `-${pgid}`]
}

/**
 * Dimensione di un file nel box (F6): argv PURO — il path del modello è un
 * argomento di stat, MAI una shell (`wc -c < "${path}"` eseguiva comandi
 * nascosti nel path prima della card).
 */
export function dockerStatSizeArgv(container: string, path: string): string[] {
  return ['exec', '-i', '-w', BOX_MOUNT, container, 'stat', '-c', '%s', '--', path]
}

/** Size, then what changes when the file is replaced or rewritten: inode and last change. */
export function dockerStatVersionArgv(container: string, path: string): string[] {
  return ['exec', '-i', '-w', BOX_MOUNT, container, 'stat', '-c', '%s %i %z', '--', path]
}
