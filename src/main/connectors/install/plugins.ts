// Installazione dei server e dei plugin — i plugin del marketplace: proposta, installazione, rimozione, skill.
// install.ts riesporta i nomi pubblici di tutti i moduli.

import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { join } from 'node:path'
import { SECRET_KIND } from '../../../shared/types'
import type { McpServerConfig } from '../../mcp'
// fase mcp-setup ritocchi (R1): il prefisso stabile degli strumenti
import { toolSlugKeeping } from '../../mcp/slug'
import { boxHomePath, dockerRmDirArgv } from '../../sandbox/docker-argv'
import { argvPlaceholdersOf, inspectPlugin, sourceSupported, stagePlugin, substitutePluginRoot, substituteUserConfig, userConfigKeysOf, type MarketplacePlugin, type PluginMcpServer } from '../marketplace'
// fase 17c (C3/C5): errori RPC nel catalogo UI; label di fiducia come codici
import { uiText } from '../../ui-language'
import { UI } from '../../../shared/ui-messages'
import { marketplaceTrustLabel } from '../search'
import type { PluginCard, InstallDeps, InstalledPlugin, PendingPlugin } from './types'
import { serverIdFor } from './server-config'

export const PLUGINS_SETTING = 'connectors.plugins'

export function installedPlugins(deps: { getSetting<T>(key: string, fallback: T): T }): InstalledPlugin[] {
  return deps.getSetting<InstalledPlugin[]>(PLUGINS_SETTING, [])
}

const pendingPlugins = new Map<string, PendingPlugin>()

// Bind the reviewed contents to the full revision and exact source, including
// the subdirectory. Do not copy catalog configuration into the transcript.
function reviewRef(card: PluginCard, pending: PendingPlugin): string {
  const { registration: reg, plugin, sha } = pending
  const fields = [reg.name, reg.source, reg.kind, reg.official, reg.addedAt, plugin.name, plugin.source, sha,
    card.id, card.name, card.marketplace, card.official, card.repoUrl, card.skills, card.servers, card.settings, card.ignored]
  return createHash('sha256').update(JSON.stringify(fields)).digest('hex')
}

/** L7: una proposta non decisa si tiene al massimo 30 minuti, poi lo staging si cancella. */
export const PENDING_PLUGIN_TTL_MS = 30 * 60_000

/** Cancella lo staging di una proposta (radice + cloni del marketplace). */
function dropStaging(root: string, extraDirs: string[]): void {
  rmSync(root, { recursive: true, force: true })
  for (const d of extraDirs) rmSync(d, { recursive: true, force: true })
}

/** L7: le proposte più vecchie del TTL si cancellano (chiamata a ogni nuova card). */
function sweepPendingPlugins(now: number): void {
  for (const [id, p] of pendingPlugins) {
    if (now - p.createdAt > PENDING_PLUGIN_TTL_MS) {
      dropStaging(p.stagingRoot, p.extraDirs)
      pendingPlugins.delete(id)
    }
  }
}

/** L7: il "No" sulla card del plugin cancella lo staging e la proposta. */
export function discardPluginProposal(id: string): void {
  const p = pendingPlugins.get(id)
  if (!p) return
  dropStaging(p.stagingRoot, p.extraDirs)
  pendingPlugins.delete(id)
}

/**
 * M4: il path del plugin installato nel box: `/plugins/<mp>/<nome>/<sha12>`
 * dentro il volume DEDICATO `sandbot-plugins`, montato in SOLA LETTURA dal
 * kernel (`-v sandbot-plugins:/plugins:ro`). Non è più `/box/plugins/…`: il
 * volume /box è del bot (uid 1000) e il bot potrebbe rimpiazzare il codice
 * dei server stdio di terzi; qui il kernel nega la scrittura.
 */
export function pluginBoxDir(marketplace: string, name: string, sha12: string): string {
  const clean = (s: string): string => s.replace(/[^A-Za-z0-9._-]+/g, '-')
  return `/plugins/${clean(marketplace)}/${clean(name)}/${sha12}`
}

