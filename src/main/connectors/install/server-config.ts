// Installazione dei server e dei plugin — gli id dei server, lo slot in uso e i messaggi per il modello.
// install.ts riesporta i nomi pubblici di tutti i moduli.

import { createHash } from 'node:crypto'
// fase mcp-setup (M1): i template `{var}` dei remoti del registro (puri, condivisi col renderer)
import { templateVarNames } from '../../../shared/registry-vars'
import type { McpServerConfig } from '../../mcp'
// E4 (fase mcp-env): il registro npm per i server npm: proposti dal bot
import { parseNpmServerId } from '../npm-registry'
import type { ServerIdSource } from './types'

export const PROPOSAL_RESULT =
  'proposal shown to the user; when they accept it you receive a system message'

/**
 * Il bottone dei server stdio in modalità host (result per il modello). La
 * card mostra il CODICE 'host-mode' in disabledReason: lo traduce la UI
 * (fase 17c, C3).
 */
export const HOST_MODE_DISABLED =
  'it installs only in the bots\' computer (docker mode)'

/** Il codice del disabledReason della card (la UI lo traduce). */
export const HOST_MODE_DISABLED_REASON = 'host-mode'

/** Un'id di server del registro o un URL proposto dal modello. */
export function parseMcpServerId(id: string): { kind: 'registry'; name: string } | { kind: 'url'; url: string } | { kind: 'npm'; name: string; version?: string } | { error: string } {
  // E4 (fase mcp-env): npm:<pacchetto>[@<versione>] — versione fissata dal daemon se manca
  if (id.startsWith('npm:')) return parseNpmServerId(id)
  if (id.startsWith('registry:')) {
    const name = id.slice('registry:'.length)
    return name ? { kind: 'registry', name } : { error: 'registry id: no name' }
  }
  if (id.startsWith('url:')) {
    const url = id.slice('url:'.length)
    if (!/^https:\/\//.test(url)) return { error: `the URL must be https: ${url}` }
    return { kind: 'url', url }
  }
  return { error: 'invalid id: use registry:<name> (from search_connectors), url:https://… or npm:<package>[@<version>]' }
}

/** L'URL normalizzato (href canonico) che identifica una sorgente url/gateway. */
function normalizedUrl(url: string): string {
  return new URL(url).href
}

export function serverIdFor(src: ServerIdSource): string {
  const clean = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'server'
  const key = src.kind === 'registry'
    ? src.name
    : src.kind === 'plugin'
      ? `${src.marketplace}/${src.plugin}/${src.server}`
      : src.kind === 'npm'
        ? `npm/${src.name}@${src.version}`
        : normalizedUrl(src.url)
  const label = src.kind === 'registry'
    ? src.name
    : src.kind === 'url'
      ? new URL(src.url).host
      : src.kind === 'plugin'
        ? `${src.plugin}-${src.server}`
        : src.name
  const hash = createHash('sha256').update(key).digest('hex').slice(0, 8)
  return `${src.kind}-${clean(label)}-${hash}`
}

/**
 * L2: mai sostituire in silenzio. Un id che esiste già è un AGGIORNAMENTO solo
 * se la fonte è la stessa (la config si riscrive, i segreti restano); da una
 * fonte diversa è un errore — cintura di sicurezza: con l'hash non deve
 * succedere mai.
 */
export function serverSlotError(existing: McpServerConfig[], next: McpServerConfig): string | null {
  const cur = existing.find((s) => s.id === next.id)
  if (!cur) return null
  if ((cur.source?.kind ?? 'manual') === (next.source?.kind ?? 'manual')) return null
  return `a server with this id already exists (${next.id}): source ${cur.source?.kind ?? 'manual'} differs from ${next.source?.kind ?? 'manual'}`
}

/** Il messaggio di esito per il bot: "Server X aggiunto: N strumenti (lettura: a, scrittura: b)". */
export function serverInstalledMessage(name: string, tools: Array<{ annotations?: { readOnlyHint?: boolean } }>): string {
  const read = tools.filter((t) => t.annotations?.readOnlyHint === true).length
  return `Server ${name} added: ${tools.length} tools (read: ${read}, write: ${tools.length - read})`
}

/**
 * Fase mcp-setup (M5.1): il result di add_mcp_server quando serve
 * configurazione — il bot NON manda l'utente nelle Impostazioni e NON chiede
 * nulla in chat: la card stessa è il modulo e l'esito arriva col messaggio di
 * sistema. `what` dice cosa manca («server address, then sign-in»).
 */
export function setupResultMessage(name: string, what: string): string {
  return `${name} added: the user completes the setup in the card (${what}). Do not ask for tokens or addresses in chat; wait for the system message.`
}

/**
 * Le chiavi di configurazione che mancano a un server del registro (M1):
 * le variabili dell'URL senza valore e l'header OBBLIGATORIO senza token
 * salvato. Puro rispetto a cfg + valori già salvati.
 */
export function missingSetupKeys(cfg: McpServerConfig, savedHeaders: Record<string, string> | null): { urlVars: string[]; requiredHeader: string | null } {
  const urlVars = (cfg.urlTemplate ? templateVarNames(cfg.urlTemplate) : [])
    .filter((name) => !(cfg.vars?.[name] ?? '').trim())
  const required = (cfg.headerTemplates ?? []).find((h) => h.isRequired === true && h.isSecret !== false)
  const requiredHeader = required && !(savedHeaders?.[required.name] ?? '').trim() ? required.name : null
  return { urlVars, requiredHeader }
}
