// Metodi RPC del daemon: gli handler che in fase 1 vivevano in ipc.ts, ora
// raggiungibili dalla UI via WebSocket. I parametri viaggiano come array
// posizionale (stessa firma degli ipcMain.handle), così preload e renderer
// non cambiano. chat:send accoda un job invece di girare il turno in linea.
//
// I metodi sono divisi per namespace nei moduli di src/daemon/api/: ognuno
// riceve il contesto condiviso (createApiContext) e restituisce le sue RPC,
// qui unite nella mappa che il daemon espone.
import type { Emitter } from './api/support'
import type { JobWorker } from './worker'
import type { ConnectorsManager } from '../main/connectors'
import type { Presence } from './presence'
import { createApiContext, type BuildApiOptions } from './api/context'
import { agentsMethods } from './api/agents'
import { approvalsMethods } from './api/approvals'
import { boxMethods } from './api/box'
import { chatMethods } from './api/chat'
import { composioMethods } from './api/composio'
import { connectorsMethods } from './api/connectors'
import { draftMethods } from './api/draft'
import { groupsMethods } from './api/groups'
import { libraryMethods } from './api/library'
import { mcpMethods } from './api/mcp'
import { memoryMethods } from './api/memory'
import { miscMethods } from './api/misc'
import { modelsMethods } from './api/models'
import { onboardingMethods } from './api/onboarding'
import { permissionsMethods } from './api/permissions'
import { pluginsMethods } from './api/plugins'
import { presenceMethods } from './api/presence'
import { providersMethods } from './api/providers'
import { routinesMethods } from './api/routines'
import { skillsMethods } from './api/skills'
import { tasksMethods } from './api/tasks'
import { vaultMethods } from './api/vault'

export function buildApiMethods(
  emit: Emitter,
  worker: JobWorker,
  connectors?: ConnectorsManager,
  presence?: Presence,
  opts: BuildApiOptions = {}
): Record<string, (params: unknown[]) => unknown> {
  const ctx = createApiContext(emit, worker, connectors, presence, opts)
  return {
    ...agentsMethods(ctx),
    ...onboardingMethods(ctx),
    ...chatMethods(ctx),
    ...connectorsMethods(ctx),
    ...draftMethods(ctx),
    ...miscMethods(ctx),
    ...routinesMethods(ctx),
    ...presenceMethods(ctx),
    ...tasksMethods(ctx),
    ...groupsMethods(ctx),
    ...approvalsMethods(ctx),
    ...memoryMethods(ctx),
    ...skillsMethods(ctx),
    ...mcpMethods(ctx),
    ...pluginsMethods(ctx),
    ...composioMethods(ctx),
    ...vaultMethods(ctx),
    ...libraryMethods(ctx),
    ...providersMethods(ctx),
    ...modelsMethods(ctx),
    ...permissionsMethods(ctx),
    ...boxMethods(ctx),
  }
}

// i nomi che nessuno importa da qui restano esportati solo da ./api/support (dove li usa il prodotto)
export { REMOVED_RETENTION_MS, purgeRemoved, retryForgetCheckpoint } from './api/support'
export {
  markOnboardingAppCards, notifyConnectorConnected, notifyMcpServerState, resolveEnablePluginCard,
  syncDaemonMcpServerStates, notifyMcpServerConnected, notifyComposioAppConnected
} from './api/notify'
