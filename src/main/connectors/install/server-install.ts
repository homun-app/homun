// Installazione dei server e dei plugin — l'installazione di un server MCP (registro, npm, remoti).
// install.ts riesporta i nomi pubblici di tutti i moduli.

import { SECRET_KIND } from '../../../shared/types'
// fase mcp-setup (M1): i template `{var}` dei remoti del registro (puri, condivisi col renderer)
import { fillTemplate, missingTemplateVars } from '../../../shared/registry-vars'
import type { McpServerConfig } from '../../mcp'
// fase mcp-setup ritocchi (R1): il prefisso stabile degli strumenti
import { toolSlugKeeping } from '../../mcp/slug'
import { boxHomePath } from '../../sandbox/docker-argv'
// N1 (fase mcp-egress-sicurezza): la frase del rifiuto dei server npm quando
// il motore non garantisce il recinto (uscita di rete libera)
import { NPM_SERVERS_EGRESS_REFUSED } from '../../sandbox/box-egress'
import { createOAuthProvider, authorizeWithLoopback } from '../oauth-provider'
import { registryEnvVars, registryRuntime, registryTitle, registryTrust, type RegistryEntry } from '../registry'
// E4 (fase mcp-env): il registro npm per i server npm: proposti dal bot
import { fetchNpmPackageInfo, type NpmPackageInfo } from '../npm-registry'
import type { McpServerCard, InstallDeps } from './types'
import { HOST_MODE_DISABLED, parseMcpServerId, serverIdFor, serverSlotError, serverInstalledMessage, setupResultMessage, missingSetupKeys } from './server-config'

/** L2: registra una config — stesso id e stessa fonte = aggiornamento, fonte diversa = errore. */
function saveServerCfg(cfg: McpServerConfig, deps: InstallDeps): string | null {
  const err = serverSlotError(deps.listServers(), cfg)
  if (err) return err
  deps.saveServers([...deps.listServers().filter((s) => s.id !== cfg.id), cfg])
  return null
}

/**
 * Server id e config per una voce del registro. Fase mcp-setup: il NOME è il
 * titolo umano (M2) e il nome tecnico sta in `source.name` (l'id NON cambia:
 * è hash del nome tecnico). R1: `toolSlug` è il prefisso STABILE degli
 * strumenti, deciso qui (una volta) e mai più cambiato — il titolo può
 * arrivare dopo (fixTitleFromRegistry) senza toccare i nomi dei tool. M1: il
 * remote porta i TEMPLATE (url, header) e i valori non segreti in `vars`; i
 * segreti vanno solo nello store cifrato.
 */
function registryServerCfg(entry: RegistryEntry, agentId: string, existing: McpServerConfig[] = []): McpServerConfig {
  const rt = registryRuntime(entry)
  if (rt === null || rt.kind === 'not-installable') throw new Error('registry entry not installable')
  const trust = registryTrust(entry.server.name)
  const id = serverIdFor({ kind: 'registry', name: entry.server.name })
  const source = { kind: 'registry' as const, name: entry.server.name, ...(entry.server.version ? { version: entry.server.version } : {}) }
  // R1: lo slug del titolo (max 24, -2 se preso — contano i server installati);
  // una reinstallazione mantiene quello che ha già
  const toolSlug = toolSlugKeeping(existing, id, registryTitle(entry))
  if (rt.kind === 'remote') {
    // i default del registro entrano in vars già ora: una voce dichiarata
    // completa parte senza chiedere niente
    const vars: Record<string, string> = {}
    for (const v of rt.urlVariables ?? []) {
      if (v.default !== undefined && v.default !== '') vars[v.name] = v.default
    }
    const resolvedUrl = rt.urlTemplate ? fillTemplate(rt.urlTemplate, vars) : rt.url
    const hasHoles = missingTemplateVars(resolvedUrl).length > 0
    return {
      id,
      name: registryTitle(entry), transport: 'http', enabled: true,
      toolSlug,
      // senza buchi l'URL risolto; coi buchi solo il TEMPLATE (mai un URL con
      // le graffe: la connessione parte quando i valori ci sono)
      ...(hasHoles ? {} : { url: resolvedUrl }),
      ...(rt.urlTemplate ? { urlTemplate: rt.urlTemplate } : {}),
      ...(Object.keys(vars).length ? { vars } : {}),
      ...((rt.headers ?? []).length
        ? {
            headerTemplates: (rt.headers ?? []).map((h) => ({
              name: h.name,
              valueTemplate: h.valueTemplate,
              ...(h.isRequired !== undefined ? { isRequired: h.isRequired } : {}),
              ...(h.isSecret !== undefined ? { isSecret: h.isSecret } : {}),
              ...(h.description ? { description: h.description } : {}),
              ...(h.variables.length ? { variables: h.variables.map(({ name, description, isSecret }) => ({ name, ...(description ? { description } : {}), ...(isSecret !== undefined ? { isSecret } : {}) })) } : {})
            }))
          }
        : {}),
      auth: rt.auth === 'headers' ? { kind: 'headers' } : { kind: 'oauth' },
      enabledFor: [agentId],
      source,
      trustLabel: trust.label,
      trustKind: trust.kind
    }
  }
  const vars = registryEnvVars(entry)
  return {
    id,
    name: registryTitle(entry), transport: 'stdio', enabled: true,
    toolSlug,
    box: {
      workdir: boxHomePath(agentId),
      home: boxHomePath(agentId),
      command: 'npx',
      args: ['--yes', `${rt.identifier}@${rt.version}`],
      envKeys: vars.map((v) => v.name)
    },
    enabledFor: [agentId],
    source,
    trustLabel: trust.label,
    trustKind: trust.kind
  }
}

