// Le RPC delle app Composio: collegamento in un passo, login, gateway.
import type { AppsConnectResult } from '../../shared/types'
// B3 (fase b20-bug): ogni esito del «Connetti» in un passo arriva alla riga
import type { AppConnectFailReason, AppConnectFailureInfo } from '../../shared/app-connect'
import {
  awaitAppStart, connectDetailOf, appStartTimeoutMs, type AppStartOutcome
} from '../../main/connectors/app-connect-start'
import type { ComposioGatewayManager } from '../../main/connectors/composio-gateway'
// fase 17c (C2/C3): testi del catalogo UI — errori RPC nella lingua
// dell'interfaccia, meta.ui sui messaggi [sistema] (il testo per il modello
// resta inglese) e sulle notice
import { uiText, uiError } from '../../main/ui-language'
import { UI } from '../../shared/ui-messages'
import { notifyConnectorConnected } from './notify'
import type { ApiContext } from './context'

export function composioMethods(ctx: ApiContext): Record<string, (params: unknown[]) => unknown> {
  const { emit, worker, connectors, opts } = ctx

  // ---- fase catalogo app (P4): lo stato del collegamento «in un passo» ----

  /** L'intenzione di collegare un'app appena il login di Composio riesce (10 minuti, UNA sola). */
  let appConnectIntent: { appId: string; slug: string; name: string; at: number } | null = null
  const APP_INTENT_TTL_MS = 10 * 60_000
  /** il login di Composio in corso (un secondo clic lo RIUSA, non lo doppia) */
  let composioLoginInFlight: Promise<unknown> | null = null

  // ---- B3 (fase b20-bug): OGNI esito del «Connetti» arriva alla riga ----
  // Prima apps:connect rispondeva «partito» (started true, phase app) PRIMA di
  // sapere com'era andata la chiamata a Composio — l'esito di connectApp
  // finiva in una promessa orfana — e i flussi che continuano in background
  // (il login di Composio, il connettore diretto) non dicevano a nessuno
  // quando finivano male: la riga restava «Completa il login…» per sempre.
  /**
   * L'esito negativo dell'ULTIMA prova di «Connetti» (una sola): la riga lo
   * legge da composio-gateway:status mentre un flusso è in corso. Lo scrive
   * apps:connect quando l'esito è subito noto, e lo pubblicano i flussi in
   * background quando finiscono male. Una prova nuova (o Annulla) sulla
   * stessa riga lo toglie.
   */
  let appConnectFailure: AppConnectFailureInfo | null = null
  /** le prove in corso per riga (il connettore DIRETTO): una prova annullata o rifatta non parla più */
  const appConnectTokens = new Map<string, number>()
  let appConnectSeq = 0

  /** Pubblica l'esito negativo di una prova: la UI lo rilegge con l'evento. */
  const publishAppConnectFailure = (appId: string, reason: AppConnectFailReason, error: string, detail?: string): void => {
    appConnectFailure = { appId, at: Date.now(), reason, error, ...(detail ? { detail } : {}) }
    emit({ type: 'connectors' })
  }
  /** L'esito d'avvio di un'app Composio → ciò che la riga mostra (testo nella lingua dell'interfaccia). */
  const appStartFailureOf = (appId: string, o: Extract<AppStartOutcome, { ok: false }>): AppConnectFailureInfo => ({
    appId, at: Date.now(), reason: o.reason, error: uiText(o.message, o.values), ...(o.detail ? { detail: o.detail } : {})
  })
  /**
   * L'avvio di un'app dentro Composio (connectApp: list, add, il link aperto
   * nel browser) con il tempo massimo del daemon: si aspetta l'ESITO — mai
   * una promessa orfana. Oltre il tempo risponde «timeout» e connectApp non
   * apre più il browser (notAfter).
   */
  const startComposioApp = (gateway: ComposioGatewayManager, slug: string, name: string): Promise<AppStartOutcome> => {
    const timeoutMs = opts.appConnectTimeoutMs ?? appStartTimeoutMs()
    const start = Promise.resolve().then(() => gateway.connectApp(slug, { name, notAfter: Date.now() + timeoutMs }))
    return awaitAppStart(start, timeoutMs, name)
  }
  /** Composio non c'è (nel daemon non c'è il gateway, o la voce del catalogo): lo si dice, niente login che non parte. */
  const composioUnavailable = (row: { id: string }): AppsConnectResult => {
    publishAppConnectFailure(row.id, 'connect-failed', uiText(UI.appConnectUnavailable))
    return { started: false, phase: 'login', reason: 'connect-failed', error: appConnectFailure!.error }
  }

  /**
   * La riga dell'elenco app per id: la stessa fusione PUra di loadAppCatalog,
   * con le curate static «pronte» solo se il client OAuth è davvero salvato.
   */
  const resolveAppRow = async (appId: string) => {
    const { loadAppCatalog } = await import('../../shared/app-catalog')
    const staticReady = new Set<string>()
    if (connectors) {
      for (const e of connectors.catalog) {
        if (e.gateway || e.clientRegistration !== 'static') continue
        if (await connectors.hasStaticClient(e.id)) staticReady.add(e.id)
      }
    }
    return loadAppCatalog({ staticClientsReady: staticReady }).find((r) => r.id === appId) ?? null
  }

  /**
   * Il login di Composio con l'intenzione in mano: quando il connettore risulta
   * connesso (e l'intenzione è ancora viva e non scaduta) il daemon prosegue
   * DA SOLO con connectApp per l'app scelta. Un secondo clic mentre il login
   * gira non parte un secondo flusso: sostituisce l'intenzione e aspetta.
   * B3: quando finisce male — il login non riesce, l'intenzione scade, l'app
   * non parte — l'esito arriva alla riga (publishAppConnectFailure), a meno
   * che l'utente non l'abbia annullata (l'intenzione non c'è più).
   */
  const runComposioLoginWithIntent = async (): Promise<void> => {
    if (composioLoginInFlight || !connectors) return
    const entry = connectors.catalog.find((e) => e.id === 'composio')
    if (!entry) return
    const promise = connectors.runConnect(entry)
    composioLoginInFlight = promise
    try {
      const r = await promise
      if (r.status === 'connected') await notifyConnectorConnected(entry.id, entry.name, emit, worker).catch(() => undefined)
      // l'intenzione conta QUI: può essere stata annullata (null) o sostituita
      // da un clic su un'altra riga mentre il login girava
      const intent = appConnectIntent
      if (!intent) return
      appConnectIntent = null
      if (r.status !== 'connected') {
        publishAppConnectFailure(intent.appId, 'connect-failed', uiText(UI.appConnectLoginFailed, { name: intent.name }), connectDetailOf(r.message))
        return
      }
      if (Date.now() - intent.at > APP_INTENT_TTL_MS) {
        publishAppConnectFailure(intent.appId, 'connect-failed', uiText(UI.appConnectExpired, { name: intent.name }))
        return
      }
      if (!opts.composioGateway) {
        publishAppConnectFailure(intent.appId, 'connect-failed', uiText(UI.appConnectUnavailable))
        return
      }
      const outcome = await startComposioApp(opts.composioGateway, intent.slug, intent.name)
      if (!outcome.ok) publishAppConnectFailure(intent.appId, outcome.reason, uiText(outcome.message, outcome.values), outcome.detail)
    } catch {
      // B3: il login (o l'avvio dell'app) è CADUTO: lo si dice alla riga, se la prova è ancora sua
      const intent = appConnectIntent
      if (intent) {
        appConnectIntent = null
        publishAppConnectFailure(intent.appId, 'connect-failed', uiText(UI.appConnectLoginFailed, { name: intent.name }))
      }
    } finally {
      composioLoginInFlight = null
      // la fine del login è il segnale con cui la UI si aggiorna (anche quando l'intenzione non c'è più)
      emit({ type: 'connectors' })
    }
  }

  return {
    // ---- fase app: Composio con la chiave dell'utente (A2–A4) ----
    // Tutta la logica sta nel manager del daemon (connectors/composio.ts); la
    // chiave NON torna MAI al renderer (solo hasKey e le ultime 4 cifre)
    'composio:status': () => {
      if (!opts.composio) throw uiError(UI.composioNotActive)
      return opts.composio.status()
    },
    // V5 (fase stato-vivo): l'interruttore Attivo del toolkit — spento, nessuno strumento per nessun bot; l'account resta
    'composio:set-connector-enabled': ([slug, enabled]) => {
      if (!opts.composio) throw uiError(UI.composioNotActive)
      opts.composio.setConnectorEnabled(String(slug ?? ''), Boolean(enabled))
      return { ok: true }
    },
    'composio:set-key': ([key]) => {
      if (!opts.composio) throw uiError(UI.composioNotActive)
      const r = opts.composio.setKey(String(key ?? ''))
      if (!r.ok) throw uiError(UI.composioKeyInvalid)
      return r
    },
    'composio:test': async () => {
      if (!opts.composio) throw uiError(UI.composioNotActive)
      // fase Composio OAuth (C6): le due strade non insieme — con il login
      // attivo la prova della chiave chiede prima di disattivarlo
      if (opts.composioGateway && opts.composioGateway.status().active) {
        return { ok: false, reason: 'gateway-active' as const }
      }
      return opts.composio.test()
    },
    'composio:disable': () => {
      if (!opts.composio) throw uiError(UI.composioNotActive)
      return opts.composio.disable()
    },
    // fase catalogo app (P7): niente più 'composio:catalog' per la finestra
    // App — l'elenco è il file CURATO nel repo (shared/app-catalog); il
    // metodo catalog() del manager resta per il bot (offer_connector/search)
    'composio:connect': ([slug]) => {
      if (!opts.composio) throw uiError(UI.composioNotActive)
      const r = opts.composio.connect(String(slug ?? ''))
      if (r.error === 'not-active') throw uiError(UI.composioNotActive)
      return r
    },
    'composio:disconnect': ([slug]) => {
      if (!opts.composio) throw uiError(UI.composioNotActive)
      return opts.composio.disconnect(String(slug ?? ''))
    },

    // ---- fase Composio OAuth (C5): le app dentro il server Composio ----
    'composio-gateway:status': () => {
      if (!opts.composioGateway) throw uiError(UI.composioNotActive)
      // B3: con l'esito dell'ultima prova di «Connetti» — la riga lo legge da
      // qui mentre un flusso continua in background (login di Composio, diretto)
      return { ...opts.composioGateway.status(), appConnect: appConnectFailure }
    },
    'composio-gateway:refresh': () => {
      if (!opts.composioGateway) throw uiError(UI.composioNotActive)
      return opts.composioGateway.refreshAccounts().then(() => opts.composioGateway!.status())
    },
    'composio-gateway:connect': ([slug, name, connectOpts]) => {
      if (!opts.composioGateway) throw uiError(UI.composioNotActive)
      // CA1: `another` salta il controllo «già attivo» e porta l'alias del
      // secondo account; `name` resta l'hint umano della finestra App
      const o = connectOpts && typeof connectOpts === 'object' ? connectOpts as { another?: unknown; alias?: unknown } : {}
      return opts.composioGateway.connectApp(String(slug ?? ''), {
        ...(typeof name === 'string' && name ? { name } : {}),
        ...(o.another === true ? { another: true } : {}),
        ...(typeof o.alias === 'string' && o.alias.trim() ? { alias: o.alias } : {})
      })
    },
    'composio-gateway:remove': ([slug]) => {
      if (!opts.composioGateway) throw uiError(UI.composioNotActive)
      return opts.composioGateway.removeApp(String(slug ?? ''))
    },
    // CA1 punto 3: rinominare e togliere un SINGOLO account
    'composio-gateway:rename-account': ([slug, accountId, alias]) => {
      if (!opts.composioGateway) throw uiError(UI.composioNotActive)
      return opts.composioGateway.renameAccount(String(slug ?? ''), String(accountId ?? ''), typeof alias === 'string' ? alias : undefined)
    },
    'composio-gateway:remove-account': ([slug, accountId]) => {
      if (!opts.composioGateway) throw uiError(UI.composioNotActive)
      return opts.composioGateway.removeAccount(String(slug ?? ''), String(accountId ?? ''))
    },
    'composio-gateway:cancel': () => {
      if (!opts.composioGateway) throw uiError(UI.composioNotActive)
      opts.composioGateway.cancelWait()
      return { ok: true }
    },
    'composio-gateway:card-connect': ([key]) => {
      if (!opts.composioGateway) throw uiError(UI.composioNotActive)
      return opts.composioGateway.cardConnect(String(key ?? ''))
    },

    // ---- fase catalogo app (P4): «Connetti» in un passo ----
    // La RIGA dell'elenco decide la strada: la diretta se è pronta senza
    // configurazione (dynamic, o static col client OAuth salvato), altrimenti
    // Composio. Se Composio non è ancora «entrato», parte il login e
    // l'intenzione di collegare l'app scelta sta NEL DEMONTE (il renderer può
    // chiudere la finestra): scade dopo 10 minuti ed è UNA sola alla volta —
    // un secondo clic la sostituisce (e la risposta lo dice: `replaces`).
    // B3 (fase b20-bug): OGNI esito arriva alla riga. Con Composio già entrato
    // si aspetta l'ESITO DELL'AVVIO (il link aperto nel browser, oppure il
    // motivo) entro il tempo massimo del daemon; i flussi che continuano in
    // background pubblicano l'esito su composio-gateway:status. Mai una
    // promessa orfana, mai una riga in attesa per sempre.
    'apps:connect': async ([appId]) => {
      if (!connectors) throw uiError(UI.rpcConnectorsUnavailable)
      const id = String(appId ?? '')
      const row = await resolveAppRow(id)
      if (!row) return { started: false as const, reason: 'unknown-app' as const }
      // B3: una prova nuova dimentica l'esito della prova vecchia della stessa riga
      if (appConnectFailure?.appId === row.id) appConnectFailure = null
      if (row.via === 'direct' && row.directId) {
        const entry = connectors.catalog.find((e) => e.id === row.directId)
        if (!entry) return { started: false as const, reason: 'unknown-app' as const }
        // B3: l'esito del flusso diretto arriva alla riga anche quando finisce
        // male (prima: promessa orfana, «autorizza nel browser…» per sempre);
        // solo se la prova è ancora questa (non annullata, non rifatta)
        const token = ++appConnectSeq
        appConnectTokens.set(row.id, token)
        void connectors.runConnect(entry).then(
          async (r) => {
            const mine = appConnectTokens.get(row.id) === token
            if (mine) appConnectTokens.delete(row.id)
            if (r.status === 'connected') {
              await notifyConnectorConnected(entry.id, entry.name, emit, worker).catch(() => undefined)
              return
            }
            if (!mine) return
            publishAppConnectFailure(row.id, 'connect-failed', r.message?.trim() || uiText(UI.appConnectGeneric, { name: row.name }))
          },
          (e: unknown) => {
            if (appConnectTokens.get(row.id) !== token) return
            appConnectTokens.delete(row.id)
            publishAppConnectFailure(row.id, 'connect-failed', uiText(UI.appConnectGeneric, { name: row.name }), connectDetailOf(String(e)))
          }
        )
        return { started: true as const, phase: 'direct' as const }
      }
      const slug = row.composioSlug
      if (!slug) return { started: false as const, reason: 'unknown-app' as const }
      // C6: con la chiave di progetto attiva le due strade non stanno insieme
      // — la risposta dice «conflict» e la UI propone di disattivarla
      if (opts.composio && (await opts.composio.status()).active) {
        return { started: false as const, conflict: 'composio-key' as const }
      }
      const gateway = opts.composioGateway
      if (gateway?.status().active) {
        // B3: si aspetta l'esito dell'avvio (col tempo massimo del daemon) —
        // prima si rispondeva «partito» e l'esito di connectApp si perdeva
        const outcome = await startComposioApp(gateway, slug, row.name)
        if (outcome.ok) return { started: true as const, phase: 'app' as const }
        appConnectFailure = appStartFailureOf(row.id, outcome)
        emit({ type: 'connectors' })
        return {
          started: false as const, phase: 'app' as const, reason: outcome.reason, error: appConnectFailure.error,
          ...(outcome.detail ? { detail: outcome.detail } : {})
        }
      }
      // non ancora entrato: login di Composio ora, l'app appena il login riesce
      if (!gateway || !connectors.catalog.some((e) => e.id === 'composio')) return composioUnavailable(row)
      // B3: questo clic sostituisce l'intenzione di un'altra riga: lo si dice
      // (quella riga torna a «Connetti» invece di restare in attesa per sempre)
      const replaces = appConnectIntent && appConnectIntent.appId !== row.id ? appConnectIntent.appId : undefined
      appConnectIntent = { appId: row.id, slug, name: row.name, at: Date.now() }
      emit({ type: 'connectors' })
      void runComposioLoginWithIntent()
      return { started: true as const, phase: 'login' as const, ...(replaces ? { replaces } : {}) }
    },

    /** Annulla sempre disponibile durante l'attesa: l'intenzione se ne va, l'attesa dell'app si ferma. */
    'apps:cancel-connect': async ([appId]) => {
      if (!connectors) throw uiError(UI.rpcConnectorsUnavailable)
      const id = String(appId ?? '')
      const row = await resolveAppRow(id)
      // B3: la prova in corso della riga è annullata — non parla più — e il suo esito vecchio va via
      appConnectTokens.delete(id)
      if (appConnectFailure?.appId === id) appConnectFailure = null
      const slug = row?.composioSlug ?? null
      const mine = appConnectIntent !== null && (appConnectIntent.appId === id || appConnectIntent.slug === slug)
      if (mine) appConnectIntent = null
      if (slug && opts.composioGateway?.status().pending?.slug === slug) opts.composioGateway.cancelWait()
      else if (mine && connectors.stateOf('composio').status !== 'connected') {
        // il login era partito per l'app annullata: si ferma anche quello
        void connectors.disconnect('composio').catch(() => undefined)
      }
      emit({ type: 'connectors' })
      return { ok: true }
    }
  }
}
