// Sandbox — la migrazione dai volumi vecchi: chown, link del workspace, migrazione, marker, spazio su disco e potatura.
// apple-container-argv.ts riesporta i nomi pubblici di tutti i moduli.

import { BOX_MOUNT, DOCKER_BOX_INIT_SH, DOCKER_BOX_MIGRATE_SH, BOX_MIGRATION_MARKER } from '../docker-argv'

// ---- migrazione dai volumi vecchi e spazio su disco ----

export function appleBoxChownArgv(volume: string, image: string): string[] {
  return ['run', '--rm', '-v', `${volume}:${BOX_MOUNT}`, image, 'sh', '-c', DOCKER_BOX_INIT_SH]
}

/**
 * D7 (fase deleghe): il collegamento /workspace → /box/workspace nel
 * container in corsa (come root, ln -sfn idempotente) e il suo check — gli
 * STESSI argv di Docker: il contratto della CLI (engine-cli-contract) è
 * quello che Podman e WSL2 riusano.
 */
export function appleWorkspaceLinkArgv(container: string): string[] {
  return ['exec', '-u', '0', container, 'ln', '-sfn', `${BOX_MOUNT}/workspace`, '/workspace']
}

/** D7: il check del collegamento. */
export function appleWorkspaceLinkCheckArgv(container: string): string[] {
  return ['exec', container, 'test', '-L', '/workspace']
}

export function appleBoxMigrateArgv(oldVolume: string, agentId: string, image: string, boxVolume: string): string[] {
  return ['run', '--rm', '-v', `${oldVolume}:/from:ro`, '-v', `${boxVolume}:${BOX_MOUNT}`, image, 'sh', '-c', DOCKER_BOX_MIGRATE_SH, 'sh', agentId]
}

export function appleBoxMarkerCheckArgv(image: string, boxVolume: string): string[] {
  return ['run', '--rm', '-v', `${boxVolume}:${BOX_MOUNT}`, image, 'test', '-f', BOX_MIGRATION_MARKER]
}

export function appleBoxMarkerWriteArgv(image: string, boxVolume: string): string[] {
  return ['run', '--rm', '-v', `${boxVolume}:${BOX_MOUNT}`, image, 'touch', BOX_MIGRATION_MARKER]
}

export function appleDfArgv(): string[] {
  return ['system', 'df', '--format', 'json']
}

/** La pulizia SICURA (BX3): SOLO immagini dangling (mai la nostra, col tag). */
export function applePruneSafeArgv(): string[][] {
  return [['image', 'prune']]
}
