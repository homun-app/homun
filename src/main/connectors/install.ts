// Installazione dei server del registro e dei plugin (fase 13, punti 2, 4 e
// 7): il BOT propone (card in chat costruite in CODICE, niente testo del
// modello tranne `reason`) e l'installazione parte SOLO dal click
// dell'utente, mai dal modello e mai con "sempre". Regole di sicurezza:
// - i server stdio (registro npm, plugin) girano NEL BOX via docker exec,
//   MAI sul Mac; in modalità host la card li mostra col bottone disattivato;
// - pypi/oci/altro e le sorgenti npm/archive/command non si installano;
// - i segreti (chiavi, header, userConfig sensibili, variabili d'ambiente)
//   vivono SOLO nello store cifrato: mai in argv, mai nella chat;
// - di un plugin si importano SOLO skill e server MCP: hook, bin/, monitor,
//   LSP e compagnie non si eseguono mai (l'ispezione li elenca come ignorati).
//
// Il lavoro è diviso per famiglia nei moduli di src/main/connectors/install/:
// qui restano solo i nomi pubblici, riesportati come prima.

// i nomi che nessuno importa da qui restano esportati dal loro modulo (dove li usa il prodotto)
// L1: un solo nome per ogni tipo di segreto (chiave logica UI/RPC → chiave dello
// store cifrato); anche la UI e l'RPC usano QUESTE costanti, mai stringhe separate
export { SECRET_KIND } from '../../shared/types'
export type { SecretKind } from '../../shared/types'
export type { GatewayPreset, InstallDeps, ServerIdSource, InstalledPlugin, ServerSetupField, ServerSetupTokenHeader, ServerSetupSpec, ServerConnectResult, GatewayInput } from './install/types'
export { PROPOSAL_RESULT, HOST_MODE_DISABLED, HOST_MODE_DISABLED_REASON, parseMcpServerId, serverIdFor, serverSlotError, serverInstalledMessage, setupResultMessage, missingSetupKeys } from './install/server-config'
export { buildMcpServerCard } from './install/server-card'
export { installMcpServer } from './install/server-install'
export { PLUGINS_SETTING, installedPlugins, PENDING_PLUGIN_TTL_MS, discardPluginProposal, pluginBoxDir, buildPluginCard, installPlugin, uninstallPlugin, pluginSkillBody, resolvePluginServerPlaceholders, unresolvedUserConfigKeys } from './install/plugins'
export { reconnectServer, resolvedServerUrl, serverSetupSpec, connectServerSetup, installErrorCodeOf, classifyConnectError } from './install/setup'
export { GATEWAY_WARNING_UI, GATEWAY_PRESETS, addGateway } from './install/gateway'
