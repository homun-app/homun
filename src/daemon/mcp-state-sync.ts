// V3 (fase stato-vivo): la nota U5 arriva anche quando un server ESISTENTE
// cambia stato. Il daemon ricorda in settings (niente tabelle nuove) l'ULTIMO
// STATO NOTIFICATO di ogni server ai bot abilitati: all'avvio e a ogni test
// periodico, se cambia — mai notificato, si ripara, si rompe — parte la nota,
// UNA volta sola per cambio. È il caso dell'aggiornamento che ripara un
// server (i server importati con la beta.15, prima di U5, funzionavano ma la
// nota non è mai arrivata: partiva solo su import/aggiunta/modifica).
import type { McpServerConfig } from '../main/mcp'
import { mcpErrorCategoryText, sanitizeServerNoteName, type McpErrorCategory } from '../main/mcp/error-category'
import { getSetting, setSetting } from '../main/store/db'

/** Il setting che ricorda l'ultimo stato notificato di ogni server (id → 'ok' | 'fail'). */
export const NOTIFIED_STATE_SETTING = 'mcp.serverNotifiedState'

/** SC2 (fase sveglie-connettori): quanti fail consecutivi ha fatto un server nei giri periodici. */
export const FAIL_STREAKS_SETTING = 'mcp.serverFailStreaks'

/** SC1 (fase sveglie-connettori): l'ultimo stato di ogni server già visto da ciascun bot (agentId → serverId → 'ok' | 'fail'). */
export const SERVER_SEEN_BY_AGENT_SETTING = 'mcp.serverSeenByAgent'

/** Lo stato notificato di un server: funziona ('ok') o non parte ('fail'). */
export type NotifiedServerState = 'ok' | 'fail'

/**
 * V3: ricorda l'ultimo stato NOTIFICATO di un server — la scrive
 * notifyMcpServerState dopo ogni aggiornamento (mcp:save, card, sync), così
 * l'avvio e il test periodico non ri-notificano quello che è già noto.
 * SC2: azzera l'eventuale contatore di fail consecutivi di quel server.
 */
export function recordNotifiedServerState(id: string, state: NotifiedServerState): void {
  setSetting(NOTIFIED_STATE_SETTING, { ...getSetting<Record<string, NotifiedServerState>>(NOTIFIED_STATE_SETTING, {}), [id]: state })
  const streaks = getSetting<Record<string, number>>(FAIL_STREAKS_SETTING, {})
  if (id in streaks) {
    const rest = { ...streaks }
    delete rest[id]
    setSetting(FAIL_STREAKS_SETTING, rest)
  }
}

/** L'esito di un test di connessione, come lo produce testServer. */
export interface McpStateTestResult {
  ok: boolean
  tools?: string[]
  error?: string
  category?: McpErrorCategory
}

/** SC2: un server MCP remoto (http/sse/streamable — tutto ciò che non è stdio locale). */
export function isRemoteMcpServer(cfg: Pick<McpServerConfig, 'transport'>): boolean {
  return cfg.transport !== 'stdio'
}

/** SC2: categoria di errore di rete (dal set chiuso X2 di error-category.ts). */
export function isNetworkErrorCategory(category?: McpErrorCategory): boolean {
  return category === 'unreachable'
}

/**
 * SC2 (rete giù): se nello stesso giro TUTTI i server remoti (>= 2) falliscono
 * con una categoria di rete (`unreachable`: fetch failed, timeout, DNS), è la
 * rete caduta — il giro non cambia nessuno stato. Con un solo server remoto
 * vale la regola dei due giri consecutivi.
 */
export function isNetworkOutageRound(
  results: ReadonlyArray<{ cfg: Pick<McpServerConfig, 'transport'>; test: McpStateTestResult }>
): boolean {
  const remote = results.filter((r) => isRemoteMcpServer(r.cfg))
  return remote.length >= 2 && remote.every((r) => !r.test.ok && isNetworkErrorCategory(r.test.category))
}

/**
 * SC2 (niente altalena): il nuovo stato di un server dopo un esito periodico.
 * - `ok` vale subito e azzera la sequenza di fail.
 * - `fail` cambia stato solo dopo DUE esiti `fail` consecutivi (se era già
 *   `fail`, nessuna nuova transizione).
 */
