// Connectors — il titolo del blocco dalla lingua della UI.
// Modulo interno: i suoi nomi li usano gli altri moduli di tool-batch/, non il barrel.

import { composioToolkitName } from '../composio-meta'
// K6 (ritocchi): composioToolkitOfSlug vive in shared (lo usa anche il renderer)
import { composioToolkitOfSlug, localizedActionName } from '../../../shared/composio-names'

// ---- il titolo del blocco dalla lingua della UI (C7 punto 1) ----

/**
 * Il nome dell'azione del blocco localizzato con localizedActionName (shared/
 * composio-names.ts): «Invia email» in italiano, il nome originale in inglese.
 * Lo slug arriva COME LO MANDA IL SERVER (GMAIL_SEND_EMAIL): bareActionSlug
 * di composio-names sa togliere il prefisso del toolkit.
 */
export function localizedBatchActionName(slug: string, uiLang: 'it' | 'en', fallback?: string): string {
  return localizedActionName(slug, uiLang) ?? fallback ?? slug
}

/** Il nome del toolkit di uno slug per la card: nome umano se noto, altrimenti lo slug. */
export function batchAppLabel(slug: string, connectedSlugs: readonly string[] = []): string {
  return composioToolkitName(composioToolkitOfSlug(slug, connectedSlugs))
}