/**
 * buildPluginCard (punto 4): PRIMA della card il daemon scarica il plugin in
 * STAGING e lo ispeziona, per mostrare cosa contiene DAVVERO. Sorgenti
 * npm/archive/command → NESSUNA card. Lo staging resta in attesa del click.
 */
/** Il flag di test della verifica d'integrazione: repo git locali su file:// (in produzione MAI). */
const testCloneDeps = (): { allowFileUrlsForTests?: boolean } =>
  process.env.SANDBOT_TEST_ALLOW_FILE_URLS === '1' ? { allowFileUrlsForTests: true } : {}

export async function buildPluginCard(
  id: string,
  reason: string,
  deps: InstallDeps,
  cloneDeps: { allowFileUrlsForTests?: boolean; mkdtemp?: (prefix: string) => string } = testCloneDeps()
): Promise<{ ok: true; card: PluginCard } | { ok: false; error: string }> {
  const found = await deps.marketplaces.findPlugin(id)
  if (!found) return { ok: false, error: `plugin not found: ${id} (find the exact id with search_connectors)` }
  const { plugin } = found
  if (!sourceSupported(plugin.source)) {
    return { ok: false, error: `source ${plugin.source.kind} not supported` }
  }
  // L7: le proposte vecchie non decise non tengono lo staging per sempre
  sweepPendingPlugins((deps.now ?? Date.now)())
  const marketplaceName = (await marketplaceOf(deps, id)) ?? ''
  let cloneDir = deps.marketplaces.cloneOf(found.reg.source)
  const extraDirs: string[] = []
  // il clone del CATALOGO è sparsO (solo .claude-plugin/): una sorgente
  // RELATIVA vive nell'albero intero del marketplace — clone depth 1 con le
  // STESSE regole sicure (hook off, no submoduli, tetti, https only)
  if (plugin.source.kind === 'relative') {
    const url = found.reg.kind === 'github' ? githubRepoUrlOf(found.reg.source) : found.reg.source
    const full = await stagePlugin({ kind: 'url', url }, null, cloneDeps)
    if (full.ok) {
      cloneDir = full.dir
      extraDirs.push(full.dir)
    }
  }
  const staged = await stagePlugin(plugin.source, cloneDir, cloneDeps)
  if (!staged.ok) {
    for (const dir of extraDirs) rmSync(dir, { recursive: true, force: true })
    return { ok: false, error: `plugin download failed: ${staged.error}` }
  }
  const inspection = inspectPlugin(staged.dir)
  if (inspection.errors.length) {
    dropStaging(staged.root, extraDirs)
    return { ok: false, error: `the plugin contains invalid paths or files: ${inspection.errors[0]}` }
  }
  // L7: una NUOVA proposta dello stesso plugin sostituisce la vecchia: lo
  // staging della vecchia si cancella subito (niente orfani in $TMPDIR)
  const previous = pendingPlugins.get(id)
  if (previous) dropStaging(previous.stagingRoot, previous.extraDirs)
  const pending: PendingPlugin = {
    registration: { ...found.reg },
    reviewRef: '',
    plugin,
    marketplaceName,
    marketplaceSource: found.reg.source,
    staging: staged.dir,
    stagingRoot: staged.root,
    extraDirs,
    sha: staged.sha,
    sha12: staged.sha12,
    inspection,
    createdAt: (deps.now ?? Date.now)()
  }
  // M3: le impostazioni della card sono il userConfig del MANIFEST più le
  // chiavi OBBLIGATORIE usate dai server (${user_config.K} e ${VAR} senza
  // default) che il manifest non dichiara: github usa
  // ${GITHUB_PERSONAL_ACCESS_TOKEN} senza dichiararlo da nessuna parte
  const declared = new Set(inspection.userConfig.map((f) => f.key))
  const serverKeys = [...new Set(inspection.mcpServers.flatMap((s) => userConfigKeysOf(s)))]
    .filter((k) => !declared.has(k))
  const card: PluginCard = {
    type: 'plugin',
    id,
    name: inspection.name ?? plugin.name,
    marketplace: marketplaceName,
    // fase 17c (C5): codice + label inglese per il modello; la UI traduce da official
    trust: marketplaceTrustLabel(found.reg.official),
    official: found.reg.official,
    ...(repoUrlOf(plugin) ? { repoUrl: repoUrlOf(plugin)! } : {}),
    sha12: staged.sha12,
    skills: inspection.skills.map((s) => s.name),
    servers: inspection.mcpServers.map((s) => serverRuntimeInfo(s)),
    settings: [
      ...inspection.userConfig.map((f) => ({ key: f.key, ...(f.description ? { description: f.description } : {}), ...(f.sensitive ? { sensitive: true } : {}) })),
      ...serverKeys.map((key) => ({ key }))
    ],
    ignored: inspection.ignored,
    ...(reason ? { reason } : {})
  }
  pending.reviewRef = reviewRef(card, pending)
  card.reviewRef = pending.reviewRef
  pendingPlugins.set(id, pending)
  return { ok: true, card }
}