export function nextMcpServerState(
  prevState: NotifiedServerState | undefined,
  prevFailStreak: number,
  testOk: boolean
): { nextState: NotifiedServerState | undefined; nextFailStreak: number; changed: boolean } {
  if (testOk) {
    return { nextState: 'ok', nextFailStreak: 0, changed: prevState !== 'ok' }
  }
  const nextFailStreak = prevFailStreak + 1
  if (prevState === 'fail') {
    return { nextState: 'fail', nextFailStreak, changed: false }
  }
  if (nextFailStreak >= 2) {
    return { nextState: 'fail', nextFailStreak, changed: true }
  }
  return { nextState: prevState, nextFailStreak, changed: false }
}

/** Le dipendenze del sync, iniettabili per i test (il default parla col modulo mcp vero). */
export interface McpStateSyncDeps {
  listServers: () => McpServerConfig[]
  testServer: (id: string) => Promise<McpStateTestResult>
  notify: (cfg: McpServerConfig, test: McpStateTestResult, emit: unknown, worker: unknown) => Promise<void>
  getNotified: () => Record<string, NotifiedServerState>
  setNotified: (states: Record<string, NotifiedServerState>) => void
  getFailStreaks?: () => Record<string, number>
  setFailStreaks?: (streaks: Record<string, number>) => void
}

const fallbackStreaks = new WeakMap<object, Record<string, number>>()

/**
 * V3 / SC2: controlla i server ACCESI (i needsAuth aspettano i valori
 * dell'utente, U7), rileva una caduta di rete su tutti i remoti (>= 2), e
 * applica l'isteresi (2 `fail` consecutivi per passare a `fail`, ritorno a
 * `ok` immediato). Nessuna raffica: uno stato uguale non cambia; una chiamata
 * `notify` fallita non si segna (il prossimo giro riprova).
 */
export async function syncMcpServerStates(deps: McpStateSyncDeps, emit: unknown, worker: unknown): Promise<{ checked: number; notes: number }> {
  const results: Array<{ cfg: McpServerConfig; test: McpStateTestResult }> = []
  for (const cfg of deps.listServers()) {
    if (!cfg.enabled || cfg.needsAuth) continue
    let test: McpStateTestResult
    try {
      test = await deps.testServer(cfg.id)
    } catch (e) {
      test = { ok: false, error: e instanceof Error ? e.message : String(e), category: 'unknown-error' }
    }
    results.push({ cfg, test })
  }
  if (isNetworkOutageRound(results)) {
    return { checked: results.length, notes: 0 }
  }
  const notified = { ...deps.getNotified() }
  const streaks = { ...(deps.getFailStreaks ? deps.getFailStreaks() : (fallbackStreaks.get(deps) ?? {})) }
  let notes = 0
  for (const { cfg, test } of results) {
    const { nextState, nextFailStreak, changed } = nextMcpServerState(notified[cfg.id], streaks[cfg.id] ?? 0, test.ok)
    if (changed && nextState !== undefined) {
      try {
        await deps.notify(cfg, test, emit, worker)
      } catch {
        // l'aggiornamento non è riuscito: lo stato NON si segna, il prossimo giro riprova
        continue
      }
      notified[cfg.id] = nextState
      notes++
    }
    if (nextFailStreak > 0) streaks[cfg.id] = nextFailStreak
    else delete streaks[cfg.id]
  }
  deps.setNotified(notified)
  if (deps.setFailStreaks) deps.setFailStreaks(streaks)
  else fallbackStreaks.set(deps, streaks)
  return { checked: results.length, notes }
}

/**
 * SC1 (fase sveglie-connettori): la riga di contesto per il modello sul cambio
 * di stato di un server MCP — stesso testo inglese di oggi, nome ripulito e
 * categoria fissa X2 (mai testo libero dell'errore).
 */
