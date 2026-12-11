// Le notifiche del daemon: un connettore o un server MCP collegato, lo stato
// dei server, le card di onboarding e la ripresa dopo una attivazione di plugin.
import * as store from '../../main/store/db'
import { db } from '../../main/store/db'
import { enqueueUserMessage } from '../enqueue'
import { recordNotifiedServerState, markMcpServerStateSeen, FAIL_STREAKS_SETTING } from '../mcp-state-sync'
import { PLUGIN_ENABLED_RESUME } from '../../main/agent/connectors-policy'
import type { JobWorker } from '../worker'
import type { SendMessagePayload } from '../../shared/types'
// fase 17c (C2/C3): testi del catalogo UI — errori RPC nella lingua
// dell'interfaccia, meta.ui sui messaggi [sistema] (il testo per il modello
// resta inglese) e sulle notice
import { ui, uiError } from '../../main/ui-language'
import { UI } from '../../shared/ui-messages'
// X2 (fase sicurezza-beta16): la categoria chiusa degli errori dei server MCP
import type { McpErrorCategory } from '../../main/mcp/error-category'
import type { Emitter } from './support'

/**
 * Fase 5: un connettore offerto dal bot è stato connesso dall'utente. Ogni
 * agente con un'offerta ancora pendente per quel connettore riceve un job
 * 'user-message' con meta.initiator 'CONNECTOR_CONNECTED' (specifica §3ter
 * T2-T3) così può proseguire ("Fatto, ora posso…"). Le offerte soddisfatte
 * vengono marcate meta.connected per non ri-notificare.
 * R1: il prefisso degli strumenti è quello VERO del server installato
 * (toolSlug), non l'id del connettore — un toolSlug rinumerato (-2) direbbe
 * il nome sbagliato altrimenti. Fase prefisso-offerta (P2): se il server non
 * si trova, il ripiego è `toolSlugOf({ name })` (lo slug del NOME come alla
 * registrazione) con un warn, mai l'id.
 */
/**
 * OA4 (fase onboarding-a): le card app dell'onboarding (quelle nate dalla
 * scelta del focus) passano a «Collegata» quando l'app si collega, su
 * QUALSIASI strada (diretta, chiave Composio, login Composio): si marca
 * meta.connected e l'entry torna alla UI, come le offerte del bot.
 */
export function markOnboardingAppCards(appIds: ReadonlySet<string>, emit: Emitter): void {
  for (const agent of store.listAgents()) {
    const cards = store.getEntries(agent.id).filter(
      (e) =>
        e.kind === 'send-message' &&
        (e.meta?.message as SendMessagePayload | undefined)?.type === 'connector' &&
        e.meta?.onboardingApp === true &&
        appIds.has(String((e.meta.message as { connectorId?: string }).connectorId ?? '')) &&
        !e.meta?.connected
    )
    for (const c of cards) {
      store.updateEntryMeta(c.id, { ...c.meta, connected: true })
      const updated = store.getEntries(agent.id).find((e) => e.id === c.id)
      if (updated) emit({ type: 'entries', agentId: agent.id, entries: [updated] })
    }
  }
}

