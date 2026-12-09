// Installazione dei server e dei plugin — il setup dei server remoti e la riconnessione.
// install.ts riesporta i nomi pubblici di tutti i moduli.

import { SECRET_KIND } from '../../../shared/types'
// fase mcp-setup (M1): i template `{var}` dei remoti del registro (puri, condivisi col renderer)
import { cleanHostValue, cleanSecretValue, fillTemplate, hostValueError, missingTemplateVars, resolvedUrlOk, templateVarNames, urlVarIsRequired, varRole } from '../../../shared/registry-vars'
import type { McpServerConfig } from '../../mcp'
import { classifyMcpError } from '../../mcp/error-category'
// N1 (fase mcp-egress-sicurezza): la frase del rifiuto dei server npm quando
// il motore non garantisce il recinto (uscita di rete libera)
import { NPM_SERVERS_EGRESS_REFUSED } from '../../sandbox/box-egress'
import { createOAuthProvider, authorizeWithLoopback } from '../oauth-provider'
import { registryEnvVars, registryRuntime, registryTitle, type RegistryEntry } from '../registry'
// fase 17c (C3/C5): errori RPC nel catalogo UI; label di fiducia come codici
import { uiText } from '../../ui-language'
import { UI } from '../../../shared/ui-messages'
import type { InstallDeps, ServerSetupField, ServerSetupTokenHeader, ServerSetupSpec, ServerConnectResult } from './types'
import { resolvePluginServerPlaceholders, unresolvedUserConfigKeys } from './plugins'
import { HOST_MODE_DISABLED, serverInstalledMessage, missingSetupKeys } from './server-config'

/**
 * L1: la card "Connetti"/"Riconnetti" della scheda Installati rifà l'OAuth di
 * un server del registro/plugin/url (authorizeWithLoopback con i token salvati
 * sotto cfg.id, lo stesso provider del trasporto). M2: per i server di PLUGIN
 * l'URL è quello RISOLTO dal resolver (placeholder sostituiti coi valori
 * dello store), non il template di pluginSpec.
 */
export async function reconnectServer(
  id: string,
  deps: InstallDeps,
  getSetting: <T>(key: string, fallback: T) => T,
  setSetting: (key: string, value: unknown) => void
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const cfg = deps.listServers().find((s) => s.id === id)
  // fase 17c (C3): errori della scheda Installati — catalogo UI
  if (!cfg) return { ok: false, error: uiText(UI.rpcServerNotFoundPlain, { id }) }
  if (cfg.auth?.kind !== 'oauth') return { ok: false, error: uiText(UI.rpcNotOauth) }
  if (cfg.catalogId) return { ok: false, error: uiText(UI.rpcUseConnectApps) }
  if (!cfg.url) return { ok: false, error: uiText(UI.rpcNoUrl) }
  if (!deps.hasUi()) return { ok: false, error: uiText(UI.rpcNeedsWindow) }
  // M2: il template del plugin si risolve PRIMA di autorizzare — un URL con
  // ${user_config.K}/${VAR} non sostituito non è un URL valido
  let url = cfg.url
  if (cfg.pluginSpec?.url) {
    const values = (await deps.store.read<Record<string, string>>(cfg.id, SECRET_KIND.userConfig)) ?? {}
    const resolved = resolvePluginServerPlaceholders(
      { name: cfg.name, from: 'config', url: cfg.pluginSpec.url },
      values,
      cfg.box?.workdir ?? ''
    )
    const missing = unresolvedUserConfigKeys(resolved)
    if (missing.length) {
      return { ok: false, error: uiText(UI.rpcMissingValues, { name: cfg.name, keys: missing.join(', ') }) }
    }
    url = resolved.url ?? cfg.url
  }
  try {
    const authorize = deps.authorize ?? authorizeWithLoopback
    await authorize(url, (redirectUrl, stateFactory) =>
      createOAuthProvider(
        {
          serverId: cfg.id, redirectUrl, openExternal: deps.openExternal, store: deps.store, stateFactory,
          ...(deps.clientMetadataUrl?.() ?? '' ? { clientMetadataUrl: deps.clientMetadataUrl!() } : {})
        }
      )
    )
  } catch (e) {
    return { ok: false, error: uiText(UI.rpcAuthFailed, { error: e instanceof Error ? e.message : String(e) }) }
  }
  // la sessione è di nuova valida: needs_auth si pulisce e il server si prova
  const states = getSetting<Record<string, Record<string, unknown>>>('connectors.state', {})
  const cur = (states[id] ?? {}) as Record<string, unknown>
  setSetting('connectors.state', { ...states, [id]: { ...cur, status: 'connected', error: undefined } })
  deps.onChange()
  try {
    const tools = await deps.toolsOfServer(cfg.id)
    return { ok: true, message: serverInstalledMessage(cfg.name, tools) }
  } catch (e) {
    return { ok: false, error: uiText(UI.rpcAuthOkServerDown, { error: e instanceof Error ? e.message : String(e) }) }
  }
}