export function formatMcpServerStateLine(
  cfg: Pick<McpServerConfig, 'name' | 'toolSlug'>,
  state: NotifiedServerState,
  details: { toolsCount?: number; category?: McpErrorCategory; prefix: string }
): string {
  const name = sanitizeServerNoteName(cfg.name)
  if (state === 'ok') {
    const n = details.toolsCount ?? 0
    return `Server MCP "${name}" connected: ${n} tools available (${details.prefix}__* — find them with find_tools({query: "${name}"})).`
  }
  const category = details.category ?? 'unknown-error'
  return `Server MCP "${name}" does not start: ${mcpErrorCategoryText(category)}.`
}

/**
 * SC1 (pura): calcola le righe di cambio stato MCP che `agentId` non ha ancora
 * visto (solo server accesi, non needsAuth e abilitati per quel bot), e il
 * nuovo dizionario `seenByAgent`. Se un server è andato giù e poi su prima del
 * turno, il bot riceve SOLO lo stato più recente, una volta.
 */
export function pendingMcpServerStateNotes(input: {
  agentId: string
  servers: McpServerConfig[]
  notified: Record<string, NotifiedServerState>
  seenByAgent: Record<string, Record<string, NotifiedServerState>>
  connectorStates: Record<string, { status?: string; toolsCount?: number; category?: McpErrorCategory }>
  prefixOf: (cfg: Pick<McpServerConfig, 'toolSlug' | 'name'>) => string
}): { lines: string[]; nextSeenByAgent: Record<string, Record<string, NotifiedServerState>>; changed: boolean } {
  const lines: string[] = []
  const agentSeen: Record<string, NotifiedServerState> = { ...(input.seenByAgent[input.agentId] ?? {}) }
  let changed = false
  for (const cfg of input.servers) {
    if (!cfg.enabled || cfg.needsAuth) continue
    const ids = cfg.enabledFor ?? ['*']
    if (!ids.includes('*') && !ids.includes(input.agentId)) continue
    const cur = input.notified[cfg.id]
    if (!cur) continue
    if (agentSeen[cfg.id] === cur) continue
    const connKey = cfg.catalogId ?? cfg.id
    const connState = input.connectorStates[connKey] ?? {}
    lines.push(
      formatMcpServerStateLine(cfg, cur, {
        toolsCount: connState.toolsCount,
        category: connState.category,
        prefix: input.prefixOf(cfg)
      })
    )
    agentSeen[cfg.id] = cur
    changed = true
  }
  return {
    lines,
    nextSeenByAgent: changed ? { ...input.seenByAgent, [input.agentId]: agentSeen } : input.seenByAgent,
    changed
  }
}

/**
 * SC1: consuma (e ricorda come visti in `mcp.serverSeenByAgent`) gli eventuali
 * cambi di stato dei server MCP abilitati per `agentId` all'inizio del suo
 * prossimo turno.
 */
export function consumeMcpServerStateNotes(
  agentId: string,
  servers: McpServerConfig[],
  prefixOf: (cfg: Pick<McpServerConfig, 'toolSlug' | 'name'>) => string
): string[] {
  const notified = getSetting<Record<string, NotifiedServerState>>(NOTIFIED_STATE_SETTING, {})
  if (Object.keys(notified).length === 0) return []
  const seenByAgent = getSetting<Record<string, Record<string, NotifiedServerState>>>(SERVER_SEEN_BY_AGENT_SETTING, {})
  const connectorStates = getSetting<Record<string, { status?: string; toolsCount?: number; category?: McpErrorCategory }>>('connectors.state', {})
  const { lines, nextSeenByAgent, changed } = pendingMcpServerStateNotes({
    agentId,
    servers,
    notified,
    seenByAgent,
    connectorStates,
    prefixOf
  })
  if (changed) setSetting(SERVER_SEEN_BY_AGENT_SETTING, nextSeenByAgent)
  return lines
}

/** SC1: segna uno stato server come già visto da un bot (es. dopo la ripresa da card). */
export function markMcpServerStateSeen(agentId: string, serverId: string, state: NotifiedServerState): void {
  const seenByAgent = getSetting<Record<string, Record<string, NotifiedServerState>>>(SERVER_SEEN_BY_AGENT_SETTING, {})
  const cur = seenByAgent[agentId] ?? {}
  if (cur[serverId] === state) return
  setSetting(SERVER_SEEN_BY_AGENT_SETTING, { ...seenByAgent, [agentId]: { ...cur, [serverId]: state } })
}
