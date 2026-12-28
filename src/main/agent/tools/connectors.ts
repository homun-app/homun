// Tool del daemon — i connettori, i server MCP e i plugin.
// tools.ts unisce le definizioni di tutte le famiglie e le chiama dallo switch di executeTool.

import { includeGatewayAccounts } from '../../store/mission-context'
import type { ToolDef } from '../llm'
import type { ToolExecResult, ToolTurnContext } from './types'

export const connectorsDefs: ToolDef[] = [
  {
    name: 'search_connectors',
    description: 'Searches connectable apps and MCP servers by trust: catalog, plugins, registry. Each line: id, source, trust. Missing everywhere is not impossible: offer it as an MCP server (offer_mcp_window).',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Keywords (e.g. "email", "issues", "payments"); empty = the whole catalog' }
      },
      required: ['query']
    }
  },
  {
    name: 'offer_connector',
    description: 'Offers to connect a catalog app: a card with a Connect button and your reason; connection only from the user click. Ids from search_connectors; not in the catalog? offer_mcp_window.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Connector id from the catalog (search_connectors)' },
        reason: { type: 'string', description: 'Why this app would help (one sentence, shown in the card)' }
      },
      required: ['id', 'reason']
    }
  },
  {
    // M3 (fase beta12-correzioni): quando il connettore NON c'è, il bot
    // INDICA la finestra «Server MCP» invece di dire «non si può»
    name: 'offer_mcp_window',
    description: 'For a service in no source: a card with an "Apri Server MCP" button that opens the MCP servers window. Adds nothing itself: the user adds the server, or imports theirs from Cursor, Claude or ZCode.',
    parameters: {
      type: 'object',
      properties: {
        service: { type: 'string', description: 'Service name as the user calls it' },
        reason: { type: 'string', description: 'One line for the card' }
      },
      required: ['service']
    }
  },
  {
    // V6 (fase stato-vivo): un plugin PRESENTE ma SPENTO non è «uno
    // strumento che non esiste» — la scheda chiede all'utente di accenderlo
    name: 'offer_enable_plugin',
    description: 'For a plugin in the switched-off list of "# Connections now": a card with an "Attiva" button. Enables nothing itself: the user click turns it on; if it starts, your turn resumes with its tools.',
    parameters: {
      type: 'object',
      properties: {
        plugin_id: { type: 'string', description: 'Plugin id exactly as the switched-off line names it' },
        reason: { type: 'string', description: 'One line for the card (why you need it)' }
      },
      required: ['plugin_id', 'reason']
    }
  },
  {
    name: 'add_mcp_server',
    description: 'Proposes an MCP server: registry:<name>, url:https://…, or npm:<package>[@<version>] (pinned; isolated computer, network only to allowHosts). Card with trust and needs; user clicks to add.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'registry:<name> (from search_connectors), url:https://… or npm:<package>[@<version>]' },
        reason: { type: 'string', description: 'Why this server is needed (one sentence, shown in the card)' },
        env: {
          type: 'array',
          description: 'npm: the environment variables the package needs',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Variable name (e.g. MATTERMOST_TOKEN)' },
              secret: { type: 'boolean', description: 'true when the value is a secret (stored encrypted)' },
              description: { type: 'string', description: 'What the variable is for (one line)' }
            },
            required: ['name']
          }
        },
        allowHosts: {
          type: 'array',
          description: 'npm: the hosts the server must reach (e.g. ["mattermost.example.com"]); everything else is blocked',
          items: { type: 'string' }
        }
      },
      required: ['id', 'reason']
    }
  },
  {
    name: 'install_plugin',
    description: 'Proposes installing a plugin from a marketplace (plugin:<name>@<marketplace>): a card shows the skills and MCP servers that arrive and what does NOT run here; installed only by the user click.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'plugin:<name>@<marketplace> (from search_connectors)' },
        reason: { type: 'string', description: 'Why this plugin is needed (one sentence, shown in the card)' }
      },
      required: ['id', 'reason']
    }
  },
]

export async function searchConnectorsTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // B4 (fase beta.4): un'app GIÀ collegata tramite Composio si dice
  // subito, senza cercarne (e proporne) un'altra: usa i tool Composio.
  // CA3 (fase composio-account): il messaggio porta gli ACCOUNT, e se
  // c'è almeno un'app collegata il risultato COMINCIA con l'elenco di
  // ciò che è già lì — anche se la query è generica («email», «posta»):
  // un risultato che dice «nessun Gmail» pesa più della riga nel prompt
  const { connectedAppMatch, alreadyConnectedPrefix, connectedAppHitMessage } = await import('../connected-apps')
  let alreadyConnectedPrefixText: string | null = null
  try {
    const { composioGateway } = await import('../../connectors/composio-gateway')
    const includeGateway = includeGatewayAccounts(ctx.connectorCatalog, (await import('../../mcp')).composioToolPrefix())
    const connected = (includeGateway ? composioGateway()?.status().connected ?? [] : [])
      .filter((a) => a.status === 'ACTIVE')
      .map((a) => ({
        slug: a.slug,
        name: a.name,
        accounts: (a.accounts ?? [])
          .filter((acc) => acc.status === 'ACTIVE')
          // BR4 (fase box-rete): l'accountId VIAGGIA — un account senza
          // alias si mostra col suo id, che Composio accetta in `account`
          .map((acc) => ({ ...(acc.accountId ? { accountId: acc.accountId } : {}), ...(acc.alias ? { alias: acc.alias } : {}), ...(acc.email ? { email: acc.email } : {}) }))
      }))
    if (connected.length > 0) alreadyConnectedPrefixText = alreadyConnectedPrefix(connected)
    const hit = connectedAppMatch(String(input.query ?? ''), connected)
    if (hit) {
      return {
        output: connectedAppHitMessage(hit),
        meta: { connectedApp: hit.slug }
      }
    }
  } catch {
    // gateway non disponibile: la ricerca procede come oggi
  }
  // fase 13 (punto 1): la porta unica su tre fonti — il runner del daemon
  // porta catalogo + marketplace + registro; il meta dice se ci sono righe
  // DI TERZI (registro/marketplace): il loop le mette nel blocco dati
  // esterni e contamina il turno
  const { runConnectorsSearch } = await import('../../connectors/search-runtime')
  const out = await runConnectorsSearch(String(input.query ?? ''))
  const text = alreadyConnectedPrefixText ? `${alreadyConnectedPrefixText}\n\n${out.text}` : out.text
  return { output: text, meta: out.thirdParty ? { thirdParty: true } : {} }
}
