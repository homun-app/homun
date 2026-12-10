// Connectors — la forma del blocco e le sue azioni.
// tool-batch.ts riesporta i nomi pubblici di tutti i moduli.

import { COMPOSIO_MULTI_EXECUTE_TOOL } from './names'

/** La forma del blocco (come ToolBatch di Rakazo, più il campo account). */
export interface ComposioBatchShape {
  items: 'tools'
  action: 'tool_slug'
  arguments: 'arguments'
  account: 'account'
}

/** La forma del blocco, riconosciuta PER NOME su qualunque server MCP. */
export function toolBatchOf(originalToolName: string): ComposioBatchShape | undefined {
  return originalToolName === COMPOSIO_MULTI_EXECUTE_TOOL
    ? { items: 'tools', action: 'tool_slug', arguments: 'arguments', account: 'account' }
    : undefined
}

/** Una voce del blocco: slug, argomenti (sempre oggetto) e account opzionale. */
export interface ComposioBatchItem {
  slug: string
  arguments: Record<string, unknown>
  account?: string
}

/** Le azioni di una chiamata al blocco (batchActions di Rakazo + le voci). */
export interface ComposioBatchActions {
  /** gli slug DISTINCT nell'ordine della chiamata */
  actions: string[]
  /** le voci nell'ordine della chiamata (arguments sempre oggetto) */
  items: ComposioBatchItem[]
  /**
   * false se `tools` manca o è vuoto, o se una voce non ha un tool_slug
   * stringa non vuota (batchActions di Rakazo): niente da mostrare, la
   * chiamata chiede SEMPRE.
   */
  complete: boolean
}

/** Gli argomenti di una voce, come oggetto o stringa JSON (objectArguments di Rakazo). */
export function objectArguments(value: unknown): Record<string, unknown> {
  let parsed = value
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value)
    } catch {
      return {}
    }
  }
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {}
}

/**
 * Le azioni di una chiamata al blocco: `actions` sono gli slug distinti,
 * `items` le voci nell'ordine (con gli argomenti già oggetto). `complete`
 * è false quando una voce non nomina un'azione o il blocco è vuoto (Rakazo
 * batchActions:455–477) → la chiamata chiede sempre.
 */
export function batchActions(shape: ComposioBatchShape, args: unknown): ComposioBatchActions {
  const items = args && typeof args === 'object' ? (args as Record<string, unknown>)[shape.items] : undefined
  if (!Array.isArray(items)) return { actions: [], items: [], complete: false }
  const actions = new Set<string>()
  const out: ComposioBatchItem[] = []
  let complete = items.length > 0
  for (const item of items) {
    const entry = item && typeof item === 'object' ? (item as Record<string, unknown>) : {}
    const slug = entry[shape.action]
    if (typeof slug === 'string' && slug.trim()) {
      const trimmed = slug.trim()
      actions.add(trimmed)
      const account = entry[shape.account]
      out.push({
        slug: trimmed,
        arguments: objectArguments(entry[shape.arguments]),
        ...(typeof account === 'string' && account.trim() ? { account: account.trim() } : {})
      })
    } else {
      complete = false
      out.push({ slug: '', arguments: objectArguments(entry[shape.arguments]) })
    }
  }
  return { actions: [...actions], items: out, complete }
}