/** L'URL github di una sorgente marketplace (owner/repo o url diretta). */
function githubRepoUrlOf(source: string): string {
  return /^[\w.-]+\/[\w.-]+$/.test(source) ? `https://github.com/${source}.git` : source
}

/** Il nome del marketplace di un id plugin:<nome>@<marketplace>. */
async function marketplaceOf(deps: InstallDeps, id: string): Promise<string | null> {
  const rest = id.startsWith('plugin:') ? id.slice('plugin:'.length) : id
  const at = rest.lastIndexOf('@')
  if (at <= 0) return null
  return rest.slice(at + 1)
}

function repoUrlOf(plugin: MarketplacePlugin): string | null {
  const s = plugin.source
  if (s.kind === 'github') return `https://github.com/${s.repo.replace(/^github:/, '').replace(/\.git$/, '')}`
  if (s.kind === 'url' || s.kind === 'git-subdir') return s.url
  return null
}

/**
 * M3: il server con `${VAR}` in command/args non si registra: il motivo in
 * card. Fase 17c (C5): CODICE + dettaglio — il label lo traduce la UI.
 */
function serverRuntimeInfo(s: PluginMcpServer): { name: string; runtimeKind: 'unsupported' | 'remote' | 'box'; runtimeDetail: string } {
  const argvVars = argvPlaceholdersOf(s)
  if (argvVars.length) return { name: s.name, runtimeKind: 'unsupported', runtimeDetail: argvVars[0]! }
  if (s.url) return { name: s.name, runtimeKind: 'remote', runtimeDetail: new URL(s.url).host }
  return { name: s.name, runtimeKind: 'box', runtimeDetail: [s.command, ...(s.args ?? [])].slice(0, 3).join(' ') }
}

/**
 * installPlugin (su Installa — codice del daemon): lo staging si sposta in
 * <dataDir>/plugins/<marketplace>/<nome>/<sha12>/ e (in docker) si copia nel
 * box in SOLA LETTURA; i server MCP si registrano (http come punto 2, stdio
 * nel box); il plugin è abilitato per il bot che l'ha proposto.
 * L6: lo sha che si installa è QUELLO approvato nella card. L5: la copia nel
 * box è una sequenza controllata (container → mkdir → cp → chmod) e un passo
 * fallito blocca l'installazione — tranne i plugin di sole skill, per i quali
 * la copia nel box non serve.
 * Fase skill · Sfoglia (B3): opts.enabledFor arriva dalla FINESTRA («Tutti i
 * bot» o un elenco di bot) invece che dal bot della card — il percorso dello
 * staging e il controllo L6 sullo sha NON cambiano.
 */
