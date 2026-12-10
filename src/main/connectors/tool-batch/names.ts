// Connectors — i nomi degli strumenti Composio e la nota fissa di SEARCH_TOOLS.
// tool-batch.ts riesporta i nomi pubblici di tutti i moduli.

/** Lo strumento del blocco di Composio (nome originale, su qualunque server MCP). */
export const COMPOSIO_MULTI_EXECUTE_TOOL = 'COMPOSIO_MULTI_EXECUTE_TOOL'

/** Lo strumento di ricerca del server «For You» (nome originale). */
export const COMPOSIO_SEARCH_TOOLS_TOOL = 'COMPOSIO_SEARCH_TOOLS'

/** Lo strumento delle richieste HTTP grezze (nome originale). */
export const COMPOSIO_PROXY_EXECUTE_TOOL = 'COMPOSIO_PROXY_EXECUTE'

/**
 * RW (fase revisore sulla richiesta, punto 2): la nota fissa in coda al
 * risultato di SEARCH_TOOLS — le azioni CON NOME passano da
 * MULTI_EXECUTE (e per le letture non chiedono), il PROXY grezzo è l'ultima
 * spiaggia. Va DOPO i dati, FUORI dal blocco <dato_esterno>.
 */
export const SEARCH_TOOLS_ACTIONS_NOTE =
  'Run the recommended actions with COMPOSIO_MULTI_EXECUTE_TOOL. Use COMPOSIO_PROXY_EXECUTE only when no listed action covers what you need.'