/**
 * L'URL RISOLTO di un server coi template (puro): i valori non segreti di
 * cfg.vars; le graffe restano se manca il valore (servono al modulo). È
 * l'indirizzo che il foglio mostra in «Avanzate» (M6.2), mai il template
 * grezzo quando c'è di meglio.
 */
export function resolvedServerUrl(cfg: McpServerConfig): string {
  if (!cfg.urlTemplate) return cfg.url ?? ''
  return fillTemplate(cfg.urlTemplate, cfg.vars ?? {})
}

/**
 * Lo spec del modulo (M3) di un server installato. Le descrizioni si
 * rileggono dalla voce del registro ALLA PRIMA APERTURA (M7): se il registro
 * non risponde, le variabili si ricavano dai nomi tra graffe, senza
 * descrizione. I SEGRETI non tornano mai: solo un flag `saved`.
 */
export async function serverSetupSpec(id: string, deps: InstallDeps): Promise<ServerSetupSpec | null> {
  const cfg = deps.listServers().find((s) => s.id === id)
  if (!cfg) return null
  // la voce del registro, se si trova (descrizioni e placeholder veri)
  let entry: RegistryEntry | null = null
  if (cfg.source?.kind === 'registry') {
    try { entry = await deps.findRegistryEntry(cfg.source.name) } catch { entry = null }
  }
  const rt = entry ? registryRuntime(entry) : null
  if (cfg.transport === 'stdio') {
    // M6.3: i server stdio (registro/plugin) con variabili d'ambiente usano lo
    // STESSO modulo: le variabili d'ambiente al posto di quelle dell'URL
    const declared = entry && rt?.kind === 'box-npm' ? registryEnvVars(entry) : []
    const keys = cfg.box?.envKeys ?? []
    const variables: ServerSetupField[] = keys.map((name) => {
      const d = declared.find((v) => v.name === name)
      return {
        name,
        ...(d?.description ? { description: d.description } : {}),
        isRequired: d ? d.required : (cfg.needsAuth?.keys ?? []).includes(name),
        isSecret: true
      }
    })
    return {
      serverId: cfg.id,
      name: cfg.name,
      transport: 'stdio',
      variables,
      auth: 'env',
      needsSetup: cfg.needsAuth !== undefined
    }
  }
  // http: le variabili del template (dichiarazioni del registro se ci sono)
  const declaredVars = rt?.kind === 'remote' ? rt.urlVariables ?? [] : []
  const headerDecls = rt?.kind === 'remote' ? rt.headers ?? [] : []
  const savedHeaders = (await deps.store.read<Record<string, string>>(cfg.id, SECRET_KIND.headers).catch(() => null)) ?? {}
  const secretUrlVarSaved = async (name: string): Promise<boolean> => {
    const values = (await deps.store.read<Record<string, string>>(cfg.id, SECRET_KIND.env).catch(() => null)) ?? {}
    return Boolean((values[name] ?? '').trim())
  }
  const variables: ServerSetupField[] = []
  for (const name of cfg.urlTemplate ? templateVarNames(cfg.urlTemplate) : []) {
    const d = declaredVars.find((v) => v.name === name)
    const isSecret = d?.isSecret === true
    variables.push({
      name,
      ...(d?.description ? { description: d.description } : {}),
      ...(d?.placeholder ? { placeholder: d.placeholder } : {}),
      isRequired: d ? urlVarIsRequired(d, cfg.urlTemplate ?? '') : true,
      isSecret,
      ...(!isSecret && (cfg.vars?.[name] ?? '').trim() ? { value: cfg.vars![name]! } : {}),
      ...(isSecret && (await secretUrlVarSaved(name)) ? { saved: true } : {})
    })
  }
  // il campo del token: il primo header SEGRETTO col template (M3.2). I
  // server salvati PRIMA di M1 non hanno headerTemplates: l'header si rilegge
  // dalla voce del REGISTRO (la stessa promessa di M7 per le descrizioni —
  // senza, il modulo dell'utente di ieri non chiederebbe mai il token)
  const headerVarNames = (h: { valueTemplate: string; variables?: Array<{ name: string }> }): string[] =>
    templateVarNames(h.valueTemplate)
  const headerCandidates: Array<{ name: string; valueTemplate: string; description?: string; variables?: Array<{ name: string; description?: string; isSecret?: boolean }> }> =
    (cfg.headerTemplates ?? []).length ? cfg.headerTemplates! : (headerDecls ?? [])
  const tokenHeaderDecl = headerCandidates.find((h) => headerVarNames(h).length > 0)
  const tokenHeaderOf = (h: NonNullable<typeof tokenHeaderDecl>): ServerSetupTokenHeader => {
    const variable = h.variables?.find((v) => v.isSecret === true)?.name ?? headerVarNames(h)[0] ?? h.name
    const declDesc = headerDecls.find((x) => x.name === h.name)
    const variableDescription = h.variables?.find((v) => v.name === variable)?.description
      ?? declDesc?.variables.find((v) => v.name === variable)?.description
    return {
      name: h.name,
      valueTemplate: h.valueTemplate,
      ...(h.description ? { description: h.description } : {}),
      variable,
      ...(variableDescription ? { variableDescription } : {}),
      saved: Boolean((savedHeaders[h.name] ?? '').trim())
    }
  }
  const missing = missingSetupKeys(cfg, savedHeaders)
  return {
    serverId: cfg.id,
    name: cfg.name,
    transport: 'http',
    variables,
    auth: cfg.auth?.kind === 'headers' ? 'headers' : 'oauth',
    // R6: il ruolo di ogni variabile (etichetta e validazione) nasce dalla
    // POSIZIONE nel template, non dal nome
    ...(cfg.urlTemplate ? { urlTemplate: cfg.urlTemplate } : {}),
    ...(tokenHeaderDecl ? { tokenHeader: tokenHeaderOf(tokenHeaderDecl) } : {}),
    needsSetup: cfg.needsAuth !== undefined || missing.urlVars.length > 0 || missing.requiredHeader !== null
  }
}

