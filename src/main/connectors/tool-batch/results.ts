// Connectors — gli errori del blocco, i suoi dati e i segreti in ogni foglia.
// tool-batch.ts riesporta i nomi pubblici di tutti i moduli.

import { redactComposioSecrets } from '../composio-actions'

// ---- gli errori del blocco (C7 punto 4) ----

/**
 * COMPOSIO_MULTI_EXECUTE_TOOL riporta un blocco fallito come «N out of M
 * tools failed» e mette l'errore VERO di ogni azione in `data.results`
 * (Rakazo composio-connector.ts:1033–1060, composioResultError): si
 * tengono, troncati a 500 caratteri e al massimo 5, ripuliti dai segreti —
 * altrimenti il modello non distingue «messaggio non trovato» da
 * un'integrazione rotta.
 */
export function composioResultError(summary: string, data: unknown): string {
  const results = (data as { results?: unknown } | null | undefined)?.results
  if (!Array.isArray(results)) return summary
  const details = results.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return []
    const item = entry as {
      tool_slug?: unknown
      error?: unknown
      response?: { error?: unknown } | null
    }
    const error = [item.error, item.response?.error].find(
      (value): value is string => typeof value === 'string' && value.length > 0
    )
    if (!error) return []
    const redacted = redactComposioSecrets(error)
    const detail = redacted.length > 500 ? `${redacted.slice(0, 500)}…` : redacted
    return [typeof item.tool_slug === 'string' ? `${item.tool_slug}: ${detail}` : detail]
  })
  if (details.length === 0) return summary
  const shown = details.slice(0, 5)
  const more = details.length - shown.length
  return `${summary}: ${shown.join('; ')}${more > 0 ? `; +${more} more` : ''}`
}

/** Cerca in un risultato MCP del blocco il campo data (JSON) per composioResultError. */
export function batchResultData(output: string): unknown {
  try {
    const parsed = JSON.parse(output) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const record = parsed as Record<string, unknown>
      return record.data ?? record
    }
    return parsed
  } catch {
    return undefined
  }
}

// ---- i segreti in ogni foglia (C7 punto 1) ----

/**
 * Maschera i segreti in OGNI FOGLIA del valore (redactLeaves di Rakazo,
 * approval-ask.ts:308–317): l'escaping JSON potrebbe nascondere un segreto
 * alla redazione del solo testo pianeggiante.
 */
export function redactBatchLeaves<T>(value: T): T {
  if (typeof value === 'string') return redactComposioSecrets(value) as unknown as T
  if (Array.isArray(value)) return value.map((item) => redactBatchLeaves(item)) as unknown as T
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, item]) => [k, redactBatchLeaves(item)])
    ) as unknown as T
  }
  return value
}
