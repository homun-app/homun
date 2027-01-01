// Sandbox — l'identità del box: utente, prefissi di test, nomi di container e volumi, immagine, mount e limiti.
// docker-argv.ts riesporta i nomi pubblici di tutti i moduli.

import { createHash } from 'node:crypto'

/** Utente non-root del container (ubuntu:24.04 → uid/gid 1000). */
export const CONTAINER_USER = '1000:1000'

// ---- fase 11 (punto 1): il box CONDIVISO, un solo container per utente ----

/**
 * Fase 19a correzioni (L9): il prefisso dei nomi del box di PROVA per la
 * verifica in Electron (vista e presa di controllo dal vivo). La variabile
 * d'ambiente SANDBOT_TEST_BOX_PREFIX vale SOLO se rispetta questa regex
 * (parte OBBLIGATORIAMENTE per `sbtest`). Letta UNA volta al caricamento del
 * modulo, come SANDBOT_BOX_DOCKERFILE.
 * M10 (fase 0.3.1001): un valore PRESENTE ma NON valido NON si ignora più in
 * silenzio (nel confronto era successo col prefisso `cfbox`: il box girava
 * coi nomi VERI dell'utente) — la sandbox NON parte, con errore chiaro nel
 * log del daemon e nella UI.
 */
export const SANDBOT_TEST_BOX_PREFIX_RE = /^sbtest[a-z0-9]{0,12}$/

/** Lo stato della variabile d'ambiente del prefisso di prova (PURO). */
export type TestBoxPrefixState =
  | { kind: 'absent' }
  | { kind: 'valid'; prefix: string }
  | { kind: 'invalid'; value: string }

export function testBoxPrefixState(env: NodeJS.ProcessEnv): TestBoxPrefixState {
  const v = env.SANDBOT_TEST_BOX_PREFIX
  if (v === undefined || v === '') return { kind: 'absent' }
  return SANDBOT_TEST_BOX_PREFIX_RE.test(v) ? { kind: 'valid', prefix: v } : { kind: 'invalid', value: v }
}

const TEST_BOX_PREFIX_STATE = testBoxPrefixState(process.env)

/** Il prefisso valido dell'ambiente (null = nessun box di prova). */
function validTestBoxPrefix(env: NodeJS.ProcessEnv): string | null {
  const s = testBoxPrefixState(env)
  return s.kind === 'valid' ? s.prefix : null
}

/** M10: il valore NON valido della variabile (null = assente o valida). */
export const INVALID_TEST_BOX_PREFIX: string | null =
  TEST_BOX_PREFIX_STATE.kind === 'invalid' ? TEST_BOX_PREFIX_STATE.value : null

/**
 * M10: l'errore chiaro quando il prefisso di prova non è valido (inglese:
 * finisce nei log tecnici e nei result che legge il modello; la riga della
 * UI ha il suo testo nel catalogo).
 */
export function invalidTestBoxPrefixError(value: string): string {
  return `invalid SANDBOT_TEST_BOX_PREFIX ("${value}"): it must start with "sbtest" followed by up to 12 lowercase letters/digits — the test sandbox will NOT start and will NEVER use the user's container names. Fix or unset the variable.`
}

export const TEST_BOX_PREFIX = validTestBoxPrefix(process.env)

/** Il container unico del box condiviso di tutti i bot (col prefisso di prova se attivo). */
export const BOX_CONTAINER = TEST_BOX_PREFIX ? `${TEST_BOX_PREFIX}-box` : 'sandbot-box'

/** Il volume persistente del box condiviso, montato su /box. */
export const BOX_VOLUME = BOX_CONTAINER

/**
 * Fase 11b (0c + punto 1): l'immagine del box è NOSTRA, costruita dal
 * Dockerfile nel repo (base playwright ufficiale, Playwright MCP esatto): sul
 * Mac arm64 l'`ubuntu:24.04` di Docker è amd64 e il box girerebbe emulato.
 * Il tag deriva dal CONTENUTO del Dockerfile (primi 12 hex dello sha256): cambia
 * il Dockerfile, cambia il tag, il container si ricrea — mai tag "latest".
 */
export const BOX_IMAGE_REPO = 'sandbot-box'

/** Il tag dell'immagine del box dal contenuto del Dockerfile (PURO). The line endings of Windows do not make another image. */
export function boxImageTag(dockerfileContent: string): string {
  return `${BOX_IMAGE_REPO}:${createHash('sha256').update(dockerfileContent.replaceAll('\r\n', '\n')).digest('hex').slice(0, 12)}`
}

/** Punto di montaggio del volume dentro il container. */
export const BOX_MOUNT = '/box'

/** La home di un bot dentro il box condiviso (/box/home/<agentId>). */
export function boxHomePath(agentId: string): string {
  return `${BOX_MOUNT}/home/${agentId}`
}

/** Limiti CONDIVISI del box (punto 1): configurabili nei settings sandbox.*. */
export interface BoxLimits {
  memory: string
  cpus: number
  pids: number
}

export const DEFAULT_BOX_LIMITS: BoxLimits = { memory: '4g', cpus: 2, pids: 1024 }
