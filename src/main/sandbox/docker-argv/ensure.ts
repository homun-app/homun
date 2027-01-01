// Sandbox — la creazione del box: piano di ensure, controlli, init e migrazione.
// docker-argv.ts riesporta i nomi pubblici di tutti i moduli.

import { CONTAINER_USER, BOX_CONTAINER, BOX_VOLUME, BOX_MOUNT, type BoxLimits } from './box'
import { PLUGINS_VOLUME, PLUGINS_MOUNT } from './mounts'
import { BROWSER_VOLUME, BROWSER_MOUNT } from './browser'

export interface BoxEnsureFacts {
  exists: boolean
  /** l'inspect dell'init NON chiede la ricreazione (G2). */
  initOk: boolean
  /** esito di dockerBoxWritableArgv dopo lo start (H1); ignoto se initOk è falso. */
  writable?: boolean
  /**
   * fase 11b (punto 1): il container esistente è nato con l'immagine CORRENTE
   * (inspect -f {{.Config.Image}} = tag attuale). true = a posto; false =
   * immagine diversa → ricreazione; undefined = inspect non riuscito → si
   * tiene il container che funziona (come G2, la ricreazione è ottimale).
   */
  imageOk?: boolean
  /**
   * M4: il container ha il volume dei plugin montato /plugins:ro. false =
   * nato prima della correzione → ricreazione (solo il container, il volume
   * /box non si tocca MAI); undefined = inspect non riuscito → si tiene.
   */
  pluginsMountOk?: boolean
  /**
   * P2 (fase 14 correzioni): il container ha il volume del browser montato
   * /browser:rw. false = nato prima della correzione → ricreazione (solo il
   * container, i volumi non si toccano MAI); undefined = inspect non riuscito
   * → si tiene.
   */
  browserMountOk?: boolean
  /**
   * BR3 (fase box-rete): la rete del box esistente è quella che la modalità
   * corrente richiede. false = nato con l'altra → ricreazione 'rete-cambiata'
   * (la rete si legge solo alla creazione); undefined = inspect non riuscito
   * → in `none` si ricrea lo stesso (fail closed), in `bridge` si tiene il
   * box che funziona (regola di oggi).
   */
  networkOk?: boolean
}

export type BoxEnsurePlan =
  | { kind: 'use' }
  | { kind: 'recreate'; reason: 'senza-init' | 'volume-di-root' | 'immagine-vecchia' | 'mount-plugin-mancante' | 'mount-browser-mancante' | 'rete-cambiata' }
  | { kind: 'create' }

/**
 * H1 (puro): cosa fare del container del box. Non esiste → creazione (col
 * one-shot di init prima del create). Esiste senza --init (G2) → UNA
 * ricreazione. Esiste con init a posto → decide `test -w`: un volume
 * diventato di root (container nato prima di :nocopy) si riconquista con la
 * ricreazione, che ripassa dal one-shot di init (mkdir+chown) come oggi.
 * Punto 1: container nato con un'immagine DIVERSA (Dockerfile cambiato) →
 * stessa regola di G2/H1: si ricrea il SOLO container, il volume non si tocca.
 * M4: container nato SENZA il mount /plugins:ro (prima della correzione) →
 * stessa regola: si ricrea il SOLO container, il volume /box resta intatto.
 * P2 (fase 14 correzioni): container nato SENZA il mount /browser:rw (prima
 * della correzione) → stessa regola: si ricrea il SOLO container, i volumi
 * restano intatti (la ricreazione ripassa dal one-shot della radice di
 * /browser, che è idempotente).
 */