/**
 * Il clic su «Accedi con <Nome>» / «Collega» del modulo (M3): salva i valori
 * (non segreti in cfg.vars, il token come header RISOLTO nello store cifrato),
 * pulisce needsAuth e prova a connettersi — OAuth col browser quando serve
 * (finishRemoteInstall/connettori di oggi), altrimenti l'header del token.
 * M7: alla prima connessione riuscita il nome tecnico diventa il titolo del
 * registro, se il registro lo dà.
 */
export async function connectServerSetup(
  id: string,
  input: { vars?: Record<string, string>; token?: string },
  deps: InstallDeps,
  getSetting: <T>(key: string, fallback: T) => T,
  setSetting: (key: string, value: unknown) => void
): Promise<ServerConnectResult> {
  const servers = deps.listServers()
  const cfg = servers.find((s) => s.id === id)
  if (!cfg) return { ok: false, error: 'server not found' }
  const spec = await serverSetupSpec(id, deps)
  if (!spec) return { ok: false, error: 'server not found' }

  // 1. validazione dei valori (M1.4 + R6): il RUOLO della variabile nell'URL
  // decide — host (subito dopo «://») si ripulisce e si valida da host; url
  // (il template COMINCIA con {var}) deve essere un URL https (http solo col
  // flag di test) e lo schema NON si toglie; le altre solo spazi
  const allowHttp = process.env.SANDBOT_TEST_ALLOW_HTTP_REMOTES === '1'
  const fieldErrors: Record<string, string> = {}
  const vars: Record<string, string> = { ...(cfg.vars ?? {}) }
  for (const f of spec.variables) {
    const raw = (input.vars ?? {})[f.name]
    if (raw === undefined || f.isSecret) continue // i segreti non passano da cfg.vars
    if (!raw.trim()) {
      if (f.isRequired) fieldErrors[f.name] = 'empty'
      continue
    }
    const role = cfg.transport === 'http' ? varRole(f.name, cfg.urlTemplate ?? '') : 'text'
    if (role === 'host') {
      const bad = hostValueError(raw)
      if (bad) {
        fieldErrors[f.name] = bad
        continue
      }
      vars[f.name] = cleanHostValue(raw)
    } else if (role === 'url') {
      if (!resolvedUrlOk(raw.trim(), allowHttp)) {
        fieldErrors[f.name] = 'url'
        continue
      }
      vars[f.name] = raw.trim()
    } else {
      vars[f.name] = raw.trim()
    }
  }
  if (Object.keys(fieldErrors).length) return { ok: false, error: 'invalid values', reason: 'invalid-value', fieldErrors }

  // 2. il token: SOLO il valore della variabile — «Bearer » lo mette il
  // template; un «Bearer » già incollato si toglie (M3.2). Il template arriva
  // dalla config, o dallo spec (la voce del registro, per i server di prima
  // di M1 che non hanno headerTemplates)
  const tokenHeader = (cfg.headerTemplates ?? []).find((h) => (spec.tokenHeader?.name ?? '') === h.name)
    ?? (spec.tokenHeader ? { name: spec.tokenHeader.name, valueTemplate: spec.tokenHeader.valueTemplate } : undefined)
  if (input.token !== undefined && input.token.trim() && tokenHeader && spec.tokenHeader) {
    const value = fillTemplate(tokenHeader.valueTemplate, { [spec.tokenHeader.variable]: cleanSecretValue(input.token) })
    const saved = (await deps.store.read<Record<string, string>>(cfg.id, SECRET_KIND.headers).catch(() => null)) ?? {}
    await deps.store.write(cfg.id, SECRET_KIND.headers, { ...saved, [tokenHeader.name]: value })
  }

  // 3. salvataggio e prova. M6.3: i server STDIO salvano le variabili
  // d'ambiente nello store cifrato (kind env, come le Impostazioni di ieri) e
  // la prova è il collegamento del box; gli HTTP salvano cfg.vars e seguono
  // la via del token o di OAuth.
  const tryTools = async (): Promise<ServerConnectResult> => {
    try {
      const tools = await deps.toolsOfServer(cfg.id)
      return { ok: true, tools: tools.map((t) => t.name) }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e), category: classifyMcpError(e) }
    }
  }
  const finishOk = async (r: ServerConnectResult): Promise<ServerConnectResult> => {
    markServerConnected(setSetting, getSetting, cfg.id)
    await fixTitleFromRegistry(cfg, deps)
    return r
  }
  if (cfg.transport === 'stdio') {
    const envValues: Record<string, string> = {}
    for (const f of spec.variables) {
      const raw = (input.vars ?? {})[f.name]
      if (raw?.trim()) envValues[f.name] = raw.trim()
    }
    if (Object.keys(envValues).length) {
      const savedEnv = (await deps.store.read<Record<string, string>>(cfg.id, SECRET_KIND.env).catch(() => null)) ?? {}
      await deps.store.write(cfg.id, SECRET_KIND.env, { ...savedEnv, ...envValues })
    }
    const savedNow = (await deps.store.read<Record<string, string>>(cfg.id, SECRET_KIND.env).catch(() => null)) ?? {}
    if (cfg.needsAuth?.kind === 'env' && cfg.needsAuth.keys.every((k) => (savedNow[k] ?? '').trim())) cfg.needsAuth = undefined
    deps.saveServers([...deps.listServers().filter((s) => s.id !== cfg.id), cfg])
    deps.onChange()
    const r = await tryTools()
    return r.ok ? finishOk(r) : { ...r, reason: classifyConnectError(r.error) }
  }
  // http: i valori non segreti in cfg.vars, il token come header risolto
  cfg.vars = vars
  const url = cfg.urlTemplate ? fillTemplate(cfg.urlTemplate, vars) : (cfg.url ?? '')
  const missingUrl = missingTemplateVars(url)
  const savedHeaders = (await deps.store.read<Record<string, string>>(cfg.id, SECRET_KIND.headers).catch(() => null)) ?? {}
  const missing = missingSetupKeys(cfg, savedHeaders)
  cfg.needsAuth = missingUrl.length || missing.requiredHeader
    ? { kind: 'setup', keys: [...missingUrl, ...(missing.requiredHeader ? [missing.requiredHeader] : [])] }
    : undefined
  if (cfg.urlTemplate && !missingUrl.length) cfg.url = url
  // il token appena salvato vale l'header: OAuth resta per chi non lo usa
  if (input.token !== undefined && input.token.trim() && tokenHeader) cfg.auth = { kind: 'headers' }
  else if (cfg.auth?.kind === undefined && !input.token) cfg.auth = { kind: 'oauth' }
  deps.saveServers([...deps.listServers().filter((s) => s.id !== cfg.id), cfg])
  deps.onChange()

  // 4. la prova: prima il collegamento diretto (header del token se c'è)
  let result = await tryTools()
  if (result.ok) return finishOk(result)
  // 5. OAuth col browser quando è la via del server e non c'è header attivo
  const hasHeader = Object.values(savedHeaders).some((v) => v.trim())
  if (cfg.auth?.kind === 'oauth' && !hasHeader) {
    if (!deps.hasUi()) return { ...result, reason: 'needs-window' }
    try {
      const authorize = deps.authorize ?? authorizeWithLoopback
      await authorize(url, (redirectUrl, stateFactory) =>
        createOAuthProvider(
          {
            serverId: cfg.id, redirectUrl, openExternal: deps.openExternal, store: deps.store, stateFactory,
            ...(deps.clientMetadataUrl?.() ?? '' ? { clientMetadataUrl: deps.clientMetadataUrl!() } : {})
          }
        )
      )
      result = await tryTools()
      if (result.ok) return finishOk(result)
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e), reason: 'oauth' }
    }
  }
  return { ...result, reason: classifyConnectError(result.error) }
}

