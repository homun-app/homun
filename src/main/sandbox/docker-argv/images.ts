// Sandbox — le immagini e i volumi: build, ispezione, potatura e rimozione.
// docker-argv.ts riesporta i nomi pubblici di tutti i moduli.

// ---- fase 11b (punto 1): l'immagine NOSTRA del box, costruita da noi ----

/** Timeout della build dell'immagine del box (base playwright + Chromium). */
export const BOX_IMAGE_BUILD_TIMEOUT_MS = 20 * 60_000

/** Esistenza dell'immagine del box per tag esatto. */
export function dockerImageInspectArgv(tag: string): string[] {
  return ['image', 'inspect', tag]
}

/** La dimensione in byte della NOSTRA immagine (BX3: la riga di «Spazio su disco»). */
export function dockerImageSizeArgv(tag: string): string[] {
  return ['image', 'inspect', '--format', '{{.Size}}', tag]
}

/** Con quale immagine è nato il container esistente (inspect -f, argv puro). */
export function dockerContainerImageArgv(container: string): string[] {
  return ['inspect', '-f', '{{.Config.Image}}', container]
}

/**
 * La build dell'immagine del box (punto 1): argv PURO, niente --platform —
 * la build è NATIVA per l'host (arm64 sul Mac arm64). Il contesto è la
 * cartella del Dockerfile (nessuna COPY serve: tutto arriva dalla base).
 * OBD3 (fase onboarding-b-dettagli): --progress=plain ESPLICITO (Docker
 * con BuildKit stampa lo stesso formato #N della CLI di Apple).
 */
export function dockerBuildArgv(tag: string, dockerfilePath: string, contextDir: string): string[] {
  return ['build', '--progress=plain', '-t', tag, '-f', dockerfilePath, contextDir]
}

/**
 * La PULIZIA SICURA (BX3): una SEQUENZA di argv. `image prune` SENZA -a tocca
 * SOLO le immagini dangling (la nostra porta il TAG: mai nominata) e
 * `builder prune -f` toglie la cache di build (1,15 GB sul Mac dell'utente a
 * fine 2026). MAI container prune: fermerebbe anche il box.
 */
export function dockerPruneSafeArgv(): string[][] {
  return [
    ['image', 'prune', '-f'],
    ['builder', 'prune', '-f']
  ]
}

/** La rimozione dell'immagine del box (BX3): il tag È nostro, mai -a. */
export function dockerRemoveImageArgv(tag: string): string[] {
  return ['image', 'rm', tag]
}

/** La rimozione dei volumi (BX3 «Elimina i file dei bot»): SOLO i nomi dati. */
export function dockerRemoveVolumesArgv(names: string[]): string[] {
  return ['volume', 'rm', ...names]
}