export function boxEnsurePlan(facts: BoxEnsureFacts): BoxEnsurePlan {
  if (!facts.exists) return { kind: 'create' }
  if (!facts.initOk) return { kind: 'recreate', reason: 'senza-init' }
  if (facts.imageOk === false) return { kind: 'recreate', reason: 'immagine-vecchia' }
  if (facts.pluginsMountOk === false) return { kind: 'recreate', reason: 'mount-plugin-mancante' }
  if (facts.browserMountOk === false) return { kind: 'recreate', reason: 'mount-browser-mancante' }
  // BR3: la rete si legge solo alla creazione — nata con l'ALTRA rete, il box
  // si ricrea (solo il container, i volumi mai). networkOk undefined (inspect
  // caduto) qui NON basta: il chiamante lo sa e in `none` passa false
  if (facts.networkOk === false) return { kind: 'recreate', reason: 'rete-cambiata' }
  return facts.writable ? { kind: 'use' } : { kind: 'recreate', reason: 'volume-di-root' }
}

/** The folder of the bots is missing or of someone else: only then the box is made again. No answer proves nothing. */
export function boxVolumeLost(owner: { exitCode: number | null; stdout: string }): boolean {
  return owner.exitCode === 0 && owner.stdout.trim() !== CONTAINER_USER.split(':')[0]
}

/**
 * H1 (puro): esito del controllo `test -w` DOPO la (ri)creazione. Se il box
 * resta non scrivibile l'errore è CHIARO e non si riprova: la ricreazione è
 * UNA sola, i dati nel volume non sono stati toccati.
 */
export function boxCreateCheck(writable: boolean): { ok: true } | { ok: false; error: string } {
  if (writable) return { ok: true }
  return {
    ok: false,
    error: `the box is not writable by the container user (${CONTAINER_USER}): docker exec ${BOX_CONTAINER} test -w ${BOX_MOUNT}/workspace failed — volume ${BOX_VOLUME} remains root's despite the init one-shot; the data inside was not touched`
  }
}

/**
 * Hardening del container condiviso a creazione (§5.2 + punto 1 + G2 + M4 +
 * P2 fase 14 correzioni): non-root, cap-drop, no-new-privs, limiti CONDIVISI e
 * configurabili (memoria 4g, cpu 2, pids 1024 di default). Volume unico montato
 * su /box. `--init` è tini di Docker (G2): PID 1 raccoglie i processi zombie —
 * con `sleep infinity` non lo farebbe, e gli zombie di un box a vita lunga
 * consumerebbero il tetto --pids-limit condiviso. H1: il volume è montato
 * `:nocopy` — alla prima mount di un volume VUOTO docker copia nel volume
 * contenuto E proprietà della cartella di destinazione dell'immagine, e `-w
 * /box` la fa nascere di root nel rootfs: il chown del one-shot verrebbe
 * sovrascritto e, non-root con --cap-drop ALL, nessuno scriverebbe più nulla
 * nel box. M4: il volume DEDICATO dei plugin è montato `/plugins:ro` — la sola
 * lettura la impone il KERNEL, non un chmod (che il bot, proprietario di
 * /box, potrebbe scavalcare riscrivendo workdir e codice dei server stdio).
 * P2: il volume DEDICATO del browser è montato `/browser` (rw) — TUTTO lo
 * stato del browser (profilo, output, pid) vive lì, di proprietà di 1001
 * (pwuser): la shell del bot (1000) non può né elencarlo né prepararne percorsi
 * in anticipo, e il cookie di sessione di un login non finisce in un file che
 * il bot può leggere.
 */
export function dockerBoxCreateArgv(container: string, volume: string, network: 'bridge' | 'none', limits: BoxLimits, image: string): string[] {
  return [
    'create',
    '--name', container,
    '--user', CONTAINER_USER,
    '--cap-drop', 'ALL',
    '--security-opt', 'no-new-privileges',
    '--init',
    '--pids-limit', String(limits.pids),
    '--memory', limits.memory,
    '--cpus', String(limits.cpus),
    '--network', network,
    '-v', `${volume}:${BOX_MOUNT}:nocopy`,
    '-v', `${PLUGINS_VOLUME}:${PLUGINS_MOUNT}:ro`,
    '-v', `${BROWSER_VOLUME}:${BROWSER_MOUNT}`,
    '-w', BOX_MOUNT,
    '-i',
    image,
    'sleep', 'infinity'
  ]
}