/** Lo stato 'connected' del connettore: la riga della finestra App lo usa (M6.1). */
function markServerConnected(setSetting: (key: string, value: unknown) => void, getSetting: <T>(key: string, fallback: T) => T, id: string): void {
  const states = getSetting<Record<string, Record<string, unknown>>>('connectors.state', {})
  const cur = (states[id] ?? {}) as Record<string, unknown>
  setSetting('connectors.state', { ...states, [id]: { ...cur, status: 'connected', error: undefined } })
}

/**
 * M7: un cfg.name rimasto al nome TECNICO diventa il titolo del registro alla
 * prima connessione riuscita (il registro lo dà). R1: cambia SOLO il nome —
 * i NOMI degli strumenti non dipendono più da cfg.name (toolSlug congelato
 * all'installazione o dalla migrazione), quindi permessi per strumento,
 * disabledTools e riferimenti del bot sopravvivono alla rinomina intatti.
 * La cache del client si chiude lo stesso, ma per UN ALTRO motivo: la
 * DESCRIZIONE degli strumenti porta `[MCP:<nome>]` — senza chiusura il modello
 * leggerebbe il nome tecnico vecchio fino allo scadere della TTL (5 minuti).
 */
async function fixTitleFromRegistry(cfg: McpServerConfig, deps: InstallDeps): Promise<void> {
  if (cfg.source?.kind !== 'registry' || cfg.name !== cfg.source.name) return
  try {
    const entry = await deps.findRegistryEntry(cfg.source.name)
    if (!entry) return
    const title = registryTitle(entry)
    if (!title || title === cfg.name) return
    if (!deps.listServers().some((s) => s.id === cfg.id)) return
    // MAI mutare l'array vivo di listServers: una nuova lista (l'aliasing
    // svuoterebbe i server quando listServers restituisce il vivo)
    deps.saveServers(deps.listServers().map((s) => (s.id === cfg.id ? { ...s, name: title } : s)))
    const { disconnectServer } = await import('../../mcp')
    disconnectServer(cfg.id)
  } catch { /* il registro non risponde: il nome resta, si riproverà */ }
}