/**
 * installMcpServer (punto 2, su Aggiungi — codice del daemon, mai del
 * modello): regola 1 remoto senza header (OAuth al 401), regola 2 remoto con
 * header isSecret (needs_auth + modulo chiavi), regola 3 npm stdio (solo
 * docker, nel box, env dallo store cifrato).
 */
/** Gli host dichiarati dalla card npm (E4): vuoti = solo il registro, finché installa. */
function allowHostsOfCard(card: McpServerCard): string[] {
  const c = card as { allowHosts?: string[] }
  return Array.isArray(c.allowHosts) ? c.allowHosts.filter((h) => typeof h === 'string' && h.length > 0) : []
}

/**
 * E4 (fase mcp-env): la cfg del server npm — stdio NEL BOX (npx -y
 * <pacchetto>@<versione FISSATA>, la home del bot come workdir), le envKeys
 * dalle variabili della card, l'EGRESS con gli host dichiarati e la fiducia
 * «non verificato» (le regole dei connettori di oggi restano). La cache npm
 * vive nella cartella DEL SERVER (mcp-npm/<toolSlug>): il primo avvio
 * scarica dal registro, i successivi no.
 */
function npmServerCfg(
  info: NpmPackageInfo,
  card: McpServerCard,
  agentId: string,
  existing: McpServerConfig[],
  allowHosts: string[]
): McpServerConfig {
  const id = serverIdFor({ kind: 'npm', name: info.name, version: info.version })
  const vars = (card.needs.kind === 'env' ? card.needs.vars : []).map((v) => v.name)
  return {
    id,
    name: info.name,
    transport: 'stdio',
    enabled: true,
    toolSlug: toolSlugKeeping(existing, id, info.name),
    box: {
      workdir: boxHomePath(agentId),
      home: boxHomePath(agentId),
      command: 'npx',
      args: ['--yes', `${info.name}@${info.version}`],
      envKeys: vars
    },
    egress: { allowHosts },
    enabledFor: [agentId],
    source: { kind: 'npm', package: info.name, version: info.version, ...(allowHosts.length ? { allowHosts } : {}) },
    trustLabel: 'unverified',
    trustKind: 'unverified'
  }
}

