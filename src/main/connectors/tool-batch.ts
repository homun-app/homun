// Fase Composio OAuth (C2): il blocco di Composio si giudica AZIONE PER
// AZIONE. Sul modello di Rakazo: packages/adapters/src/composio-batch.ts
// (composioToolBatch), packages/core/src/action-approval.ts:455–477
// (batchActions) e 482+ (resolveActionApprovalForTools), qui adattati al
// server MCP «For You»: COMPOSIO_MULTI_EXECUTE_TOOL esegue fino a 50 azioni
// in parallelo, ognuna nominata in tools[].tool_slug con i suoi arguments —
// RICONOSCIUTO PER NOME su qualunque server MCP lo esponga (come Rakazo,
// remote-mcp.ts:95–104 e mcp-connector.ts:517), non solo sul server di
// Composio collegato da Homun.
//
// Regole del gate (Rakazo, run-tool-gate.ts:150–300): regole e controllo
// lettura/scrittura sulle AZIONI, mai sullo strumento del blocco. Lo
// strumento del blocco dichiarato in scrittura (readOnlyHint false, come
// dichiara il server) rende tutte le azioni scritture? NO: le annotazioni
// del server sullo strumento del blocco non si usano per il blocco (C2
// punto 4) — lo giudicano le azioni col classificatore dei nomi
// (composio-actions.ts, regola di Rakazo action-approval.ts:79–113).
//
// Modulo PURO: nessuna dipendenza dal daemon, testabile in nodo puro.
//
// Il lavoro è diviso per famiglia nei moduli di src/main/connectors/tool-batch/:
// qui restano solo i nomi pubblici, riesportati come prima.

// i nomi che nessuno importa da qui restano esportati dal loro modulo (dove li usa il prodotto)
export { COMPOSIO_MULTI_EXECUTE_TOOL, COMPOSIO_PROXY_EXECUTE_TOOL } from './tool-batch/names'
export { appendSearchToolsNote, proxyReadTurnKey, isProxyReadToolCall, mcpCallIsRead } from './tool-batch/proxy'
export { toolBatchOf, objectArguments, batchActions } from './tool-batch/batch'
export type { ComposioBatchShape, ComposioBatchItem, ComposioBatchActions } from './tool-batch/batch'
export { composioToolkitOfSlug, classifyBatchAction, batchSeverity, batchSeverityOfActions } from './tool-batch/severity'
export type { ComposioBatchSeverity } from './tool-batch/severity'
export { composioActionKey, forceSyncResponseToWorkbenchOff } from './tool-batch/keys'
export { WORKBENCH_SPILL_NOTE, workbenchSpillOf } from './tool-batch/workbench'
export { composioResultError, batchResultData, redactBatchLeaves } from './tool-batch/results'
export { batchItemIsSend, extractBatchSends, batchSendViaArgs } from './tool-batch/sends'
export { missingAccountOfItems } from './tool-batch/accounts'
export type { BatchAccountRef } from './tool-batch/accounts'
export { manageConnectionsEntries, parseConnectionsResult, connectionsAccountsOf, accountLimitReachedIn, manageConnectionsAgentResult } from './tool-batch/connections'
export type { ComposioConnectionEntryKind, ParsedConnectionsAccount, ParsedConnectionsResult } from './tool-batch/connections'
export { composioBatchGate, manageConnectionsGate, proxyExecuteGate } from './tool-batch/gates'
export type { ComposioRuleLike, ComposioTrustInput, ComposioBatchActionInfo, ComposioGateInput, ComposioGateOutcome } from './tool-batch/gates'
