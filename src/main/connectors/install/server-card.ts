// Installazione dei server e dei plugin — la card del server MCP che il bot propone in chat.
// install.ts riesporta i nomi pubblici di tutti i moduli.

// fase mcp-setup (M1): i template `{var}` dei remoti del registro (puri, condivisi col renderer)
import { urlVarIsRequired, type RegistryVarSpec } from '../../../shared/registry-vars'
// N1 (fase mcp-egress-sicurezza): la frase del rifiuto dei server npm quando
// il motore non garantisce il recinto (uscita di rete libera)
import { NPM_SERVERS_EGRESS_REFUSED } from '../../sandbox/box-egress'
import { registryEnvVars, registryRuntime, registrySiteUrl, registryTitle, registryTrust, registryIconDataUrl, type RemoteHeaderRuntime } from '../registry'
// E4 (fase mcp-env): il registro npm per i server npm: proposti dal bot
import { fetchNpmPackageInfo, type NpmPackageInfo } from '../npm-registry'
import type { McpServerCard, InstallDeps } from './types'
import { HOST_MODE_DISABLED_REASON, parseMcpServerId, serverIdFor } from './server-config'

/**
 * buildMcpServerCard (punto 2): la card "Aggiungi server MCP", TUTTA in
 * codice. pypi/oci/altro → NESSUNA card (l'errore torna al modello); stdio in
 * modalità host → card col bottone disattivato.
 * Fase mcp-setup (M2): il nome mostrato è il TITOLO del registro («Mattermost»),
 * non il nome tecnico — che resta piccolo e grigio solo nel dettaglio.
 * (M1): il remote porta `setup` (variabili dell'URL e accesso) così la card,
 * dopo «Aggiungi», diventa il MODULO di configurazione senza altre richieste.
 */