/**
 * Init del volume alla prima creazione: il volume appena montato è di root,
 * ma il container gira non-root con --cap-drop ALL (root senza CAP_CHOWN non
 * può chownare). Un one-shot con la stessa immagine, root e senza hardening,
 * sistema la proprietà una volta sola. H1: la stringa `sh -c` è COSTANTE e
 * crea workspace e home PRIMA del chown — il volume non è più VUOTO e il
 * copy-up di docker non ha più niente da sovrascrivere alla prima mount
 * (il create monta comunque :nocopy: due difese indipendenti).
 */
export const DOCKER_BOX_INIT_SH = `mkdir -p ${BOX_MOUNT}/workspace ${BOX_MOUNT}/home && chown -R ${CONTAINER_USER} ${BOX_MOUNT}`

/**
 * D7 (fase deleghe): il collegamento /workspace → /box/workspace DENTRO il
 * container in corsa — come ROOT (la radice del fs del container è
 * dell'utente 0), IDEMPOTENTE (ln -sfn: symlink, force, no-dereference: due
 * avviti non sbagliano). Il prompt dice /workspace e i tool dei file lo
 * accettano già: così anche `run-command ls /workspace` FUNZIONA nel box.
 */
export function dockerWorkspaceLinkArgv(container: string): string[] {
  return ['exec', '-u', '0', container, 'ln', '-sfn', `${BOX_MOUNT}/workspace`, '/workspace']
}

/** D7: il check del collegamento (test -L, come utente del container basta). */
export function dockerWorkspaceLinkCheckArgv(container: string): string[] {
  return ['exec', container, 'test', '-L', '/workspace']
}

export function dockerBoxChownArgv(volume: string, image: string): string[] {
  return ['run', '--rm', '-v', `${volume}:${BOX_MOUNT}`, image, 'sh', '-c', DOCKER_BOX_INIT_SH]
}

/**
 * Migrazione docker (punto 1): copia il contenuto del VECCHIO volume
 * `sandbot-<agentId>-box` nella home del bot dentro il box condiviso, con un
 * container one-shot. La stringa `sh -c` è COSTANTE (l'agentId viaggia come
 * $1); gli originali restano dove sono (la cancellazione la decide l'utente).
 * H1: il one-shot gira COME ROOT e non usa -w /box — senza il chown finale
 * la home del bot appena creata (e la copia) resterebbero di root e il bot
 * non potrebbe scriverci. Il marker toccato da root nella radice va bene,
 * la home e il workspace no.
 */
export const DOCKER_BOX_MIGRATE_SH = `mkdir -p "${BOX_MOUNT}/home/$1" && cp -a /from/. "${BOX_MOUNT}/home/$1/" && chown -R ${CONTAINER_USER} "${BOX_MOUNT}/home/$1"`

export function dockerBoxMigrateArgv(oldVolume: string, agentId: string, image: string): string[] {
  return [
    'run', '--rm',
    '-v', `${oldVolume}:/from:ro`,
    '-v', `${BOX_VOLUME}:${BOX_MOUNT}`,
    image, 'sh', '-c', DOCKER_BOX_MIGRATE_SH, 'sh', agentId
  ]
}

/** Marker della migrazione dentro il box (idempotenza): esistenza e scrittura. */
export const BOX_MIGRATION_MARKER = `${BOX_MOUNT}/.migrated-v1`

export function dockerBoxMarkerCheckArgv(image: string): string[] {
  return ['run', '--rm', '-v', `${BOX_VOLUME}:${BOX_MOUNT}`, image, 'test', '-f', BOX_MIGRATION_MARKER]
}

export function dockerBoxMarkerWriteArgv(image: string): string[] {
  return ['run', '--rm', '-v', `${BOX_VOLUME}:${BOX_MOUNT}`, image, 'touch', BOX_MIGRATION_MARKER]
}