export async function notifyConnectorConnected(
  connectorId: string,
  name: string,
  emit: Emitter,
  worker: JobWorker
): Promise<void> {
  // OA4: le card app dell'onboarding passano a «Collegata» (via diretta)
  markOnboardingAppCards(new Set([connectorId]), emit)
  const mcpMod = await import('../../main/mcp')
  const server = mcpMod.listServers().find((s) => s.catalogId === connectorId)
  // fase prefisso-offerta (P2): se il server non si trova (non dovrebbe
  // succedere: la notifica arriva DOPO l'installazione) il ripiego è lo slug
  // del NOME come farebbe la registrazione (toolSlugOf), non l'id — per
  // gcalendar il nome Google Calendar dà mcp__google-calendar__*, quello giusto
  if (!server) console.warn(`[connector] catalog server not found for "${connectorId}"`)
  const prefix = mcpMod.serverToolsPrefix(server ?? { name })
  for (const agent of store.listAgents()) {
    const offers = store.getEntries(agent.id).filter(
      (e) =>
        e.kind === 'send-message' &&
        (e.meta?.message as SendMessagePayload | undefined)?.type === 'connector' &&
        ((e.meta?.message as { connectorId?: string }).connectorId === connectorId) &&
        !e.meta?.connected
    )
    if (!offers.length) continue
    for (const e of offers) store.updateEntryMeta(e.id, { ...e.meta, connected: true })
    enqueueUserMessage(
      db(),
      agent.id,
      `[sistema] The user connected ${name}: its ${prefix}__* tools are now available (find the exact names with your tools or by asking the user).`,
      undefined,
      emit,
      undefined,
      'CONNECTOR_CONNECTED',
      // fase 17c (C2, MU): la UI mostra la lingua dell'interfaccia
      { ui: ui(UI.sistemaConnectorConnected, { name, connectorId: prefix.slice('mcp__'.length) }) }
    )
    worker.poke()
  }
}

/**
 * SC1 (fase sveglie-connettori): lo stato dell'infrastruttura (sync periodico,
 * mcp:save, mcp:replace-secret) NON accoda più turni né sveglia i bot.
 * Aggiorna lo stato del server per la UI (`connectors.state`), ricorda
 * l'ultimo stato notificato (`mcp.serverNotifiedState`) e notifica la pagina
 * Plugin (`{ type: 'connectors' }`). Ogni bot abilitato riceverà UNA riga di
 * contesto al suo prossimo turno (senza bolla in chat) da `mcp.serverSeenByAgent`.
 */
export async function notifyMcpServerState(
  cfg: { id?: string; catalogId?: string; name: string; toolSlug?: string; enabledFor?: string[] },
  test: { ok: boolean; tools?: string[]; error?: string; category?: McpErrorCategory },
  emit: Emitter,
  _worker: JobWorker
): Promise<void> {
  const stateKey = cfg.catalogId ?? cfg.id
  if (stateKey !== undefined) {
    const all = store.getSetting<Record<string, Record<string, unknown>>>('connectors.state', {})
    const cur = (all[stateKey] ?? {}) as Record<string, unknown>
    const next = test.ok
      ? { ...cur, status: 'connected', toolsCount: test.tools?.length ?? 0, error: undefined, category: undefined }
      : { ...cur, status: 'error', error: test.error ?? cur.error, category: test.category ?? 'unknown-error', toolsCount: undefined }
    store.setSetting('connectors.state', { ...all, [stateKey]: next })
  }
  if (cfg.id !== undefined) recordNotifiedServerState(cfg.id, test.ok ? 'ok' : 'fail')
  emit({ type: 'connectors' })
}

/**
 * V6 (fase stato-vivo): il click su Attiva / Non ora della scheda
 * offer_enable_plugin. «Attiva» fa esattamente quello che fa l'interruttore
 * V5 (accende, toglie disabledReason, lancia il test U5) e — SOLO se il test
 * riesce — accoda un TURNO NUOVO dello stesso bot (initiator
 * PLUGIN_ENABLED_RESUME) con la nota fissa inglese (nome ripulito, nessun
 * testo del server): gli strumenti si caricano all'inizio del turno
 * (activeTools), cambiarli a metà romperebbe la cache del prompt e il
 * catalogo di find_tools. Se il test fallisce: nessuna ripresa, la scheda
 * mostra la categoria X2 (e il server resta ACCESO con «non parte · Vedi
 * perché», non si rispegne da solo). «Non ora» chiude la scheda senza
 * accendere niente. Un secondo click mentre sta attivando non accoda due
 * job (lo stato 'activating' blocca).
 */
