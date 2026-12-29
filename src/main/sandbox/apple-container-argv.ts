// Fase box-container (BX1/BX2): gli argv della CLI Apple `container` —
// funzioni PURE, come docker-argv per Docker. Il manuale dei comandi (v1.7,
// docs/command-reference.md) è quasi uno a uno con Docker: `run` con --rm -d
// --name -v -p -e -c -m -u -w --read-only --tmpfs --shm-size; `exec` con -i
// -t -u -w -e -d; cp, build, inspect, delete/rm, start, stop, ls; volume
// create/ls/delete/prune; network create --internal; system start/stop/status,
// system df --format json, image prune/delete, prune.
//
// Le DIFFERENZE contano (BX2): niente --cap-drop né --security-opt né --init
// né --pids-limit — il confine è la macchina virtuale leggera di OGNI
// container, più forte di un container Docker che condivide il kernel della
// VM di Docker Desktop. La rete è una network DEDICATA --internal (host-only):
// il box parla solo col Mac; il browser esce SOLO dal proxy che gira sul Mac,
// raggiunto al gateway della rete (niente host.docker.internal).
//
// Gli script COSTANTI (wrapper del browser, del terminale, init dei volumi)
// sono quelli di docker-argv: dentro il box gira Linux uguale.
//
// Il lavoro è diviso per famiglia nei moduli di src/main/sandbox/apple-container-argv/:
// qui restano solo i nomi pubblici, riesportati come prima.

export { APPLE_BOX_NETWORK, APPLE_BOX_ISOLATED_NETWORK, appleNetworkOf, appleNetworkCreateArgv, appleNetworkInspectArgv, parseNetworkGateway, parseNetworkSubnet, browserMcpFlagsWithGateway } from './apple-container-argv/network'
export { appleSystemStartArgv, appleKernelSetRecommendedArgv, appleVersionArgv, appleSystemStatusArgv, appleSystemStatusJsonArgv, parseSystemStatusJson, parseSystemStatusTable, parseSystemStatus } from './apple-container-argv/system'
export type { SystemStatusParsed } from './apple-container-argv/system'
export { applePsArgv, appleStartArgv, appleStopArgv, appleBoxRunArgv, appleBoxRmArgv, APPLE_ISOLATE_LINK_DOWN_SH, appleIsolateLinkDownArgv, APPLE_ISOLATION_CHECK_SH, appleIsolationCheckArgv, appleBoxInspectArgv, appleBoxWritableArgv } from './apple-container-argv/box'
export { appleLsJsonIds, appleBoxStateFromLsJson, appleOtherRunningFromLsJson, normalizeAppleImageRef, parseAppleBoxInspect, appleVolumeNamesFromLsJson, appleImageSizeBytesFromInspect } from './apple-container-argv/parse'
export type { AppleBoxInspect } from './apple-container-argv/parse'
export { appleEnsureHomeArgv, appleImageInspectArgv, appleImageSizeArgv, appleBuildArgv, appleVolumeLsArgv } from './apple-container-argv/images'
export { appleExecArgv, appleExecBackgroundArgv, appleKillGroupArgv, appleStatSizeArgv, appleStdioMcpArgv } from './apple-container-argv/exec'
export { appleReadFileArgv, appleWriteFileArgv, appleListDirArgv, appleRealpathArgv, appleFindListArgv, appleReadB64Argv, appleWriteB64Argv, appleTestPathArgv, appleRmDirArgv } from './apple-container-argv/files'
export { applePluginsVolumeCreateArgv, applePluginCopyCreateArgv, applePluginsMkdirArgv, applePluginCpArgv, applePluginsChownArgv, applePluginsChmodArgv, applePluginsRmHelperArgv } from './apple-container-argv/plugins'
export { appleBrowserVolumeCreateArgv, appleBrowserRootArgv, appleBrowserWritableArgv, appleBrowserOldProfileRmArgv, appleBrowserLocksRmArgv, appleBrowserMcpArgv, appleBrowserReadFileArgv, appleBrowserPidBootReadArgv, appleBrowserReadB64Argv, appleBrowserRmFileArgv, appleBrowserStatSizeArgv, appleBrowserPutB64Argv, appleBrowserRmDirArgv } from './apple-container-argv/browser'
export { appleScreenControlVncArgv, appleScreenControlPidReadArgv, appleScreenSocketReadyArgv, appleScreenDisplayReadArgv, appleScreenBridgeArgv, appleXdotoolArgv, appleScreenCaptureArgv, appleScreenGeometryArgv } from './apple-container-argv/screen'
export { appleTerminalArgv, appleTermPidListArgv, appleTermPidCleanArgv } from './apple-container-argv/terminal'
export { appleBoxChownArgv, appleWorkspaceLinkArgv, appleWorkspaceLinkCheckArgv, appleBoxMigrateArgv, appleBoxMarkerCheckArgv, appleBoxMarkerWriteArgv, appleDfArgv, applePruneSafeArgv } from './apple-container-argv/migrate'
export { APPLE_BUILDER_ROLE_LABEL, appleBuilderRunningFromLsJson, appleCleanupArgv, appleBuilderFromLsJson, appleBuilderStopArgv, appleBuilderDeleteArgv, type AppleBuilder, appleRemoveImageArgv, appleRemoveVolumesArgv } from './apple-container-argv/builder'
