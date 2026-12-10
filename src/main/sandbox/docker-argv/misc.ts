// Sandbox — le utility di servizio del box: realpath, find, base64, test di un percorso, copia, stop e df.
// docker-argv.ts riesporta i nomi pubblici di tutti i moduli.

import { CONTAINER_USER, BOX_MOUNT } from './box'

// ---- fase 19b (T3): i FILE del box — viste dell'utente, argv puri ----

/**
 * Il PERCORSO REALE di un path del box (fase 19b, T3.1): `realpath -e --` COME
 * 1000, argv puri — il controllo dei confini si fa sul percorso reale, così un
 * symlink che esce da /box non passa. `--` qui è accettato (realpath è di
 * coreutils, NON come il `test` di V3-bis) e il path è ASSOLUTO, costruito
 * dal daemon. `-e`: un path che non esiste non risolve (è l'errore giusto).
 */
export function dockerRealpathArgv(container: string, path: string): string[] {
  return ['exec', '-i', '-u', CONTAINER_USER, '-w', BOX_MOUNT, container, 'realpath', '-e', '--', path]
}

/**
 * L'elenco di una cartella del box (fase 19b, T3.1): `find -mindepth 1
 * -maxdepth 1 -printf '%y\t%s\t%T@\t%f\n'` COME 1000, argv puri — tipo,
 * dimensione, mtime e nome separati da TAB (il parse è in computer-files,
 * puro; i nomi con a capo restano fuori perché rompono le righe).
 */
export const FIND_LIST_PRINTF = '%y\\t%s\\t%T@\\t%f\\n'

export function dockerFindListArgv(container: string, path: string): string[] {
  return ['exec', '-i', '-u', CONTAINER_USER, '-w', BOX_MOUNT, container, 'find', path, '-mindepth', '1', '-maxdepth', '1', '-printf', FIND_LIST_PRINTF]
}

/**
 * La lettura dei byte di un file del box come base64 (fase 19b, T3.1), COME
 * 1000: come dockerBrowserReadB64Argv — il binario nel canale stdout di una
 * stringa JS si corromperebbe, e l'UTF-8 rigoroso di files:read ha bisogno dei
 * BYTE veri. `-w 0`: niente a capo ogni 76 colonne.
 */
export function dockerBoxReadB64Argv(container: string, path: string): string[] {
  return ['exec', '-i', '-u', CONTAINER_USER, container, 'base64', '-w', '0', '--', path]
}

/**
 * Un controllo `test` su un path ASSOLUTO del box (fase 19b, T3.1): -f per «è
 * un file» (i download non prendono cartelle), -e per «esiste già» (upload).
 * V3-bis: il `test` di coreutils NON accetta `--`, ma il path è costruito dal
 * daemon e inizia SEMPRE con /box — non può mai iniziare per «-».
 */
export function dockerTestPathArgv(container: string, flag: '-f' | '-e' | '-d', path: string): string[] {
  return ['exec', '-u', CONTAINER_USER, container, 'test', flag, path]
}

// ---- fase box-container (BX1/BX3): le operazioni del motore che mancavano —
// cp box→Mac FORMALIZZATA (prima assemblata inline in due punti), lo STOP del
// box e lo spazio su disco (df, prune sicura, rimozione immagine/volumi). Le
// funzioni di PRIMA non cambiano di un byte: il test di BX5 confronta.

/** La copia box → Mac (BX1): l'argv che sandbox e library assemblavano inline. */
export function dockerCpFromBoxArgv(container: string, boxPath: string, macPath: string): string[] {
  return ['cp', `${container}:${boxPath}`, macPath]
}

/** Lo STOP del box (BX3: «Rimuovi» l'immagine ferma prima il box). */
export function dockerStopArgv(container: string): string[] {
  return ['stop', container]
}

/** Lo spazio su disco del motore (BX3): `system df` in JSON. */
export function dockerDfArgv(): string[] {
  return ['system', 'df', '--format', 'json']
}
