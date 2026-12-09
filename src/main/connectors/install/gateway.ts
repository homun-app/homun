// Installazione dei server e dei plugin — i gateway predefiniti.
// install.ts riesporta i nomi pubblici di tutti i moduli.

import { SECRET_KIND } from '../../../shared/types'
import type { McpServerConfig } from '../../mcp'
// fase mcp-setup ritocchi (R1): il prefisso stabile degli strumenti
import { toolSlugKeeping } from '../../mcp/slug'
import gatewayPresetsJson from '../gateway-presets.json'
// fase 17c (C3/C5): errori RPC nel catalogo UI; label di fiducia come codici
import { uiError } from '../../ui-language'
import { UI } from '../../../shared/ui-messages'
import type { GatewayPreset, InstallDeps, GatewayInput } from './types'
import { serverIdFor } from './server-config'

/** L'id del catalogo UI dell'avviso fisso del modulo Gateway (punto 7). */
export const GATEWAY_WARNING_UI = { id: 'install.gatewayWarning' } as const

export const GATEWAY_PRESETS = gatewayPresetsJson as GatewayPreset[]

/**
 * addGateway (punto 7): il modulo delle Impostazioni chiama QUI — il BOT non
 * può creare gateway (nessun tool). Preset come DATI: compilano nome, header
 * e testo d'aiuto; NESSUNA chiamata alle API dei fornitori.
 */
export async function addGateway(input: GatewayInput, deps: InstallDeps): Promise<McpServerConfig> {
  // https in produzione; http locale SOLO col flag di test della verifica
  const urlOk = /^https:\/\//.test(input.url) || (process.env.SANDBOT_TEST_ALLOW_HTTP_REMOTES === '1' && input.url.startsWith('http://'))
  if (!urlOk) throw uiError(UI.rpcGatewayHttps)
  if (!input.name.trim()) throw uiError(UI.rpcGatewayName)
  const id = serverIdFor({ kind: 'gateway', name: input.name.trim(), url: input.url })
  const cfg: McpServerConfig = {
    id, name: input.name.trim(), transport: 'http', url: input.url, enabled: true,
    toolSlug: toolSlugKeeping(deps.listServers(), id, input.name.trim()),
    ...(input.auth === 'bearer' ? { auth: { kind: 'bearer' as const } } : {}),
    ...(input.auth === 'headers' ? { auth: { kind: 'headers' as const } } : {}),
    ...(input.auth === 'oauth' ? { auth: { kind: 'oauth' as const } } : {}),
    // il gateway lo aggiunge l'utente per i SUOI bot: abilitato a tutti
    enabledFor: ['*'],
    source: { kind: 'gateway', ...(input.preset ? { preset: input.preset } : {}) }
  }
  if (input.bearerToken) await deps.store.write(id, SECRET_KIND.bearer, input.bearerToken)
  if (input.headers && Object.keys(input.headers).length) await deps.store.write(id, SECRET_KIND.headers, input.headers)
  deps.saveServers([...deps.listServers().filter((s) => s.id !== id), cfg])
  deps.onChange()
  return cfg
}
