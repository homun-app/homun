import { stageManual } from '../server-secret'
// Le RPC dei connettori: catalogo, collegamento, server MCP risolti, gateway.
import * as store from '../../main/store/db'
import { db } from '../../main/store/db'
import { enqueueUserMessage } from '../enqueue'
import type { SendMessagePayload } from '../../shared/types'
// fase 17c (C2/C3): testi del catalogo UI — errori RPC nella lingua
// dell'interfaccia, meta.ui sui messaggi [sistema] (il testo per il modello
// resta inglese) e sulle notice
import { uiText, ui, uiError } from '../../main/ui-language'
import { UI } from '../../shared/ui-messages'
// X2 (fase sicurezza-beta16): la categoria chiusa degli errori dei server MCP
import {
  mcpErrorCategoryText, sanitizeServerNoteName, clipErrorText, classifyMcpError, type McpErrorCategory
} from '../../main/mcp/error-category'
import { notifyConnectorConnected, notifyMcpServerConnected } from './notify'
import type { ApiContext } from './context'

export function connectorsMethods(ctx: ApiContext): Record<string, (params: unknown[]) => unknown> {
  const { emit, worker, connectors, opts, mcp, installBridge, emitUpdatedEntry } = ctx
  return {
    // ---- fase 16c (C4): la ricerca del registro per la finestra Collega app ----
    'connectors:search-registry': async ([query]) => {
      const q = String(query ?? '').trim()
      if (q.length < 2) return []
      const { registrySearchRows } = await import('../../main/connectors/apps-search')
      return registrySearchRows(q)
    },

    // ---- fase 5: connettori del catalogo ("Connetti app") ----
    'connectors:list': () => {
      if (!connectors) throw uiError(UI.rpcConnectorsUnavailable)
      return connectors.list()
    },
    'connectors:connect': async ([id]) => {
      if (!connectors) throw uiError(UI.rpcConnectorsUnavailable)
      const entry = connectors.catalog.find((e) => e.id === id)
      if (!entry) throw uiError(UI.rpcConnectorUnknown, { id: String(id) })
      // fase Composio OAuth (C6): le due strade di Composio non possono essere
      // attive insieme (gli strumenti si doppiano) — attivare il login chiede
      // prima di disattivare la chiave di progetto
      if (entry.id === 'composio' && opts.composio && (await opts.composio.status()).active) {
        return { started: false, conflict: 'composio-key' as const }
      }
      // il flusso OAuth dura fino a 10 minuti (browser): parte in parallelo e
      // la UI segue gli eventi {type:'connectors'}
      void connectors.runConnect(entry).then(async (r) => {
        // il connettore è attivo: gli agenti con offerte pendenti ricevono un
        // messaggio di sistema (meta.initiator CONNECTOR_CONNECTED)
        if (r.status === 'connected') await notifyConnectorConnected(entry.id, entry.name, emit, worker)
      })
      return { started: true }
    },
    'connectors:disconnect': ([id]) => {
      if (!connectors) throw uiError(UI.rpcConnectorsUnavailable)
      return connectors.disconnect(String(id))
    },
    'connectors:set-tools': ([id, disabledTools]) => {
      if (!connectors) throw uiError(UI.rpcConnectorsUnavailable)
      connectors.setDisabledTools(String(id), (disabledTools as string[]) ?? [])
    },
    'connectors:set-instructions': ([id, instructions]) => {
      if (!connectors) throw uiError(UI.rpcConnectorsUnavailable)
      connectors.setInstructions(String(id), String(instructions ?? ''))
    },
    'connectors:save-static': ([id, clientId, clientSecret]) => {
      if (!connectors) throw uiError(UI.rpcConnectorsUnavailable)
      return connectors.saveStaticClient(String(id), String(clientId ?? ''), String(clientSecret ?? ''))
    },

    // ---- fase 13: connettori su larga scala (registro, plugin, gateway) ----

    /** I server del registro/plugin/gateway e i plugin installati (scheda Installati). */
    'connectors:installed': async () => {
      const mcpMod = await mcp()
      const { installedPlugins } = await import('../../main/connectors/install')
      const { getSetting } = store
      // N1 (fase mcp-egress-sicurezza): anche l'errore dell'ultima prova — il
      // foglio del server dice PERCHÉ non parte (es. motore senza recinto)
      const states = getSetting<Record<string, { status?: string; error?: string }>>('connectors.state', {})
      // M2: il bottone di un server OAuth in needs_auth dice "Connetti" se non
      // ha MAI avuto token (plugin appena installato) e "Riconnetti" se la
      // sessione è scaduta — i token, quando ci sono, stanno nello store cifrato
      let storeRead: ((id: string, key: string) => Promise<unknown>) | null = null
      try { storeRead = (await installBridge()).getInstallDeps().store.read } catch { storeRead = null }
      const servers = []
      // PL7 (fase plugin): TUTTI i server, i MANUALI compresi — la casa è la
      // pagina «Plugin» (una volta i manuali stavano solo nella loro finestra)
      for (const s of mcpMod.listServers()) {
        // L1: needsReauth dice alla scheda Installati quando mostrare il bottone
        const needsReauth = s.auth?.kind === 'oauth' && !s.catalogId && states[s.id]?.status === 'needs_auth'
        let neverAuthorized: boolean | undefined
        if (needsReauth && storeRead) neverAuthorized = !(await storeRead(s.id, 'oauth.tokens'))
        // fase mcp-setup (M6.1): lo stato dell'ULTIMA PROVA del server — la
        // riga della finestra App dice «Connessa» solo se è davvero partito
        const stateStatus = states[s.id]?.status
        const stateError = states[s.id]?.error
        servers.push({ ...s, needsReauth, stateStatus, stateError, ...(neverAuthorized !== undefined ? { neverAuthorized } : {}) })
      }
      // punto 4: "nuova versione disponibile" se lo sha del marketplace è
      // cambiato rispetto a quello installato (aggiornare = nuova card)
      const plugins = installedPlugins({ getSetting }).map((p) => ({ ...p, updateAvailable: false }))
      if (opts.marketplaces) {
        const { ok } = await opts.marketplaces.catalogs().catch(() => ({ ok: [], failed: [] }))
        for (const p of plugins) {
          const inMarketplace = ok
            .find((c) => c.parsed.name === p.marketplace)?.parsed.plugins.find((x) => x.name === p.name)
          const sha = inMarketplace && 'sha' in inMarketplace.source ? (inMarketplace.source as { sha?: string }).sha : undefined
          if (sha && sha !== p.sha) p.updateAvailable = true
        }
      }
      return {
        servers: servers.map((s) => ({ ...s, tools: undefined, toolsCount: null })),
        plugins
      }
    },
    /** Il click su Aggiungi/No della card "Aggiungi server MCP" (codice del daemon). */
    'connectors:resolve-mcp-server': async ([agentId, entryId, decision]) => {
      const aid = agentId as string
      const entry = store.getEntries(aid).find((e) => e.id === (entryId as number))
      const message = entry?.meta?.message as SendMessagePayload | undefined
      if (!entry || entry.kind !== 'send-message' || message?.type !== 'mcp-server') throw uiError(UI.rpcMcpProposalNotFound)
      const status = entry.meta?.status as string | undefined
      // L8: lo stato 'installing' si segna PRIMA di iniziare — due click ravvicinati
      // non installano due volte
      if (status === 'installed' || status === 'declined') throw uiError(UI.rpcProposalHandled)
      if (status === 'installing') throw uiError(UI.rpcInstalling)
      if (decision !== 'add') {
        store.updateEntryMeta(entry.id, { ...entry.meta, status: 'declined' })
        emitUpdatedEntry(aid, entry.id)
        return { ok: true, installed: false }
      }
      store.updateEntryMeta(entry.id, { ...entry.meta, status: 'installing' })
      emitUpdatedEntry(aid, entry.id)
      // M5: l'installazione è protetta — un'eccezione (cpSync/mkdirSync col
      // disco pieno, errore inatteso del registro) NON lascia la card in
      // 'installing' per sempre (ogni click dopo risponderebbe "in corso").
      // X2: anche l'eccezione prende la sua categoria (dal codice/tipo)
      let r: { ok: true; message: string } | { ok: false; error: string; category?: McpErrorCategory }
      try {
        const { installMcpServer } = await import('../../main/connectors/install')
        r = await installMcpServer(message, aid, (await installBridge()).getInstallDeps())
      } catch (e) {
        r = { ok: false, error: e instanceof Error ? e.message : String(e), category: classifyMcpError(e) }
      }
      // K3 (fase conversione-chat): accanto al testo tecnico va il suo CODICE
      // (dove l'errore nasce: installErrorCodeOf) — la card mostra la frase del
      // catalogo, il testo solo nei «Dettagli tecnici»; il codice torna anche al click
      const { installErrorCodeOf } = await import('../../main/connectors/install')
      const code = r.ok ? undefined : (installErrorCodeOf(r.error) ?? undefined)
      store.updateEntryMeta(entry.id, { ...entry.meta, status: r.ok ? 'installed' : 'error', ...(r.ok ? {} : { error: r.error, ...(code ? { errorCode: code } : {}) }) })
      emitUpdatedEntry(aid, entry.id)
      // fase mcp-setup (M5.2): se il server è GIÀ partito (niente da
      // configurare), il bot riceve subito CONNECTOR_CONNECTED; se invece
      // serve il modulo, la notifica arriva dal clic di «Accedi con…»
      if (r.ok) {
        const { serverIdFor, parseMcpServerId } = await import('../../main/connectors/install')
        const parsed = parseMcpServerId(message.id)
        const sid = message.serverId
          ?? ('error' in parsed ? null
            : parsed.kind === 'registry' ? serverIdFor({ kind: 'registry', name: parsed.name })
              : parsed.kind === 'npm'
                ? serverIdFor({ kind: 'npm', name: parsed.name, version: parsed.version ?? '' })
                : serverIdFor({ kind: 'url', url: parsed.url }))
        const cfg = sid ? (await mcp()).listServers().find((s) => s.id === sid) : null
        if (cfg && !cfg.needsAuth) await notifyMcpServerConnected([message.id], cfg, emit, worker)
      }
      // E3 (fase mcp-env): se l'aggiunta fallisce su un INDIRIZZO proposto
      // dal bot (url:) o con l'odore del not-mcp, la guida dice la strada
      // giusta: niente colpa al servizio, card offer_mcp_window e la frase
      // dell'import da Cursor/Claude/ZCode (il bot NON legge quei file)
      const { classifyConnectError } = await import('../../main/connectors/install')
      const { MCP_WINDOW_IMPORT_GUIDANCE } = await import('../../main/agent/connectors-policy')
      const guidaImport = !r.ok && (message.id.startsWith('url:') || classifyConnectError(r.error) === 'not-mcp')
        ? ` ${MCP_WINDOW_IMPORT_GUIDANCE}` : ''
      // fase 17c (C2, MU): il testo per il modello resta inglese; meta.ui
      // dice alla UI cosa mostrare nella lingua dell'interfaccia.
      // X2 (fase sicurezza-beta16): l'errore NON entra nel testo al bot — SOLO
      // la categoria fissa (il corpo può averlo scelto il server); il nome è
      // ripulito. Il testo completo resta alla UI, tagliato a 300.
      const text = r.ok
        ? `[sistema] ${r.message}`
        : `[sistema] Server "${sanitizeServerNoteName(message.name)}" NOT added: ${mcpErrorCategoryText(r.category ?? 'unknown-error')}.${guidaImport}`
      enqueueUserMessage(db(), aid, text, undefined, emit, undefined, 'CONNECTOR_INSTALLED', {
        ui: r.ok ? ui(UI.sistemaServerAdded, { name: message.name }) : ui(UI.sistemaServerAddFailed, { name: message.name, error: clipErrorText(r.error) })
      })
      worker.poke()
      return r.ok ? r : { ...r, ...(code ? { code } : {}) }
    },
    /** Valori di chiavi/header/variabili/userConfig di un server: SOLO nello store cifrato. */
    'connectors:save-server-values': async ([serverId, kind, values]) => {
      const { getInstallDeps } = await import('../../main/connectors/install-bridge')
      const { SECRET_KIND } = await import('../../main/connectors/install')
      const deps = getInstallDeps()
      const v = (values ?? {}) as Record<string, string>
      // L1: la UI passa uno dei kind di SECRET_KIND; un kind sconosciuto si rifiuta
      const kindStr = String(kind) as keyof typeof SECRET_KIND
      if (!(kindStr in SECRET_KIND)) throw uiError(UI.rpcInvalidValueType, { kind: String(kind) })
      const storeKey = SECRET_KIND[kindStr]
      if (kindStr === 'env') {
        const registry = await mcp()
        const server = registry.listServers().find(row => row.id === serverId)
        const stage = server && stageManual(server)
        if (stage && server) {
          await stage.sealed.write(server.id, storeKey, v)
          if (server.needsAuth?.keys.every(key => v[key])) server.needsAuth = undefined
          if (stage.commit(server, registry)) registry.refreshServerClient(server.id)
          else registry.disconnectServer(server.id)
          deps.onChange()
          return { ok: true }
        }
      }
      if (kindStr === 'bearer') await deps.store.write(String(serverId), storeKey, v.token ?? '')
      else await deps.store.write(String(serverId), storeKey, v)
      // needsAuth si pulisce solo quando TUTTE le chiavi attese sono arrivate
      const mcpMod = await mcp()
      const servers = mcpMod.listServers()
      const cfg = servers.find((x) => x.id === serverId)
      if (cfg?.needsAuth) {
        const saved = (await deps.store.read<Record<string, string>>(String(serverId), storeKey)) ?? {}
        if (cfg.needsAuth.keys.every((k) => saved[k])) {
          cfg.needsAuth = undefined
          mcpMod.saveServers(servers)
        }
      }
      deps.onChange()
      return { ok: true }
    },
    /** Abilitazione per bot: server MCP, plugin (scheda Installati) o toolkit Composio (fase app A5). */
    'connectors:set-enabled-for': async ([kind, id, agentIds]) => {
      const ids = Array.isArray(agentIds) ? agentIds.map(String) : []
      const mcpMod = await mcp()
      if (kind === 'composio') {
        if (!opts.composio) throw uiError(UI.composioNotActive)
        opts.composio.setEnabledFor(String(id ?? ''), ids)
        return { ok: true }
      }
      if (kind === 'server') {
        const servers = mcpMod.listServers()
        const cfg = servers.find((x) => x.id === id)
        if (!cfg) throw uiError(UI.rpcServerNotFound, { id: String(id) })
        cfg.enabledFor = ids.includes('*') ? ['*'] : ids
        mcpMod.saveServers(servers)
        return { ok: true }
      }
      const { installedPlugins, PLUGINS_SETTING } = await import('../../main/connectors/install')
      const all = installedPlugins({ getSetting: store.getSetting })
      const idx = all.findIndex((x) => x.name === String(id))
      if (idx < 0) throw uiError(UI.rpcPluginNotFound, { id: String(id) })
      all[idx]!.enabledFor = ids.includes('*') ? ['*'] : ids
      store.setSetting(PLUGINS_SETTING, all)
      return { ok: true }
    },
    /** Disinstallazione di un server del registro/plugin/gateway (solo dalle Impostazioni). */
    'connectors:uninstall-server': async ([id]) => {
      const mcpMod = await mcp()
      const { getInstallDeps } = await import('../../main/connectors/install-bridge')
      // L2: i segreti seguono il server (store cifrato) e il client vivo si chiude
      await getInstallDeps().store.removeAll(String(id)).catch(() => undefined)
      mcpMod.disconnectServer(String(id))
      mcpMod.saveServers(mcpMod.listServers().filter((s) => s.id !== id))
      emit({ type: 'connectors' })
      return { ok: true }
    },
    /** L1: la card "Riconnetti" della scheda Installati rifà l'OAuth del server scaduto. */
    'connectors:reconnect-server': async ([id]) => {
      const { reconnectServer } = await import('../../main/connectors/install')
      const r = await reconnectServer(String(id), (await installBridge()).getInstallDeps(), store.getSetting, store.setSetting)
      emit({ type: 'connectors' })
      return r
    },
    /**
     * Fase mcp-setup (M3): lo spec del modulo di configurazione di un server
     * installato (card M4 e foglio M6). Le variabili si rileggono dalla voce
     * del registro; i SEGRETI non tornano mai (solo il flag «salvato»).
     */
    'connectors:server-setup': async ([id]) => {
      const { serverSetupSpec } = await import('../../main/connectors/install')
      const spec = await serverSetupSpec(String(id), (await installBridge()).getInstallDeps())
      // M6.1: lo stato dell'ultima prova — la card dice «✓ collegato» solo se
      // il server è partito DAVVERO (prove fatte altrove comprese)
      if (spec) spec.stateStatus = store.getSetting<Record<string, { status?: string }>>('connectors.state', {})[String(id)]?.status
      return spec
    },
    /**
     * Fase mcp-setup (M3): il clic su «Accedi con <Nome>» / «Collega» del
     * modulo — salva i valori (i segreti SOLO nello store cifrato), prova la
     * connessione (OAuth col browser quando serve) e avvisa il bot (M5.2).
     */
    'connectors:server-connect': async ([id, input]) => {
      const { connectServerSetup } = await import('../../main/connectors/install')
      const i = (input ?? {}) as { vars?: Record<string, string>; token?: string }
      const r = await connectServerSetup(String(id), i, (await installBridge()).getInstallDeps(), store.getSetting, store.setSetting)
      emit({ type: 'connectors' })
      if (r.ok) {
        // M5.2: il bot che ha proposto il server riceve CONNECTOR_CONNECTED
        const cfg = (await mcp()).listServers().find((s) => s.id === id)
        if (cfg?.source?.kind === 'registry') {
          await notifyMcpServerConnected([`registry:${cfg.source.name}`, `url:${cfg.source.name}`], cfg, emit, worker)
        }
      }
      return r
    },
    /** Il modulo Gateway (punto 7): il bot NON può creare gateway, solo l'utente da qui. */
    'connectors:add-gateway': async ([input]) => {
      const { addGateway } = await import('../../main/connectors/install')
      const i = input as { name: string; url: string; auth: 'oauth' | 'bearer' | 'headers'; preset?: string; headerName?: string; token?: string; headers?: Record<string, string> }
      const cfg = await addGateway(
        {
          name: i.name, url: i.url, auth: i.auth,
          ...(i.preset ? { preset: i.preset } : {}),
          ...(i.headerName ? { headerName: i.headerName } : {}),
          ...(i.token ? { bearerToken: i.token } : {}),
          ...(i.headers ? { headers: i.headers } : {})
        },
        (await installBridge()).getInstallDeps()
      )
      emit({ type: 'connectors' })
      return cfg
    },
    /** Preset dei gateway e avviso fisso (dati, nessuna chiamata ai fornitori). */
    'connectors:gateway-presets': async () => {
      // fase 17c (C3): l'avviso del gateway è nel catalogo UI
      const { GATEWAY_PRESETS } = await import('../../main/connectors/install')
      return { presets: GATEWAY_PRESETS, warning: uiText(UI.installGatewayWarning) }
    },
    /** Impostazione CIMD (punto 6): l'URL del documento ospitato dall'utente. */
    'connectors:set-client-metadata-url': ([url]) => {
      store.setSetting('connectors.oauth.clientMetadataUrl', String(url ?? ''))
      return { ok: true }
    }
  }
}