export async function resolveEnablePluginCard(
  agentId: string,
  entryId: number,
  decision: 'enable' | 'not-now',
  emit: Emitter,
  worker: JobWorker
): Promise<{ ok: true; status: 'activated' | 'failed' | 'declined'; toolsCount?: number }> {
  const entry = store.getEntries(agentId).find((e) => e.id === entryId)
  const message = entry?.meta?.message as SendMessagePayload | undefined
  if (!entry || entry.kind !== 'send-message' || message?.type !== 'enable-plugin') throw uiError(UI.rpcMcpProposalNotFound)
  const status = entry.meta?.status as string | undefined
  if (status === 'activated' || status === 'declined' || status === 'failed') throw uiError(UI.rpcProposalHandled)
  if (status === 'activating') throw uiError(UI.rpcInstalling)
  const closeCard = (patch: Record<string, unknown>): void => {
    store.updateEntryMeta(entryId, { ...entry.meta, ...patch })
    const updated = store.getEntries(agentId).find((e) => e.id === entryId)
    if (updated) emit({ type: 'entries', agentId, entries: [updated] })
  }
  if (decision === 'not-now') {
    closeCard({ status: 'declined' })
    return { ok: true, status: 'declined' }
  }
  closeCard({ status: 'activating' })
  const mcpMod = await import('../../main/mcp')
  const cfg = mcpMod.listServers().find((x) => x.id === message.pluginId)
  if (!cfg) {
    closeCard({ status: 'failed', error: 'server not found' })
    return { ok: true, status: 'failed' }
  }
  // come l'interruttore V5: accende, TOGLIE IL MOTIVO, lancia il test
  const { disabledReason: _r, ...rest } = cfg
  mcpMod.saveServers(mcpMod.listServers().map((x) => (x.id === cfg.id ? { ...rest, enabled: true } : x)))
  let test: { ok: boolean; tools?: string[]; error?: string; category?: McpErrorCategory }
  try {
    test = await mcpMod.testServer(cfg.id)
  } catch (e) {
    test = { ok: false, error: e instanceof Error ? e.message : String(e), category: 'unknown-error' }
  }
  // V3 / SC1: ricorda lo stato (e toolsCount per gli altri bot abilitati) e
  // segna visto per il bot della card (riceve già la ripresa PLUGIN_ENABLED_RESUME)
  const stateKey = cfg.catalogId ?? cfg.id
  const connStates = store.getSetting<Record<string, Record<string, unknown>>>('connectors.state', {})
  const curConn = (connStates[stateKey] ?? {}) as Record<string, unknown>
  if (test.ok) {
    store.setSetting('connectors.state', {
      ...connStates,
      [stateKey]: { ...curConn, status: 'connected', toolsCount: test.tools?.length ?? 0, error: undefined, category: undefined }
    })
  }
  recordNotifiedServerState(cfg.id, test.ok ? 'ok' : 'fail')
  markMcpServerStateSeen(agentId, cfg.id, test.ok ? 'ok' : 'fail')
  emit({ type: 'connectors' })
  if (!test.ok) {
    closeCard({ status: 'failed', category: test.category ?? 'unknown-error' })
    return { ok: true, status: 'failed' }
  }
  const n = test.tools?.length ?? 0
  closeCard({ status: 'activated', toolsCount: n })

  // la ripresa automatica, SOLO se il test riesce: un TURNO NUOVO con la nota
  // fissa (inglese, nome ripulito come X2: niente a capo né < >, nessun testo
  // del server) — il bot ripete l'operazione chiesta senza che glielo si chieda
  const { sanitizeServerNoteName } = await import('../../main/mcp/error-category')
  const name = sanitizeServerNoteName(mcpMod.listServers().find((x) => x.id === cfg.id)?.name ?? cfg.name)
  enqueueUserMessage(
    db(), agentId,
    `The user turned on ${name} (${n} tools). Resume the user's last request.`,
    undefined, emit, undefined, PLUGIN_ENABLED_RESUME
  )
  worker.poke()
  return { ok: true, status: 'activated', toolsCount: n }
}

/**
 * V3 (fase stato-vivo): il sync dello stato dei server per il daemon VERO —
 * all'avvio (runtime.ts, dopo il worker) e a ogni test periodico dal tick
 * dello scheduler. Delega a syncMcpServerStates (mcp-state-sync.ts) con le
 * funzioni vere del modulo mcp e notifyMcpServerState come nota.
 */
