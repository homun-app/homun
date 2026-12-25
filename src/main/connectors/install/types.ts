// Installazione dei server e dei plugin — i tipi condivisi tra le famiglie (card, dipendenze, plugin, setup, gateway).
// install.ts riesporta i nomi pubblici di tutti i moduli.

import type { SendMessagePayload } from '../../../shared/types'
// fase mcp-setup (M3): i tipi dello spec del modulo (condivisi col renderer)
import type { McpServerConnectResult, McpServerSetupField, McpServerSetupSpec, McpServerSetupTokenHeader } from '../../../shared/types'
import type { McpServerConfig } from '../../mcp'
// X2 (fase sicurezza-beta16): la categoria chiusa degli errori dei server
import type { McpErrorCategory } from '../../mcp/error-category'
import { authorizeWithLoopback } from '../oauth-provider'
import type { ConnectorsSecretStore } from '../sealed-store'
import { findRegistryEntry, type RegistryEntry } from '../registry'
// E4 (fase mcp-env): il registro npm per i server npm: proposti dal bot
import { type NpmPackageInfo } from '../npm-registry'
import { type MarketplacePlugin, type PluginInspection } from '../marketplace'
import type { MarketplaceManager } from '../marketplace-manager'

export type McpServerCard = Extract<SendMessagePayload, { type: 'mcp-server' }>

export type PluginCard = Extract<SendMessagePayload, { type: 'plugin' }>

/** I preset dei gateway come DATI: compilano solo nome, header e testo d'aiuto. */
export interface GatewayPreset {
  id: string
  name: string
  auth: 'header' | 'bearer' | 'url'
  headerName?: string
  help: string
}

/** Le dipendenze dell'installatore (tutto iniettabile per i test). */
export interface InstallDeps {
  store: ConnectorsSecretStore
  marketplaces: Pick<MarketplaceManager, 'findPlugin' | 'cloneOf' | 'list'>
  /** cerca la voce ESATTA nel registro (fetch iniettabile) */
  findRegistryEntry(name: string): Promise<RegistryEntry | null>
  /** E4 (fase mcp-env): i metadati del pacchetto npm (fetch iniettabile; default: il registro npm, sola lettura) */
  findNpmPackage?(name: string, version?: string): Promise<NpmPackageInfo>
  listServers(): McpServerConfig[]
  saveServers(s: McpServerConfig[]): void
  /** connette il server e lista i tool (throwa su 401/errore) */
  toolsOfServer(id: string): Promise<Array<{ name: string; annotations?: { readOnlyHint?: boolean } }>>
  openExternal(url: string): Promise<void>
  hasUi(): boolean
  dockerMode(): boolean
  /**
   * N1 (fase mcp-egress-sicurezza): il motore del box garantisce che il proxy
   * è l'unica uscita (rete interna)? Con l'uscita libera («direct») i server
   * npm non verificati non si propongono e non partono.
   */
  npmEgressGuaranteed(): boolean
  /** la dir dati dell'installazione (<dataDir>/plugins/…) */
  dataDir(): string
  /** runner docker (cp/chmod/rm nel box), iniettabile */
  runDocker?(argv: string[]): Promise<{ code: number; stdout: string; stderr: string }>
  /** URL del Client ID Metadata Document ospitato dall'utente (punto 6) */
  clientMetadataUrl?(): string
  /** flusso OAuth col callback di loopback (default: authorizeWithLoopback); iniettabile nei test */
  authorize?: typeof authorizeWithLoopback
  onChange(): void
  now?(): number
}

/**
 * L2: l'id deterministico di un server — prefisso della fonte, nome sanificato
 * (max 40) e i primi 8 hex di sha256 della CHIAVE ESATTA. L'ultimo segmento del
 * nome del registro non basta: nel registro vero ~55 voci su 300 finiscono in
 * "/mcp" e `registry-mcp` se le scambierebbe (con la chiave dell'una addosso
 * all'altra). Chiave esatta: nome completo (registro), URL normalizzato (url e
 * gateway), marketplace/plugin/server (plugin).
 */
export type ServerIdSource =
  | { kind: 'registry'; name: string }
  | { kind: 'url'; url: string }
  | { kind: 'plugin'; marketplace: string; plugin: string; server: string }
  | { kind: 'gateway'; name: string; url: string }
  /** E4 (fase mcp-env): un aggiornamento di versione è un server DIVERSO */
  | { kind: 'npm'; name: string; version: string }

// ---- plugin (punto 4) ----

/** Il registro dei plugin installati (settings). */
export interface InstalledPlugin {
  name: string
  marketplace: string
  marketplaceSource: string
  sha: string
  sha12: string
  /** path della cartella del plugin, RELATIVO a dataDir */
  dir: string
  /** path della copia nel box (solo docker) */
  boxDir?: string
  skills: Array<{ name: string; description: string; dir: string }>
  /** id dei server MCP registrati */
  servers: string[]
  enabledFor: string[]
  installedAt: number
}

export /** Le proposte di plugin in attesa della decisione (staging vivo). */
interface PendingPlugin {
  registration: import('../marketplace-manager').RegisteredMarketplace
  reviewRef: string
  plugin: MarketplacePlugin
  marketplaceName: string
  marketplaceSource: string
  /** la cartella del PLUGIN nello staging (quella che si copia all'installazione) */
  staging: string
  /** la RADICE dello staging da cancellare (per git-subdir è il repo clonato) */
  stagingRoot: string
  /** cloni interi del marketplace fatti per le sorgenti relative (da pulire) */
  extraDirs: string[]
  sha: string
  sha12: string
  inspection: PluginInspection
  createdAt: number
}

// ---- fase mcp-setup (M3): il modulo di configurazione, uno solo ----
// I tipi dello spec e dell'esito vivono in shared/types (li legge il
// renderer); qui sono soltanto rinominati per il codice del daemon.
export type ServerSetupField = McpServerSetupField

export type ServerSetupTokenHeader = McpServerSetupTokenHeader

export type ServerSetupSpec = McpServerSetupSpec

/** L'esito del collegamento dal modulo (M3.3): codice per la UI, dettaglio tecnico. */
/**
 * X2 (fase sicurezza-beta16): l'esito porta anche la CATEGORIA chiusa
 * dell'errore (dal codice/tipo, decisa alla sorgente) — la nota
 * CONNECTOR_INSTALLED al bot usa SOLO quella, mai il testo libero.
 */
export type ServerConnectResult = McpServerConnectResult & { category?: McpErrorCategory }

// ---- gateway (punto 7) ----

export interface GatewayInput {
  name: string
  url: string
  auth: 'oauth' | 'bearer' | 'headers'
  preset?: string
  headerName?: string
  /** valori CIFRATI nello store (mai nei settings in chiaro) */
  bearerToken?: string
  headers?: Record<string, string>
}
