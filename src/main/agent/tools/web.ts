// Tool del daemon — la ricerca e la lettura sul web.
// tools.ts unisce le definizioni di tutte le famiglie e le chiama dallo switch di executeTool.

import type { ToolDef } from '../llm'
import type { ToolExecResult, ToolTurnContext } from './types'

export const webDefs: ToolDef[] = [
  {
    name: 'web_search',
    description: 'Searches the web: title, URL and excerpt per result (5 by default, max 10) with the source used. If disabled or unavailable, say so in one line.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'The search query' },
        max_results: { type: 'number', description: 'How many results (default 5, maximum 10)' }
      },
      required: ['query']
    }
  },
  {
    name: 'web_fetch',
    description: 'Downloads and READS a web page as text (no credentials in the URL): max 20,000 characters per call, then continue with offset. Challenge pages (403/429/503, captcha) are not bypassed.',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'http/https URL of the page' },
        offset: { type: 'number', description: 'Character offset to continue a long page (optional)' }
      },
      required: ['url']
    }
  },
]

export async function webSearchTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase 15 (S2/S6): la CATENA dei provider (chiave Ollama se c'è, poi i
  // keyless You.com → Exa → Tavily) con passaggio automatico al successivo;
  // senza chiave la ricerca FUNZIONA lo stesso. L'output resta DATO NON
  // FIDATO per il loop (blocco evidenza + contaminazione)
  const query = String(input.query ?? '').trim()
  if (!query) return { output: 'Missing query: write the search in the query field.', meta: {} }
  const { searchWeb, webSearchToolOutput, clampMaxResults, WEB_SEARCH_INACTIVE, WEB_SEARCH_UNAVAILABLE } = await import('../web-tools')
  const r = await searchWeb(query, clampMaxResults(input.max_results))
  if (!r.ok) {
    return {
      output: r.error === 'inactive' ? WEB_SEARCH_INACTIVE : WEB_SEARCH_UNAVAILABLE,
      // il motivo per provider (tipo e status) per la UI — MAI la query
      meta: r.error === 'all-failed' ? { searchFailed: r.failures } : {}
    }
  }
  return {
    output: webSearchToolOutput(r.results, r.provider.label),
    meta: { webContent: r.results.length > 0, results: r.results.length, provider: r.provider.name }
  }
}

export async function webFetchTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase 11 (punto 2): lettura LOCALE con difese SSRF, limiti e conversione;
  // cache per URL di 15 minuti; al modello al più 20k caratteri con offset
  const { getWebFetchFn, webFetchWindowOutput } = await import('../web-tools')
  // T2 (fase web-strategia): la CAUSA giusta in testa — host inesistente,
  // pagina inesistente, blocco anti-bot, manutenzione (mai «mi blocca»
  // davanti a un nome che non risolve)
  const { classifyWebFetchOutcome, WEB_ERROR_LINES } = await import('../web-errors')
  const rawUrl = String(input.url ?? '')
  const offset = input.offset !== undefined && input.offset !== null ? Number(input.offset) : undefined
  const outcome = await getWebFetchFn()(rawUrl)
  // Q7 (fase squadra): la prima riga del result è lo stato HTTP e la
  // durata — il bot può rispondere a «risponde in meno di 2 secondi?»
  const timingLine = (o: { status?: number; elapsedMs?: number }): string =>
    o.status !== undefined && o.elapsedMs !== undefined ? `HTTP ${o.status} · ${o.elapsedMs} ms\n` : ''
  const errorKind = classifyWebFetchOutcome(outcome)
  const errorLine = errorKind ? `${WEB_ERROR_LINES[errorKind]}\n\n` : ''
  if (!outcome.ok) {
    return {
      output: errorLine + timingLine(outcome) + outcome.reason,
      meta: { ...(outcome.blocked ? { blocked: true } : {}), ...(outcome.unsupported ? { unsupported: true } : {}), ...(errorKind ? { webError: errorKind } : {}) }
    }
  }
  // fase 11b (punto 2): pagina costruita in JavaScript e browser
  // disponibile → il result lo dice al modello (con un blocco o un captcha
  // non si arriva qui: nessun suggerimento da quelle pagine)
  let hint = ''
  if (outcome.jsBuilt) {
    try {
      const { browserAvailable, browserUnavailable } = await import('../browser')
      const { JS_PAGE_HINT, JS_PAGE_NO_BROWSER } = await import('../web-guard')
      hint = '\n\n' + (browserAvailable() ? JS_PAGE_HINT : `${JS_PAGE_NO_BROWSER} ${browserUnavailable()}`)
    } catch {
      // browser non interrogabile: nessun suggerimento
    }
  }
  return {
    output: errorLine + timingLine(outcome) + webFetchWindowOutput(outcome.text, offset) + hint,
    meta: { webContent: true, finalUrl: outcome.finalUrl, ...(outcome.jsBuilt ? { jsBuilt: true } : {}), ...(errorKind ? { webError: errorKind } : {}) }
  }
}