export async function syncDaemonMcpServerStates(emit: Emitter, worker: JobWorker): Promise<{ checked: number; notes: number }> {
  const mcpMod = await import('../../main/mcp')
  const { syncMcpServerStates, NOTIFIED_STATE_SETTING } = await import('../mcp-state-sync')
  return syncMcpServerStates(
    {
      listServers: () => mcpMod.listServers(),
      testServer: async (id) => {
        // SC2 / SC4: durante la prova del giro periodico ripristina
        // connectors.state SOLO se la prova fallisce (il 1° fail non deve
        // vedersi finché la seconda prova non lo conferma; la rete giù non
        // deve sporcare nulla). Con prova `ok` si tiene lo stato fresco
        // scritto da testServer e si aggiorna `toolsCount` (pulendo eventuali
        // `error`/`category` vecchi) anche su `ok → ok`.
        const cfg = mcpMod.listServers().find((s) => s.id === id)
        const stateKey = cfg ? (cfg.catalogId ?? cfg.id) : id
        const beforeAll = store.getSetting<Record<string, Record<string, unknown>>>('connectors.state', {})
        const hadBefore = Object.prototype.hasOwnProperty.call(beforeAll, stateKey)
        const prevEntry = hadBefore ? beforeAll[stateKey] : undefined
        const restore = (): void => {
          const afterAll = store.getSetting<Record<string, Record<string, unknown>>>('connectors.state', {})
          if (hadBefore) {
            store.setSetting('connectors.state', { ...afterAll, [stateKey]: prevEntry })
          } else if (Object.prototype.hasOwnProperty.call(afterAll, stateKey)) {
            const rest = { ...afterAll }
            delete rest[stateKey]
            store.setSetting('connectors.state', rest)
          }
        }
        let result: Awaited<ReturnType<typeof mcpMod.testServer>>
        try {
          result = await mcpMod.testServer(id)
        } catch (err) {
          restore()
          throw err
        }
        if (!result.ok) {
          restore()
          return result
        }
        const afterAll = store.getSetting<Record<string, Record<string, unknown>>>('connectors.state', {})
        const cur = (afterAll[stateKey] ?? {}) as Record<string, unknown>
        const toolsCount = result.tools?.length ?? 0
        if (cur.status !== 'connected' || cur.toolsCount !== toolsCount || cur.error !== undefined || cur.category !== undefined) {
          store.setSetting('connectors.state', {
            ...afterAll,
            [stateKey]: { ...cur, status: 'connected', toolsCount, error: undefined, category: undefined }
          })
        }
        const stateChanged =
          !hadBefore ||
          prevEntry?.status !== 'connected' ||
          prevEntry?.toolsCount !== toolsCount ||
          prevEntry?.error !== undefined ||
          prevEntry?.category !== undefined
        if (stateChanged && store.getSetting<Record<string, 'ok' | 'fail'>>(NOTIFIED_STATE_SETTING, {})[id] === 'ok') {
          emit({ type: 'connectors' })
        }
        return result
      },
      notify: (cfg, test, e, w) => notifyMcpServerState(cfg, test, e as Emitter, w as JobWorker),
      getNotified: () => store.getSetting<Record<string, 'ok' | 'fail'>>(NOTIFIED_STATE_SETTING, {}),
      setNotified: (states) => store.setSetting(NOTIFIED_STATE_SETTING, states),
      getFailStreaks: () => store.getSetting<Record<string, number>>(FAIL_STREAKS_SETTING, {}),
      setFailStreaks: (streaks) => store.setSetting(FAIL_STREAKS_SETTING, streaks)
    },
    emit,
    worker
  )
}