/** L'errore di connessione → codice umano per il modulo (puro). */
/**
 * K3 (fase conversione-chat): il CODICE del motivo di un errore
 * d'installazione, assegnato QUI, dove l'errore nasce — le famiglie di
 * testi che installMcpServer e installPlugin restituiscono. Il daemon lo
 * salva accanto al testo (meta.errorCode) e lo manda nella RPC; la card
 * mostra la frase del catalogo (ui-messages: proposta*) e il testo tecnico
 * inglese solo nei «Dettagli tecnici». Un testo che non appartiene a nessuna
 * famiglia restituisce null: la card dice «Non riuscito», mai un codice a
 * caso. Le famiglie si riconoscono dai testi di questo file: se un messaggio
 * cambia, cambia con lei la riga che lo riconosce (stesso file, una vicina
 * all'altra).
 */
export function installErrorCodeOf(error: string): string | null {
  const e = error.toLowerCase()
  if (e.startsWith('not installable here') || e.includes('not supported')) return UI.propostaNonInstallabile.id
  if (e.startsWith('registry entry not found') || e.startsWith('plugin not found')) return UI.propostaNonTrovata.id
  if (e.includes('download failed')) return UI.propostaDownloadFallito.id
  if (error === HOST_MODE_DISABLED) return UI.propostaHostSpenti.id
  if (error === NPM_SERVERS_EGRESS_REFUSED) return UI.propostaReteNonGarantita.id
  if (e.includes('sign-in with your account is needed')) return UI.propostaLoginNecessario.id
  if (e.includes('authorization failed')) return UI.propostaAutorizzazioneRifiutata.id
  if (e.includes('registered but does not start') || e.includes('registered but does not respond')) return UI.propostaNonParte.id
  if (e.includes('invalid paths or files') || e.startsWith('invalid')) return UI.propostaNonValido.id
  return null
}

export function classifyConnectError(error: string | undefined): 'unreachable' | 'unauthorized' | 'not-mcp' | undefined {
  const e = (error ?? '').toLowerCase()
  if (e.includes('401') || e.includes('unauthorized')) return 'unauthorized'
  if (e.includes('fetch failed') || e.includes('econnrefused') || e.includes('enotfound') || e.includes('could not connect') || e.includes('connection refused')) return 'unreachable'
  if (e.includes('-32600') || e.includes('json') || e.includes('mcp')) return 'not-mcp'
  return undefined
}
