// Sandbox — il builder della CLI Apple e la pulizia: voci di ls, builder in corsa o fermi, cleanup e rimozione di immagini e volumi.
// apple-container-argv.ts riesporta i nomi pubblici di tutti i moduli.

/** Una voce dell'elenco `ls -a --format json` già ridotta ai campi che contano (U4). */
interface AppleLsEntry { id: string; state: string; labels: Record<string, string>; created: string | null; image: string | null }

/** Le voci dell'elenco `ls -a --format json` (PURO): null se non è JSON valido. */
function appleLsEntries(stdout: string): AppleLsEntry[] | null {
  let o: unknown
  try { o = JSON.parse(stdout) } catch { return null }
  if (!Array.isArray(o)) return null
  const entries: AppleLsEntry[] = []
  for (const el of o) {
    const c = el as { configuration?: { id?: unknown; labels?: unknown; creationDate?: unknown; image?: { reference?: unknown } }; id?: unknown; status?: { state?: unknown } }
    const id = c?.configuration?.id ?? c?.id
    if (typeof id !== 'string' || id === '') continue
    const labels = (c?.configuration?.labels ?? {}) as Record<string, unknown>
    entries.push({
      id,
      state: typeof c?.status?.state === 'string' ? c.status.state : '',
      created: typeof c?.configuration?.creationDate === 'string' ? c.configuration.creationDate : null,
      image: typeof c?.configuration?.image?.reference === 'string' ? c.configuration.image.reference : null,
      labels: Object.fromEntries(Object.entries(labels).filter(([, v]) => typeof v === 'string')) as Record<string, string>
    })
  }
  return entries
}

/** L'etichetta con cui la CLI Apple marca il container del costruttore (builder). */
export const APPLE_BUILDER_ROLE_LABEL = 'com.apple.container.resource.role'

/**
 * U4 (fase prima-release): il builder è ACCESO? (una build è in corso) —
 * dall'uscita di `ls -a --format json` (fixture ls-a-prima-release): la
 * voce con l'etichetta del builder in state 'running'. null = uscita non
 * valida: non si decide, il chiamante resta prudente.
 */
export function appleBuilderRunningFromLsJson(stdout: string): boolean | null {
  const entries = appleLsEntries(stdout)
  if (entries === null) return null
  return entries.some((e) => e.labels[APPLE_BUILDER_ROLE_LABEL] === 'builder' && e.state === 'running')
}

/**
 * La pulizia Apple della UI «Libera spazio» (U4, fase prima-release): il
 * builder FERMO si cancella con `container builder delete` (il costruttore
 * delle immagini con la sua cache: si ricrea da solo alla prossima build),
 * POI `container image prune` SENZA --all (solo le immagini orfane). A
 * builder ACCESO una build è in corso: NESSUN argv; a lettura sconosciuta
 * si fa solo la parte sicura (le orfane). MAI `container prune` (col box
 * fermo cancellerebbe anche lui) e MAI `image prune --all` (tolgerebbe
 * l'immagine base di Playwright, che serve alla build).
 */
export function appleCleanupArgv(builderRunning: boolean | null): string[][] {
  if (builderRunning === true) return [] // build in corso: NESSUNA pulizia
  return [...(builderRunning === false ? [['builder', 'delete'] as string[]] : []), ['image', 'prune']]
}

export interface AppleBuilder { id: string; running: boolean; created: string | null; image: string | null }

/** The builder in the output of `ls -a --format json`. null = unreadable, so nothing is decided. */
export function appleBuilderFromLsJson(stdout: string): AppleBuilder | 'absent' | null {
  const entries = appleLsEntries(stdout)
  if (entries === null) return null
  const b = entries.find((e) => e.labels[APPLE_BUILDER_ROLE_LABEL] === 'builder')
  return b ? { id: b.id, running: b.state === 'running', created: b.created, image: b.image } : 'absent'
}

export function appleBuilderStopArgv(): string[] {
  return ['builder', 'stop']
}

/** --force: right after a build the builder is still on. */
export function appleBuilderDeleteArgv(): string[] {
  return ['builder', 'delete', '--force']
}

export function appleRemoveImageArgv(tag: string): string[] {
  return ['image', 'delete', tag]
}

export function appleRemoveVolumesArgv(names: string[]): string[] {
  return ['volume', 'delete', ...names]
}
