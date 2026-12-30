// Tool base — stessi nomi e semantica dei tool verificati nel local-exec-daemon originale.
//
// I tool sono divisi per famiglia nei moduli di src/main/agent/tools/: ogni
// modulo ha le sue definizioni (per il modello) e i suoi gestori; qui le
// definizioni si uniscono in toolDefs, nello stesso ordine di sempre, e lo switch
// di executeTool smista sul gestore giusto.

import type { ToolDef } from './llm'
import { chatDefs } from './tools/chat'
import { shellDefs } from './tools/shell'
import { filesDefs } from './tools/files'
import { computerDefs } from './tools/computer'
import { vaultDefs } from './tools/vault'
import { memoryDefs } from './tools/memory'
import { skillsDefs } from './tools/skills'
import { connectorsDefs } from './tools/connectors'
import { agentsDefs } from './tools/agents'
import { groupsDefs } from './tools/groups'
import { webDefs } from './tools/web'
import { turnDefs } from './tools/turn'
import { tasksDefs } from './tools/tasks'
import { subagentsDefs } from './tools/subagents'
import { stateDefs } from './tools/state'
import { documentsDefs } from './tools/documents'
import { credentialsDefs } from './tools/credentials'
import { runCommandTool, awaitShellTool } from './tools/shell'
import { readFileTool, writeFileTool, listDirectoryTool, cercaFileTool, leggiFileTool, scriviFileTool, comandoMacTool } from './tools/files'
import { useAppTool } from './tools/computer'
import { listCredentialsTool, findContactsTool } from './tools/vault'
import { writeDocumentTool, editDocumentTool, readDocumentTool, visualizeTool, saveToLibraryTool, listLibraryTool } from './tools/documents'
import { updateMemoryTool, recallMemoryTool, searchHistoryTool, readHistoryTool } from './tools/memory'
import { webSearchTool, webFetchTool } from './tools/web'
import { skillTool, updateSkillTool } from './tools/skills'
import { searchConnectorsTool } from './tools/connectors'
import { updateStateTool } from './tools/state'
import { listAgentsTool, createAgentTool, updateAgentTool, updateSelfTool, deleteAgentTool } from './tools/agents'
import { createGroupTool, updateGroupTool } from './tools/groups'
import { updateTaskTool } from './tools/tasks'
import { runMcpTool } from './tools/mcp'
import type { ToolExecResult, ToolTurnContext } from './tools/types'

export const toolDefs: ToolDef[] = [
  ...chatDefs,
  ...shellDefs,
  ...filesDefs,
  ...computerDefs,
  ...vaultDefs,
  ...memoryDefs,
  ...skillsDefs,
  ...connectorsDefs,
  ...agentsDefs,
  ...groupsDefs,
  ...webDefs,
  ...turnDefs,
  ...tasksDefs,
  ...subagentsDefs,
  ...stateDefs,
  ...documentsDefs,
  ...credentialsDefs
]

export async function executeTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext = {}
): Promise<ToolExecResult> {
  switch (tool) {
    case 'read_api':
      try {
        if (ctx.readOnce) return { output: await ctx.readOnce(), meta: { webEvidence: true, thirdParty: true } }
      } catch { /* Do not leak network or server errors. */ }
      return { output: 'No verified API data. Do not retry or use another route.', meta: { error: true } }
    case 'run-command': return runCommandTool(agentId, tool, input, ctx)
    case 'await_shell': return awaitShellTool(agentId, tool, input, ctx)
    case 'read-file': return readFileTool(agentId, tool, input, ctx)
    case 'write-file': return writeFileTool(agentId, tool, input, ctx)
    case 'list-directory': return listDirectoryTool(agentId, tool, input, ctx)
    case 'cerca_file': return cercaFileTool(agentId, tool, input, ctx)
    case 'leggi_file': return leggiFileTool(agentId, tool, input, ctx)
    case 'scrivi_file': return scriviFileTool(agentId, tool, input, ctx)
    case 'comando_mac': return comandoMacTool(agentId, tool, input, ctx)
    case 'use-app': return useAppTool(agentId, tool, input, ctx)
    case 'list-credentials': return listCredentialsTool(agentId, tool, input, ctx)
    case 'find_contacts': return findContactsTool(agentId, tool, input, ctx)
    case 'write_document': return writeDocumentTool(agentId, tool, input, ctx)
    case 'edit_document': return editDocumentTool(agentId, tool, input, ctx)
    case 'read_document': return readDocumentTool(agentId, tool, input, ctx)
    case 'visualize': return visualizeTool(agentId, tool, input, ctx)
    case 'save_to_library': return saveToLibraryTool(agentId, tool, input, ctx)
    case 'list_library': return listLibraryTool(agentId, tool, input, ctx)
    case 'update_memory': return updateMemoryTool(agentId, tool, input, ctx)
    case 'web_search': return webSearchTool(agentId, tool, input, ctx)
    case 'web_fetch': return webFetchTool(agentId, tool, input, ctx)
    case 'recall_memory': return recallMemoryTool(agentId, tool, input, ctx)
    case 'search_history': return searchHistoryTool(agentId, tool, input, ctx)
    case 'read_history': return readHistoryTool(agentId, tool, input, ctx)
    case 'skill': return skillTool(agentId, tool, input, ctx)
    case 'update_skill': return updateSkillTool(agentId, tool, input, ctx)
    case 'search_connectors': return searchConnectorsTool(agentId, tool, input, ctx)
    case 'update_state': return updateStateTool(agentId, tool, input, ctx)
    case 'list_agents': return listAgentsTool(agentId, tool, input, ctx)
    case 'create_agent': return createAgentTool(agentId, tool, input, ctx)
    case 'update_agent': return updateAgentTool(agentId, tool, input, ctx)
    case 'update_self': return updateSelfTool(agentId, tool, input, ctx)
    case 'delete_agent': return deleteAgentTool(agentId, tool, input, ctx)
    case 'create_group': return createGroupTool(agentId, tool, input, ctx)
    case 'update_group': return updateGroupTool(agentId, tool, input, ctx)
    case 'update_task': return updateTaskTool(agentId, tool, input, ctx)
    default: return runMcpTool(agentId, tool, input, ctx)
  }
}

// i nomi che nessuno importa da qui restano esportati dal loro modulo (dove li usa il prodotto)
export type { ToolExecResult, ToolTurnContext } from './tools/types'
export { computerToolDefs } from './tools/computer'
export { NO_MEMORY_FOUND, NO_MEMORY_FOUND_PRIVATE, quarantinedMemoryResult, quarantinedMemoryNotice, NO_HISTORY_FOUND } from './tools/memory'
export { MAX_CREATE_AGENTS_PER_TURN } from './tools/agents'
export { wakeParentToolDef, updateJobToolDef } from './tools/subagents'
export { WRITE_DOCUMENT_REPLY_RULE, EDIT_DOCUMENT_REPLY_RULE } from './tools/documents'
