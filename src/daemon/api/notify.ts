// Le notifiche del daemon: un connettore o un server MCP collegato, lo stato
// dei server, le card di onboarding e la ripresa dopo una attivazione di plugin.
import * as store from '../../main/store/db'
import { db } from '../../main/store/db'
import { enqueueUserMessage } from '../enqueue'
import { recordNotifiedServerState } from '../mcp-state-sync'
import { PLUGIN_ENABLED_RESUME } from '../../main/agent/connectors-policy'
import type { JobWorker } from '../worker'
import type { SendMessagePayload } from '../../shared/types'
// fase 17c (C2/C3): testi del catalogo UI — errori RPC nella lingua
// dell'interfaccia, meta.ui sui messaggi [sistema] (il testo per il modello
// resta inglese) e sulle notice
import { ui, uiError } from '../../main/ui-language'
import { UI } from '../../shared/ui-messages'
// X2 (fase sicurezza-beta16): la categoria chiusa degli errori dei server MCP
import {
  mcpErrorCategoryText, sanitizeServerNoteName, clipErrorText, type McpErrorCategory
} from '../../main/mcp/error-category'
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
 * U5 (fase mcp-ui): l'esito del test di connessione automatico che segue ogni
 * import/aggiunta/modifica/riaccensione di un server (mcp:save). Ogni bot per
 * cui il server è abilitato (enabledFor, ['*'] = tutti) riceve la nota di
 * sistema delle card dei connettori (initiator CONNECTOR_INSTALLED): «Server
 * MCP collegato: <nome> (N strumenti)» con la strada di find_tools, oppure
 * «<nome> non parte: <errore>». Il testo per il modello resta inglese; meta.ui
 * porta la lingua dell'interfaccia. PURA rispetto ai suoi input.
 * V3 (fase stato-vivo): con l'id, la nota si RICORDA in
 * mcp.serverNotifiedState — così il sync dell'avvio non ri-notifica quello
 * che la nota di oggi ha già detto.
 */
export async function notifyMcpServerState(
  cfg: { id?: string; name: string; toolSlug?: string; enabledFor?: string[] },
  test: { ok: boolean; tools?: string[]; error?: string; category?: McpErrorCategory },
  emit: Emitter,
  worker: JobWorker
): Promise<void> {
  const { serverToolsPrefix } = await import('../../main/mcp')
  const ids = cfg.enabledFor ?? ['*']
  const prefix = serverToolsPrefix(cfg)
  const n = test.tools?.length ?? 0
  // X2 (fase sicurezza-beta16): al bot va SOLO una categoria fissa
  // dell'elenco chiuso — il testo completo dell'errore (che può aver scelto
  // il server) resta alla UI, tagliato a 300. Il nome nella nota è ripulito:
  // niente a capo, niente < >, ≤ 60 caratteri (entra anche nella query di
  // find_tools).
  const name = sanitizeServerNoteName(cfg.name)
  const category = test.ok ? null : (test.category ?? 'unknown-error')
  for (const agent of store.listAgents()) {
    if (!ids.includes('*') && !ids.includes(agent.id)) continue
    const text = test.ok
      ? `[sistema] Server MCP "${name}" connected: ${n} tools available (${prefix}__* — find them with find_tools({query: "${name}"})).`
      : `[sistema] Server MCP "${name}" does not start: ${mcpErrorCategoryText(category!)}.`
    enqueueUserMessage(db(), agent.id, text, undefined, emit, undefined, 'CONNECTOR_INSTALLED', {
      ui: test.ok
        ? ui(UI.sistemaMcpServerOk, { name: cfg.name, count: n })
        : ui(UI.sistemaMcpServerFail, { name: cfg.name, error: clipErrorText(test.error ?? '') })
    })
    worker.poke()
  }
  // V3 (fase stato-vivo): l'ultimo stato notificato si ricorda (senza id non
  // c'è niente da ricordare: le chiamate storiche passano solo il nome)
  if (cfg.id !== undefined) recordNotifiedServerState(cfg.id, test.ok ? 'ok' : 'fail')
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
  // V3: anche questa è una notifica — lo stato si ricorda, il sync non ri-notifica
  recordNotifiedServerState(cfg.id, test.ok ? 'ok' : 'fail')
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
      testServer: (id) => mcpMod.testServer(id),
      notify: (cfg, test, e, w) => notifyMcpServerState(cfg, test, e as Emitter, w as JobWorker),
      getNotified: () => store.getSetting<Record<string, 'ok' | 'fail'>>(NOTIFIED_STATE_SETTING, {}),
      setNotified: (states) => store.setSetting(NOTIFIED_STATE_SETTING, states)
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
