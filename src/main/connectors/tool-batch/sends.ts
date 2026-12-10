// Connectors — il riconoscimento degli invii dentro il blocco.
// tool-batch.ts riesporta i nomi pubblici di tutti i moduli.

import { composioSendLikeName, stripToolkitPrefix } from '../composio-actions'
// K6 (ritocchi): composioToolkitOfSlug vive in shared (lo usa anche il renderer)
import { composioToolkitOfSlug } from '../../../shared/composio-names'
import { toolBatchOf, type ComposioBatchItem, batchActions } from './batch'
import { COMPOSIO_MULTI_EXECUTE_TOOL } from './names'

// ---- il riconoscimento degli invii dentro il blocco (C7 punto 3) ----

/** La voce del blocco è un invio? (composioSendLikeName sullo slug senza prefisso). */
export function batchItemIsSend(item: ComposioBatchItem, connectedSlugs: readonly string[] = []): boolean {
  const toolkit = composioToolkitOfSlug(item.slug, connectedSlugs)
  return composioSendLikeName(stripToolkitPrefix(toolkit, item.slug))
}

/**
 * C7 punto 3: le voci d'invio ESCONO dal blocco e diventano una bozza
 * ciascuna; le altre restano e passano dal gate C2. Il risultato dice al
 * modello quali azioni sono diventate bozze.
 */
export function extractBatchSends(
  args: Record<string, unknown>,
  connectedSlugs: readonly string[] = []
): { sends: ComposioBatchItem[]; rest: ComposioBatchItem[]; restArgs: Record<string, unknown> | null } {
  const shape = toolBatchOf(COMPOSIO_MULTI_EXECUTE_TOOL)!
  const parsed = batchActions(shape, args)
  const sends: ComposioBatchItem[] = []
  const rest: ComposioBatchItem[] = []
  for (const item of parsed.items) {
    if (item.slug && batchItemIsSend(item, connectedSlugs)) sends.push(item)
    else if (item.slug) rest.push(item)
    // le voci SENZA slug non sono invii: restano nel blocco (complete false → card)
    else rest.push(item)
  }
  if (sends.length === 0) return { sends, rest, restArgs: null }
  const restArgs: Record<string, unknown> = {
    ...args,
    tools: rest.map((item) => ({
      tool_slug: item.slug,
      arguments: item.arguments,
      ...(item.account ? { account: item.account } : {})
    })),
    sync_response_to_workbench: false
  }
  return { sends, rest, restArgs }
}

/** La via della bozza di una voce d'invio: lo STESSO strumento del blocco con UNA sola voce. */
export function batchSendViaArgs(item: ComposioBatchItem): Record<string, unknown> {
  return {
    tools: [{ tool_slug: item.slug, arguments: item.arguments, ...(item.account ? { account: item.account } : {}) }],
    sync_response_to_workbench: false
  }
}