/**
 * Fase mcp-setup (M5.2): l'utente ha completato il collegamento di un server
 * MCP proposto dal bot (add_mcp_server). Ogni agente con la card ancora
 * aperta riceve il messaggio initiator CONNECTOR_CONNECTED col prefisso dei
 * suoi strumenti (mcp__<toolSlug>__*, R1) e le card si marcano meta.connected
 * (una sola notifica per offerta). `cardIds` sono gli id delle card
 * («registry:<nome>» / «url:<url>»).
 */
export async function notifyMcpServerConnected(
  cardIds: string[],
  cfg: { name: string; toolSlug?: string },
  emit: Emitter,
  worker: JobWorker
): Promise<void> {
  const { serverToolsPrefix } = await import('../../main/mcp')
  const name = cfg.name
  const prefix = serverToolsPrefix(cfg)
  for (const agent of store.listAgents()) {
    const offers = store.getEntries(agent.id).filter(
      (e) =>
        e.kind === 'send-message' &&
        (e.meta?.message as SendMessagePayload | undefined)?.type === 'mcp-server' &&
        cardIds.includes(String((e.meta?.message as { id?: string }).id ?? '')) &&
        !e.meta?.connected
    )
    if (!offers.length) continue
    for (const e of offers) store.updateEntryMeta(e.id, { ...e.meta, connected: true })
    enqueueUserMessage(
      db(),
      agent.id,
      `[sistema] The user connected ${name}: its ${prefix}__* tools are now available.`,
      undefined,
      emit,
      undefined,
      'CONNECTOR_CONNECTED',
      // fase 17c (C2, MU): la UI mostra la lingua dell'interfaccia
      { ui: ui(UI.sistemaServerConnected, { name, prefix }) }
    )
    worker.poke()
  }
}

/**
 * Fase mcp-setup (M5.3): un'app collegata VIA COMPOSIO dalla card di un
 * connettore DIRETTO dello stesso marchio (composioRouteFor, e926502c). Quando
 * il gateway la vede ACTIVE e c'è un'offerta pendente per la curata diretta,
 * il bot lo sa — con i nomi degli strumenti di Composio (composio__&lt;slug&gt;__*),
 * non mcp__&lt;id&gt;__*. Una volta sola per offerta (meta.connected).
 */
export async function notifyComposioAppConnected(
  slug: string,
  name: string,
  emit: Emitter,
  worker: JobWorker
): Promise<void> {
  const { loadAppCatalog } = await import('../../shared/app-catalog')
  // OA4: le card app dell'onboarding passano a «Collegata» (via Composio):
  // l'id della RIGA, o lo slug quando l'app è solo di Composio
  const anyRow = loadAppCatalog({ staticClientsReady: [] }).find((r) => r.composioSlug === slug)
  markOnboardingAppCards(new Set([anyRow?.id ?? slug]), emit)
  // la curata DIRETTA dello stesso marchio (la riga a doppia strada)
  const row = loadAppCatalog({ staticClientsReady: [] }).find((r) => r.composioSlug === slug && r.directId)
  if (!row?.directId) return
  for (const agent of store.listAgents()) {
    const offers = store.getEntries(agent.id).filter(
      (e) =>
        e.kind === 'send-message' &&
        (e.meta?.message as SendMessagePayload | undefined)?.type === 'connector' &&
        ((e.meta?.message as { connectorId?: string }).connectorId === row.directId) &&
        !e.meta?.connected
    )
    if (!offers.length) continue
    for (const e of offers) store.updateEntryMeta(e.id, { ...e.meta, connected: true })
    enqueueUserMessage(
      db(),
      agent.id,
      // fase chat-limiti (CL6): la strada indicata FUNZIONA davvero —
      // find_tools col nome o slug dell'app trova i suoi strumenti (le app
      // collegate entrano nel testo cercabile del gruppo del connettore)
      `[sistema] The user connected ${name} (via Composio): its ${slug} tools are now available (find them with find_tools({query: "${slug}"})).`,
      undefined,
      emit,
      undefined,
      'CONNECTOR_CONNECTED',
      { ui: ui(UI.sistemaComposioAppConnected, { name, slug }) }
    )
    worker.poke()
  }
}