export async function installMcpServer(
  card: McpServerCard,
  agentId: string,
  deps: InstallDeps
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const parsed = parseMcpServerId(card.id)
  if ('error' in parsed) return { ok: false, error: parsed.error }
  if (parsed.kind === 'url') {
    const id = serverIdFor({ kind: 'url', url: parsed.url })
    const cfg: McpServerConfig = {
      id,
      name: new URL(parsed.url).host, transport: 'http', url: parsed.url, enabled: true,
      toolSlug: toolSlugKeeping(deps.listServers(), id, new URL(parsed.url).host),
      auth: { kind: 'oauth' }, enabledFor: [agentId],
      source: { kind: 'registry', name: parsed.url },
      trustLabel: 'unverified',
      trustKind: 'unverified'
    }
    return finishRemoteInstall(cfg, deps)
  }
  // E4 (fase mcp-env): il pacchetto npm — NEL BOX con l'uscita limitata
  // agli host dichiarati, MAI sul Mac (niente ripiego silenzioso)
  if (parsed.kind === 'npm') {
    if (!deps.dockerMode()) return { ok: false, error: HOST_MODE_DISABLED }
    // N1 (fase mcp-egress-sicurezza): la card può essere nata col recinto e
    // il motore essere passato a Docker nel frattempo — l'installazione si
    // rifiuta in parole, NESSUN avvio possibile
    if (!deps.npmEgressGuaranteed()) return { ok: false, error: NPM_SERVERS_EGRESS_REFUSED }
    let info: NpmPackageInfo
    try {
      info = await (deps.findNpmPackage ?? fetchNpmPackageInfo)(parsed.name, parsed.version)
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
    const cfg = npmServerCfg(info, card, agentId, deps.listServers(), allowHostsOfCard(card))
    const slot = saveServerCfg(cfg, deps)
    if (slot) return { ok: false, error: slot }
    const saved = (await deps.store.read<Record<string, string>>(cfg.id, SECRET_KIND.env).catch(() => null)) ?? {}
    const missing = (cfg.box?.envKeys ?? []).filter((k) => !saved[k])
    if (missing.length) {
      cfg.needsAuth = { kind: 'env', keys: missing }
      deps.saveServers([...deps.listServers().filter((x) => x.id !== cfg.id), cfg])
      deps.onChange()
      return { ok: true, message: `${cfg.name} added: the user completes the setup in its card in the Plugins page (the variables ${missing.join(', ')}). Do not ask for variables in chat; wait for the system message.` }
    }
    deps.onChange()
    try {
      const tools = await deps.toolsOfServer(cfg.id)
      return { ok: true, message: serverInstalledMessage(cfg.name, tools) }
    } catch (e) {
      return { ok: false, error: `Server ${cfg.name} registered but does not start: ${e instanceof Error ? e.message : String(e)}` }
    }
  }
  const entry = await deps.findRegistryEntry(parsed.name)
  if (!entry) return { ok: false, error: `registry entry not found: ${parsed.name}` }
  const rt = registryRuntime(entry)
  if (rt === null || rt.kind === 'not-installable') {
    return { ok: false, error: rt?.kind === 'not-installable' ? `not installable here: ${rt.reason ?? `type ${rt.registryType}`}` : 'not installable here' }
  }
  const cfg = registryServerCfg(entry, agentId, deps.listServers())
  const slot = saveServerCfg(cfg, deps)
  if (slot) return { ok: false, error: slot }
  if (rt.kind === 'box-npm') {
    if (!deps.dockerMode()) return { ok: false, error: HOST_MODE_DISABLED }
    // le env obbligatorie chiedono il valore PRIMA del primo avvio; le
    // facoltative passano solo se l'utente le ha compilate
    const saved = (await deps.store.read<Record<string, string>>(cfg.id, SECRET_KIND.env)) ?? {}
    const missing = registryEnvVars(entry).filter((v) => v.required && !saved[v.name]).map((v) => v.name)
    if (missing.length) {
      cfg.needsAuth = { kind: 'env', keys: missing }
      deps.onChange()
      return { ok: true, message: `${cfg.name} added: the user completes the setup in its card in the Plugins page (the variables ${missing.join(', ')}). Do not ask for variables in chat; wait for the system message.` }
    }
    deps.onChange()
    try {
      const tools = await deps.toolsOfServer(cfg.id)
      return { ok: true, message: serverInstalledMessage(cfg.name, tools) }
    } catch (e) {
      return { ok: false, error: `Server ${cfg.name} registered but does not start: ${e instanceof Error ? e.message : String(e)}` }
    }
  }
  // remoto (M1): se manca l'indirizzo o il token OBBLIGATORIO, la card diventa
  // il modulo e il bot lo sa dal result (M5.1) — niente «enters it in Settings»
  const savedHeaders = (await deps.store.read<Record<string, string>>(cfg.id, SECRET_KIND.headers)) ?? {}
  const missing = missingSetupKeys(cfg, savedHeaders)
  if (missing.urlVars.length || missing.requiredHeader) {
    cfg.needsAuth = { kind: 'setup', keys: [...missing.urlVars, ...(missing.requiredHeader ? [missing.requiredHeader] : [])] }
    deps.saveServers([...deps.listServers().filter((s) => s.id !== cfg.id), cfg])
    deps.onChange()
    const what = missing.urlVars.length
      ? 'server address, then sign-in'
      : `access token ${missing.requiredHeader ?? ''}`.trim()
    return { ok: true, message: setupResultMessage(cfg.name, what) }
  }
  // OAuth di default (M1.2): gli header facoltativi sono l'ALTERNATIVA del
  // modulo (token sotto «Avanzate»), non più la via obbligatoria di isSecret
  if (rt.auth === 'headers' && rt.secretHeader) {
    deps.saveServers([...deps.listServers().filter((s) => s.id !== cfg.id), cfg])
    deps.onChange()
    try {
      const tools = await deps.toolsOfServer(cfg.id)
      return { ok: true, message: serverInstalledMessage(cfg.name, tools) }
    } catch (e) {
      // P7 (fase uso-permessi): aggiunta fallita = server SPENTO
      disableFailedServer(cfg, deps)
      return { ok: false, error: `Server ${cfg.name} registered but does not respond: ${e instanceof Error ? e.message : String(e)}` }
    }
  }
  return finishRemoteInstall(cfg, deps)
}

/**
 * P7 (fase uso-permessi): un'aggiunta FALLITA non lascia il server ABILITATO
 * — il caso Competitoor diceva «NOT added: authorization failed» ma il server
 * restava in mcp.servers e acceso. Resta registrato ma SPENTO, da
 * riconfigurare (lo riaccende l'utente dalla finestra «Server MCP»).
 */
function disableFailedServer(cfg: McpServerConfig, deps: InstallDeps): void {
  // copia: listServers può restituire lo STESSO array che saveServers svuota
  const all = [...deps.listServers()]
  const i = all.findIndex((s) => s.id === cfg.id)
  if (i !== -1 && all[i]!.enabled) {
    // V4 (fase stato-vivo): lo spegnimento scrive il MOTIVO — la UI può dire
    // «spento da Homun» e offrire Riaccendi, e la riparazione non lo tocca
    all[i] = { ...all[i]!, enabled: false, disabledReason: 'add-failed' as const }
    deps.saveServers(all)
    deps.onChange()
  }
}

/** Regola 1: remoto senza header — connessione; su 401 il flusso OAuth (fase 5 + punto 6). */
async function finishRemoteInstall(cfg: McpServerConfig, deps: InstallDeps): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  deps.saveServers([...deps.listServers().filter((s) => s.id !== cfg.id), cfg])
  deps.onChange()
  try {
    const tools = await deps.toolsOfServer(cfg.id)
    return { ok: true, message: serverInstalledMessage(cfg.name, tools) }
  } catch {
    // 401 o connessione rifiutata: flusso OAuth col loopback e iss verificato
    if (!deps.hasUi()) {
      // P7: anche questo esito fallito lascia il server SPENTO (si riaccende
      // quando l'utente completa l'accesso dalla finestra «Server MCP»)
      disableFailedServer(cfg, deps)
      return { ok: false, error: `Server ${cfg.name} registered: sign-in with your account is needed (OAuth). Open the Homun window and restart the connection from the server's card in the Plugins page.` }
    }
    try {
      const authorize = deps.authorize ?? authorizeWithLoopback
      await authorize(cfg.url!, (redirectUrl, stateFactory) =>
        createOAuthProvider(
          {
            serverId: cfg.id, redirectUrl, openExternal: deps.openExternal, store: deps.store, stateFactory,
            ...(deps.clientMetadataUrl?.() ?? '' ? { clientMetadataUrl: deps.clientMetadataUrl!() } : {})
          }
        )
      )
      const tools = await deps.toolsOfServer(cfg.id)
      return { ok: true, message: serverInstalledMessage(cfg.name, tools) }
    } catch (e) {
      // P7: l'autorizzazione fallita NON lascia il server acceso
      disableFailedServer(cfg, deps)
      return { ok: false, error: `Server ${cfg.name}: authorization failed (${e instanceof Error ? e.message : String(e)})` }
    }
  }
}
