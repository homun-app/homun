// Connectors — le letture del PROXY e la ripetibilità di una chiamata MCP.
// tool-batch.ts riesporta i nomi pubblici di tutti i moduli.

import { composioToolPolicy } from '../composio-meta'
import { COMPOSIO_MULTI_EXECUTE_TOOL, COMPOSIO_SEARCH_TOOLS_TOOL, COMPOSIO_PROXY_EXECUTE_TOOL, SEARCH_TOOLS_ACTIONS_NOTE } from './names'
import { toolBatchOf, batchActions } from './batch'
import { classifyBatchAction } from './severity'

/** RW: la nota arriva SOLO al risultato di SEARCH_TOOLS (testo identico altrimenti). */
export function appendSearchToolsNote(originalName: string, text: string): string {
  return originalName === COMPOSIO_SEARCH_TOOLS_TOOL ? `${text}\n${SEARCH_TOOLS_ACTIONS_NOTE}` : text
}

/**
 * RW: la chiave del grant «Per questo turno» di una LETTURA grezza del
 * PROXY (GET/HEAD): copre le altre letture grezze dello STESSO toolkit fino
 * a fine turno — mai un metodo di scrittura, mai un altro toolkit. Null per
 * tutto ciò che non è il PROXY in lettura.
 */
export function proxyReadTurnKey(toolName: string, args: Record<string, unknown>): string | null {
  if (!toolName.startsWith('mcp__')) return null
  if (toolName.split('__').slice(2).join('__') !== COMPOSIO_PROXY_EXECUTE_TOOL) return null
  if (!isProxyReadToolCall(toolName, args)) return null
  const toolkit = typeof args.toolkit_slug === 'string' ? args.toolkit_slug.trim().toLowerCase() : ''
  return toolkit ? `composio-proxy:${toolkit}:read` : null
}

/** RW: la chiamata è una lettura grezza del PROXY (GET/HEAD)? (per la meta della card) */
export function isProxyReadToolCall(toolName: string, args: Record<string, unknown>): boolean {
  if (!toolName.startsWith('mcp__')) return false
  if (toolName.split('__').slice(2).join('__') !== COMPOSIO_PROXY_EXECUTE_TOOL) return false
  const method = typeof args.method === 'string' ? args.method.toUpperCase() : 'GET'
  return method === 'GET' || method === 'HEAD'
}

/**
 * RW (fase revisore sulla richiesta, punto 3): una chiamata MCP è una
 * LETTURA quando cade la connessione e si può ripetere da soli una volta —
 * i meta-tool read della tabella C3, il PROXY in GET/HEAD e un blocco
 * MULTI_EXECUTE di SOLA letture. Tutto il resto (scritture, invii, gestioni
 * delle connessioni, tool di altri server) non si ripete mai.
 */
export function mcpCallIsRead(originalName: string, args: Record<string, unknown>): boolean {
  const policy = composioToolPolicy(originalName)
  if (policy?.gate === 'read') return true
  if (originalName === COMPOSIO_PROXY_EXECUTE_TOOL) {
    return isProxyReadToolCall(`mcp__x__${originalName}`, args)
  }
  if (originalName === COMPOSIO_MULTI_EXECUTE_TOOL) {
    const shape = toolBatchOf(originalName)
    if (!shape) return false
    const actions = batchActions(shape, args).actions
    return actions.length > 0 && actions.every((slug) => classifyBatchAction(slug) === 'read')
  }
  return false
}