export async function buildMcpServerCard(
  id: string,
  reason: string,
  deps: InstallDeps,
  // E4 (fase mcp-env): le variabili richieste dal pacchetto npm e gli host
  // che potrà raggiungere dal box (dichiarati dal bot che propone)
  envSpec: Array<{ name: string; secret: boolean; description?: string }> = [],
  allowHosts: string[] = []
): Promise<{ ok: true; card: McpServerCard } | { ok: false; error: string }> {
  const parsed = parseMcpServerId(id)
  if ('error' in parsed) return { ok: false, error: parsed.error }
  // E4 (fase mcp-env): il pacchetto npm — versione FISSATA (se il bot non la
  // dà, il daemon risolve l'ultima stabile UNA volta), metadati dal registro,
  // fiducia «non verificato», gli host che potrà raggiungere e il modulo
  // delle variabili; si installa SOLO al clic dell'utente
  if (parsed.kind === 'npm') {
    // N1 (fase mcp-egress-sicurezza): con l'uscita di rete «direct» (Docker)
    // il recinto del proxy è un consiglio, non un muro — NESSUNA card, il
    // rifiuto in parole torna al bot (PRIMA di leggere il registro)
    if (!deps.npmEgressGuaranteed()) return { ok: false, error: NPM_SERVERS_EGRESS_REFUSED }
    let info: NpmPackageInfo
    try {
      info = await (deps.findNpmPackage ?? fetchNpmPackageInfo)(parsed.name, parsed.version)
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
    const pinned = `npm:${info.name}@${info.version}`
    return {
      ok: true,
      card: {
        type: 'mcp-server',
        id: pinned,
        name: info.name,
        technicalName: info.name,
        publisher: info.author ?? info.maintainers[0] ?? info.name,
        trust: 'unverified',
        trustKind: 'unverified',
        runtime: { kind: 'box-npm', command: 'npx', args: ['--yes', `${info.name}@${info.version}`] },
        allowHosts,
        npmMeta: {
          version: info.version,
          author: info.author,
          maintainers: info.maintainers,
          publishedAt: info.publishedAt,
          weeklyDownloads: info.weeklyDownloads
        },
        needs: { kind: 'env', vars: envSpec.map((v) => ({ name: v.name, required: true, ...(v.description ? { description: v.description } : {}) })) },
        thirdPartyWarning: true,
        ...(reason ? { reason } : {})
      }
    }
  }
  if (parsed.kind === 'url') {
    const host = new URL(parsed.url).host
    return {
      ok: true,
      card: {
        type: 'mcp-server', id, name: host, publisher: host,
        // fase 17c (C5): label inglese per il modello; la UI traduce da
        // trustKind (+ trustDetail)
        trust: 'unverified',
        trustKind: 'unverified',
        trustDetail: host,
        runtime: { kind: 'remote', host },
        needs: { kind: 'oauth' },
        thirdPartyWarning: true,
        ...(reason ? { reason } : {})
      }
    }
  }
  const entry = await deps.findRegistryEntry(parsed.name)
  if (!entry) return { ok: false, error: `registry entry not found: ${parsed.name} (find the exact id with search_connectors)` }
  const rt = registryRuntime(entry)
  if (rt === null) return { ok: false, error: 'not installable here: the entry exposes neither remotes nor npm packages' }
  if (rt.kind === 'not-installable') return { ok: false, error: `not installable here: type ${rt.registryType}` }
  const trust = registryTrust(entry.server.name)
  // A verified publisher domain does not certify the server. Keep trust in
  // the structured fields when the optional model rationale claims otherwise.
  const claimsCertification = /\b(?:certified|certificat[oaie](?!\s+(?:SSL|TLS|X\.509)\b)|certificazione|certification)\b/i.test(reason)
  const base = {
    type: 'mcp-server' as const,
    id: `registry:${entry.server.name}`,
    // fase mcp-setup (M2): nome umano dal title del registro; il nome tecnico
    // resta nell'id (e piccolo/grigio nel dettaglio del foglio)
    name: registryTitle(entry),
    technicalName: entry.server.name,
    publisher: entry.server.name.includes('/') ? entry.server.name.slice(0, entry.server.name.indexOf('/')) : undefined,
    trust: trust.label,
    trustKind: trust.kind === 'verified-domain' ? 'verified-domain' as const : trust.kind === 'github-account' ? 'github-account' as const : 'unverified' as const,
    ...(trust.kind === 'verified-domain' ? { trustDetail: trust.domain } : trust.kind === 'github-account' ? { trustDetail: trust.user } : {}),
    ...(registrySiteUrl(entry) ? { siteUrl: registrySiteUrl(entry)! } : {}),
    ...(registryIconDataUrl(entry) ? { logo: registryIconDataUrl(entry)! } : {}),
    ...(reason && !claimsCertification ? { reason } : {})
  }
  if (rt.kind === 'remote') {
    return {
      ok: true,
      card: {
        ...base,
        // l'id del server che l'installazione crea (la card lo usa per leggere
        // lo stato VERO alla riapertura, M4.4)
        serverId: serverIdFor({ kind: 'registry', name: entry.server.name }),
        runtime: { kind: 'remote', host: hostOfTemplate(rt.url) },
        needs: rt.auth === 'headers' && rt.secretHeader ? { kind: 'key', header: rt.secretHeader } : { kind: 'oauth' },
        ...(setupPayloadOf(rt) ? { setup: setupPayloadOf(rt)! } : {}),
        ...(trust.kind !== 'verified-domain' ? { thirdPartyWarning: true as const } : {})
      }
    }
  }
  // npm stdio: gira NEL BOX; in host il bottone è disattivato
  return {
    ok: true,
    card: {
      ...base,
      runtime: { kind: 'box-npm', command: 'npx', args: ['--yes', `${rt.identifier}@${rt.version}`] },
      needs: { kind: 'env', vars: registryEnvVars(entry) },
      ...(trust.kind !== 'verified-domain' ? { thirdPartyWarning: true as const } : {}),
      ...(deps.dockerMode() ? {} : { disabledReason: HOST_MODE_DISABLED_REASON })
    }
  }
}

/** L'host di un URL anche col segnaposto: `https://{host}/x` → `{host}` (puro). */
function hostOfTemplate(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url.replace(/^https?:\/\//, '').split('/')[0]!
  }
}

/** Il payload `setup` della card (M1/M3 + R6): le variabili dell'URL e l'accesso. */
function setupPayloadOf(rt: { urlTemplate?: string; urlVariables?: RegistryVarSpec[]; headers?: RemoteHeaderRuntime[]; auth?: 'oauth' | 'headers' }): {
  urlVariables: Array<{ name: string; description?: string; placeholder?: string; isRequired: boolean; isSecret: boolean; default?: string }>
  auth: 'oauth' | 'headers'
  urlTemplate?: string
  tokenHeader?: { name: string; valueTemplate: string; description?: string; variable: string; variableDescription?: string }
} | null {
  const urlVars = (rt.urlVariables ?? []).map((v) => ({
    name: v.name,
    ...(v.description ? { description: v.description } : {}),
    ...(v.placeholder ? { placeholder: v.placeholder } : {}),
    isRequired: urlVarIsRequired(v, rt.urlTemplate ?? ''),
    isSecret: v.isSecret === true,
    ...(v.default !== undefined && v.default !== '' ? { default: v.default } : {})
  }))
  // il campo del token: la prima variabile SEGRETA del primo header col template
  const tokenHeader = (() => {
    for (const h of rt.headers ?? []) {
      const secretVar = h.variables.find((v) => v.isSecret === true)
      if (secretVar) {
        return {
          name: h.name,
          valueTemplate: h.valueTemplate,
          ...(h.description ? { description: h.description } : {}),
          variable: secretVar.name,
          ...(secretVar.description ? { variableDescription: secretVar.description } : {})
        }
      }
    }
    return null
  })()
  const hasSetup = urlVars.some((v) => v.isRequired) || rt.auth === 'headers' || tokenHeader !== null
  if (!hasSetup && urlVars.length === 0) return null
  return {
    urlVariables: urlVars,
    auth: rt.auth ?? 'oauth',
    // R6: il renderer calcola il RUOLO di ogni variabile (host/url/testo) dal
    // template, non dal nome
    ...(rt.urlTemplate ? { urlTemplate: rt.urlTemplate } : {}),
    ...(tokenHeader ? { tokenHeader } : {})
  }
}