export async function installPlugin(
  card: PluginCard,
  agentId: string,
  deps: InstallDeps,
  setSetting: (key: string, value: unknown) => void,
  getSetting: <T>(key: string, fallback: T) => T,
  cloneDeps: { allowFileUrlsForTests?: boolean; mkdtemp?: (prefix: string) => string } = testCloneDeps(),
  opts: { enabledFor?: string[] } = {}
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const enabledFor = opts.enabledFor ?? [agentId]
  let pending = pendingPlugins.get(card.id)
  if (!pending) {
    // daemon riavviato (o proposta vecchia): si ri-scarica lo stesso plugin
    const rebuilt = await buildPluginCard(card.id, '', deps, cloneDeps)
    if (!rebuilt.ok) return { ok: false, error: `plugin re-download failed: ${rebuilt.error}` }
    pending = pendingPlugins.get(card.id)
    if (!pending) return { ok: false, error: 'plugin proposal unavailable: ask for a new proposal' }
  }
  // L6: l'utente ha approvato la card con QUESTO sha12; se il marketplace nel
  // frattempo è andato avanti, niente installazione silenziosa di altro codice
  if (pending.sha12 !== card.sha12) {
    const error = `the plugin changed after the proposal (was ${card.sha12}, now ${pending.sha12}): ask for a new proposal`
    dropStaging(pending.stagingRoot, pending.extraDirs)
    pendingPlugins.delete(card.id)
    return { ok: false, error }
  }
  const registration = pending.registration
  if (!deps.marketplaces.list().some(reg => isDeepStrictEqual(reg, registration)) ||
      card.reviewRef !== pending.reviewRef || reviewRef(card, pending) !== pending.reviewRef) {
    discardPluginProposal(card.id)
    return { ok: false, error: 'plugin source or preview changed: ask for a new proposal' }
  }
  const dest = join(deps.dataDir(), 'plugins', pending.marketplaceName, pending.plugin.name, pending.sha12)
  mkdirSync(dest, { recursive: true })
  // .git NON si copia: i pack file sono read-only e nel plugin installato non serve
  cpSync(pending.staging, dest, { recursive: true, filter: (src) => !src.includes('/.git') })
  dropStaging(pending.stagingRoot, pending.extraDirs)
  pendingPlugins.delete(card.id)

  const cleanupDest = (): void => rmSync(dest, { recursive: true, force: true })
  const abort = (error: string): { ok: false; error: string } => {
    // L5: tutto com'era — nessun server registrato, cartella sul Mac rimossa
    cleanupDest()
    return { ok: false, error }
  }

  // M4: copia nel volume DEDICATO sandbot-plugins (montato /plugins:ro nel
  // box dal KERNEL) con one-shot ROOT, stesso schema di init e migrate: il
  // volume /box è del bot (uid 1000) e chmod/chown come 1000 su file del Mac
  // (501:20) falliscono — e comunque il bot potrebbe rimpiazzare il codice
  // dei server stdio di terzi. Sequenza: create dell'usa-e-getta col volume
  // rw, mkdir del padre (docker cp NON crea le cartelle intermedie), cp,
  // chown/chmod come root, rm dell'usa-e-getta SEMPRE; OGNI passo controllato
  const boxDir = pluginBoxDir(pending.marketplaceName, pending.plugin.name, pending.sha12)
  let boxCopied = false
  let boxNote = ''
  if (deps.dockerMode() && deps.runDocker) {
    const run = deps.runDocker
    const {
      dockerPluginCopyCreateArgv, dockerPluginsMkdirArgv, dockerPluginCpArgv, dockerPluginsChownArgv,
      dockerPluginsChmodArgv, dockerPluginsRmHelperArgv, dockerPluginsVolumeCreateArgv
    } = await import('../../sandbox/docker-argv')
    const { boxImage } = await import('../../sandbox')
    // the folder is in the container: a Linux path on every system
    const { dirname } = (await import('node:path')).posix
    const image = boxImage()
    const helper = `sandbot-plugin-copy-${randomUUID().slice(0, 8)}`
    const parent = dirname(boxDir)
    try {
      const vc = await run(dockerPluginsVolumeCreateArgv())
      if (vc.code !== 0) throw new Error(`creation of the plugins volume failed: ${vc.stderr.trim().slice(0, 160)}`)
      const create = await run(dockerPluginCopyCreateArgv(helper, image))
      if (create.code !== 0) throw new Error(`creation of the copy container failed: ${create.stderr.trim().slice(0, 160)}`)
      try {
        const mkdir = await run(dockerPluginsMkdirArgv(image, parent))
        if (mkdir.code !== 0) throw new Error(`creation of the folder ${parent} in the plugins volume failed: ${mkdir.stderr.trim().slice(0, 160)}`)
        const cp = await run(dockerPluginCpArgv(dest, helper, boxDir))
        if (cp.code !== 0) throw new Error(`copy of the plugin into the plugins volume failed: ${cp.stderr.trim().slice(0, 160)}`)
        const chown = await run(dockerPluginsChownArgv(image, boxDir))
        if (chown.code !== 0) throw new Error(`chown of the plugin in the plugins volume failed: ${chown.stderr.trim().slice(0, 160)}`)
        const chmod = await run(dockerPluginsChmodArgv(image, boxDir))
        if (chmod.code !== 0) throw new Error(`making the plugin read-only in the plugins volume failed: ${chmod.stderr.trim().slice(0, 160)}`)
        boxCopied = true
      } finally {
        // M4: l'usa-e-getta si rimuove SEMPRE, anche dopo un errore a metà;
        // la copia parziale della cartella del plugin si butta via (best-effort)
        await run(dockerPluginsRmHelperArgv(helper))
        if (!boxCopied) await run(dockerRmDirArgv(boxDir, image))
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      const hasStdio = pending.inspection.mcpServers.some((s) => !s.url && !argvPlaceholdersOf(s).length)
      if (!hasStdio) {
        // eccezione L5/M4.6: senza server stdio la copia nel volume non serve
        // al funzionamento (le skill si leggono dalla dir dati sul Mac)
        boxNote = `copy into the box failed (${msg.slice(0, 120)}): skills-only plugin, it stays installed`
      } else {
        return abort(msg)
      }
    }
  }

  // i server MCP del plugin: http come il punto 2; stdio nel box con
  // ${CLAUDE_PLUGIN_ROOT} = il path del box e ${user_config.KEY}/${VAR} risolti
  // SOLO in env/headers/url al momento della connessione (dallo store cifrato).
  // L1: la config conserva la DICHIARAZIONE (pluginSpec, template pubblici).
  // M3: un ${VAR} in command/args finirebbe in argv (regola dei segreti): il
  // server NON si registra e il messaggio lo dice.
  const serverIds: string[] = []
  const settingsKeys: string[] = []
  const needsConnectorAuth: string[] = []
  const notRegistered: Array<{ name: string; vars: string[] }> = []
  for (const s of pending.inspection.mcpServers) {
    const argvVars = argvPlaceholdersOf(s)
    if (argvVars.length) {
      notRegistered.push({ name: s.name, vars: argvVars })
      continue
    }
    const serverId = serverIdFor({ kind: 'plugin', marketplace: pending.marketplaceName, plugin: pending.plugin.name, server: s.name })
    const uck = userConfigKeysOf(s)
    const values = (await deps.store.read<Record<string, string>>(serverId, SECRET_KIND.userConfig)) ?? {}
    const missingKeys = uck.filter((k) => !Object.hasOwn(values, k))
    settingsKeys.push(...missingKeys)
    const source = { kind: 'plugin' as const, plugin: pending.plugin.name, marketplace: pending.marketplaceName, sha: pending.sha12 }
    if (s.url) {
      const cfg: McpServerConfig = {
        id: serverId, name: s.name, transport: 'http', url: s.url, enabled: true,
        toolSlug: toolSlugKeeping(deps.listServers(), serverId, s.name),
        auth: { kind: 'oauth' }, enabledFor,
        source,
        pluginSpec: {
          url: s.url,
          ...(s.headers && Object.keys(s.headers).length ? { headers: s.headers } : {})
        }
      }
      if (s.headers && Object.keys(s.headers).length) cfg.auth = { kind: 'headers' }
      if (missingKeys.length) cfg.needsAuth = { kind: 'settings', keys: missingKeys }
      deps.saveServers([...deps.listServers().filter((x) => x.id !== serverId), cfg])
      serverIds.push(serverId)
      // M2: server http OAuth senza token salvati → stato connettore needs_auth
      // (lo vedono la scheda Installati e skippedByConnectorState). Il browser
      // NON si apre qui: un plugin può avere più server, l'autorizzazione si
      // dà su richiesta dal bottone Connetti della scheda Installati.
      if (cfg.auth?.kind === 'oauth' && !(await deps.store.read(serverId, 'oauth.tokens'))) {
        needsConnectorAuth.push(serverId)
      }
    } else if (s.command) {
      const cfg: McpServerConfig = {
        id: serverId, name: s.name, transport: 'stdio', enabled: true,
        toolSlug: toolSlugKeeping(deps.listServers(), serverId, s.name),
        box: {
          workdir: boxDir,
          home: boxHomePath(agentId),
          command: substitutePluginRoot(s.command, boxDir),
          args: (s.args ?? []).map((a) => substitutePluginRoot(a, boxDir)),
          envKeys: Object.keys(s.env ?? {})
        },
        enabledFor,
        source,
        pluginSpec: {
          ...(s.env && Object.keys(s.env).length ? { env: s.env } : {})
        }
      }
      if (missingKeys.length) cfg.needsAuth = { kind: 'settings', keys: missingKeys }
      deps.saveServers([...deps.listServers().filter((x) => x.id !== serverId), cfg])
      serverIds.push(serverId)
    }
  }
  if (needsConnectorAuth.length) {
    const states = getSetting<Record<string, Record<string, unknown>>>('connectors.state', {})
    for (const id of needsConnectorAuth) {
      // fase 17c (C3): stato mostrato dalla scheda Installati — catalogo UI
      states[id] = { ...(states[id] ?? {}), status: 'needs_auth', error: uiText(UI.connNeedsAuthSettings) }
    }
    setSetting('connectors.state', states)
  }

  const record: InstalledPlugin = {
    name: pending.plugin.name,
    marketplace: pending.marketplaceName,
    marketplaceSource: pending.marketplaceSource,
    sha: pending.sha,
    sha12: pending.sha12,
    dir: join('plugins', pending.marketplaceName, pending.plugin.name, pending.sha12),
    ...(deps.dockerMode() && boxCopied ? { boxDir } : {}),
    skills: pending.inspection.skills,
    servers: serverIds,
    enabledFor,
    installedAt: (deps.now ?? Date.now)()
  }
  setSetting(PLUGINS_SETTING, [...installedPlugins({ getSetting }).filter((p) => !(p.name === record.name && p.marketplace === record.marketplace)), record])
  deps.onChange()
  const parts = [
    `${pending.inspection.skills.length} skill`,
    `${serverIds.length} server${serverIds.length ? ` (${serverIds.map((id) => deps.listServers().find((x) => x.id === id)?.name ?? id).join(', ')})` : ''}`
  ]
  if (settingsKeys.length) parts.push(`to configure: ${settingsKeys.join(', ')} (Settings)`)
  if (needsConnectorAuth.length) {
    const names = needsConnectorAuth.map((id) => deps.listServers().find((x) => x.id === id)?.name ?? id).join(', ')
    parts.push(`to authorize: ${names} (Settings → Installed → Connect)`)
  }
  if (notRegistered.length) parts.push(`servers not installed (value in argv): ${notRegistered.map((s) => `${s.name} (${s.vars.join(', ')})`).join(', ')}`)
  if (boxNote) parts.push(boxNote)
  return { ok: true, message: `Plugin ${record.name} installed: ${parts.join(', ')}` }
}

/** Disinstallazione (solo dalle Impostazioni): cartelle (Mac e volume dei plugin), server, skill. I dati dell'utente NON si toccano. */
export async function uninstallPlugin(
  record: InstalledPlugin,
  deps: InstallDeps,
  setSetting: (key: string, value: unknown) => void,
  getSetting: <T>(key: string, fallback: T) => T
): Promise<void> {
  const dir = join(deps.dataDir(), record.dir)
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true })
  if (record.boxDir && deps.dockerMode() && deps.runDocker) {
    // argv PURO sul path esatto della NOSTRA copia (mai volumi interi, mai
    // dati utente). M4: i path NUOVI (/plugins/…) passano dal one-shot ROOT
    // sul volume dei plugin; i VECCHI (/box/plugins/…) dall'exec nel box rw
    // — la disinstallazione non si rompe coi record di prima della correzione
    const { boxImage } = await import('../../sandbox')
    await deps.runDocker(dockerRmDirArgv(record.boxDir, boxImage()))
  }
  deps.saveServers(deps.listServers().filter((s) => !record.servers.includes(s.id)))
  setSetting(PLUGINS_SETTING, installedPlugins({ getSetting }).filter((p) => !(p.name === record.name && p.marketplace === record.marketplace)))
  // L2: i segreti seguono il server — uno removeAll per OGNI id registrato
  // (il vecchio `plugin-<nome>` non era l'id di nessun server e non cancellava nulla)
  for (const id of record.servers) await deps.store.removeAll(id).catch(() => undefined)
  deps.onChange()
}

