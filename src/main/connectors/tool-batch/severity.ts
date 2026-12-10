// Connectors — il toolkit di un'azione, la sua classificazione e la severità del blocco.
// tool-batch.ts riesporta i nomi pubblici di tutti i moduli.

import { classifyComposioToolName, stripToolkitPrefix } from '../composio-actions'
// K6 (ritocchi): composioToolkitOfSlug vive in shared (lo usa anche il renderer)
import { composioToolkitOfSlug } from '../../../shared/composio-names'

// ---- il toolkit di un'azione e la severità del blocco (C2 punto 1–2) ----

/**
 * Il toolkit di uno slug d'azione (A6 punto 1 / C2): il prefisso più lungo
 * fra gli slug noti (i toolkit collegati + la tabella dei comuni),
 * altrimenti il primo segmento. Il prefisso si TOGLIE prima di classificare
 * (GMAIL_SEND_EMAIL → SEND_EMAIL); sugli slug interi i pattern valgono
 * comunque (SEND_EMAIL contiene «send» con o senza GMAIL_). Da K6 dei
 * ritocchi l'implementazione sta in shared/composio-names.ts (la usa anche
 * il renderer) e qui si riesporta.
 */
export { composioToolkitOfSlug }

/** La classificazione di una voce del blocco: sullo slug SENZA il prefisso del toolkit. */
export function classifyBatchAction(slug: string, connectedSlugs: readonly string[] = []): 'read' | 'send' | 'write' | 'destructive' {
  const toolkit = composioToolkitOfSlug(slug, connectedSlugs)
  return classifyComposioToolName(stripToolkitPrefix(toolkit, slug))
}

/** La severità del blocco (C2 punto 2): decide l'azione PIÙ severa. */
export type ComposioBatchSeverity = 'read' | 'send' | 'write' | 'destructive'

const SEVERITY_ORDER: Record<ComposioBatchSeverity, number> = { read: 0, send: 1, write: 2, destructive: 3 }

/**
 * Decide l'azione più severa (Rakazo resolveActionApprovalForTools:482+):
 * destructive > write > send > read. Un'azione consentita non si porta dietro le altre. Il «send» resta sotto write: le voci d'invio escono dal
 * blocco e diventano bozze PRIMA del gate (C7 punto 3); se una resta
 * (bozza già in attesa), il blocco chiede come una scrittura.
 */
export function batchSeverity(kinds: readonly (ComposioBatchSeverity | 'connect')[]): ComposioBatchSeverity {
  return kinds.reduce<ComposioBatchSeverity>(
    (worst, k) => {
      const severity: ComposioBatchSeverity = k === 'connect' ? 'write' : k
      return SEVERITY_ORDER[severity] > SEVERITY_ORDER[worst] ? severity : worst
    },
    'read'
  )
}

/** La severità di una chiamata al blocco dalle sue azioni (fail closed: lista vuota → write). */
export function batchSeverityOfActions(actions: readonly string[], connectedSlugs: readonly string[] = []): ComposioBatchSeverity {
  if (actions.length === 0) return 'write'
  return batchSeverity(actions.map((slug) => classifyBatchAction(slug, connectedSlugs) as ComposioBatchSeverity))
}
