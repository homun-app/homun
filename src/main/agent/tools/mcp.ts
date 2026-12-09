// Tool del daemon — il passthrough dei tool MCP e Composio (il caso default di executeTool).
// tools.ts unisce le definizioni di tutte le famiglie e le chiama dallo switch di executeTool.

import type { ToolExecResult, ToolTurnContext } from './types'

export async function runMcpTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  if (tool.startsWith('mcp__') || tool.startsWith('composio__')) {
    const { callTool, McpNeedsReconnectError } = await import('../../mcp')
    try {
      const out = await callTool(tool, input)
      return { output: out.slice(0, 30_000), meta: { mcp: true } }
    } catch (e) {
      // fase 5: token scaduto → il loop mostra la card "Riconnetti"
      if (e instanceof McpNeedsReconnectError) {
        return {
          output: e.message,
          meta: { mcp: true, needsReconnect: { serverName: e.serverName, connectorId: e.serverId } }
        }
      }
      // fase app (A5): una chiamata Composio senza rete NON blocca il
      // turno — l'errore ripulito torna al modello come risultato
      if (tool.startsWith('composio__')) {
        const { sanitizeComposioError } = await import('../../connectors/composio-actions')
        return { output: `Error: ${sanitizeComposioError(e)}`, meta: { mcp: true, error: true } }
      }
      throw e
    }
  }
  throw new Error(`Unknown tool: ${tool}`)
}