/** Le skill di un plugin installato per il prompt e il tool skill (lettura). */
export function pluginSkillBody(record: InstalledPlugin, dataDir: string, skillName: string): string | null {
  const rel = record.skills.find((s) => s.name === skillName)?.dir
  if (!rel) return null
  try {
    return readFileSync(join(dataDir, record.dir, rel, 'SKILL.md'), 'utf8')
  } catch {
    return null
  }
}

/** La sostituzione di ${user_config.KEY} in env/headers/url DI UN SERVER PLUGIN al momento della connessione (puro). */
export function resolvePluginServerPlaceholders(
  server: PluginMcpServer,
  values: Record<string, string>,
  boxPath: string
): { url?: string; headers?: Record<string, string>; env?: Record<string, string> } {
  const out: { url?: string; headers?: Record<string, string>; env?: Record<string, string> } = {}
  if (server.url) out.url = substituteUserConfig(server.url, values)
  if (server.headers) {
    const h: Record<string, string> = {}
    for (const [k, v] of Object.entries(server.headers)) h[k] = substituteUserConfig(v, values)
    out.headers = h
  }
  if (server.env) {
    const e: Record<string, string> = {}
    for (const [k, v] of Object.entries(server.env)) e[k] = substitutePluginRoot(substituteUserConfig(v, values), boxPath)
    out.env = e
  }
  return out
}

/**
 * L1+M3: i placeholder rimasti dopo la sostituzione (valore mai salvato e
 * senza default): `${user_config.KEY}` e `${VAR}`. Un placeholder senza
 * valore lascia needsAuth e il server NON parte: niente stringhe vuote
 * silenziose (puro).
 */
export function unresolvedUserConfigKeys(resolved: { url?: string; headers?: Record<string, string>; env?: Record<string, string> }): string[] {
  const keys = new Set<string>()
  const scan = (s: string): void => {
    for (const m of s.matchAll(/\$\{([A-Za-z0-9_.-]+)(?::-[^}]*)?\}/g)) {
      const key = (m[1] ?? '').replace(/^user_config\./, '')
      if (key && key !== 'CLAUDE_PLUGIN_ROOT') keys.add(key)
    }
  }
  if (resolved.url) scan(resolved.url)
  for (const v of Object.values(resolved.headers ?? {})) scan(v)
  for (const v of Object.values(resolved.env ?? {})) scan(v)
  return [...keys]
}
