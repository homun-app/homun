// Costruzione degli argv per la CLI docker — funzioni PURE (§5.2).
// Mai comandi docker assemblati come stringa e passati a una shell dell'host:
// ogni chiamata è spawn('docker', argv) con argv array. Path, comandi e opzioni
// restano singoli elementi argv: niente interpolazione, niente quoting da
// aggirare, niente escape possibile.
//
// Il lavoro è diviso per famiglia nei moduli di src/main/sandbox/docker-argv/:
// qui restano solo i nomi pubblici, riesportati come prima.

export { CONTAINER_USER, SANDBOT_TEST_BOX_PREFIX_RE, testBoxPrefixState, INVALID_TEST_BOX_PREFIX, invalidTestBoxPrefixError, BOX_CONTAINER, BOX_VOLUME, BOX_IMAGE_REPO, boxImageTag, BOX_MOUNT, boxHomePath, DEFAULT_BOX_LIMITS } from './docker-argv/box'
export type { TestBoxPrefixState, BoxLimits } from './docker-argv/box'
export { isSecretEnvKey, dockerClientEnv, dockerEnsureHomeArgv, dockerExecArgv, dockerReadFileArgv, DOCKER_WRITE_SH, dockerWriteFileArgv, dockerListDirArgv, dockerPsArgv, dockerVolumeLsArgv, dockerStartArgv, dockerBoxInitCheckArgv, dockerContainerNetworkArgv, dockerContainerRunningArgv, dockerBoxRmArgv, boxNeedsRecreateForInit, dockerBoxWritableArgv, dockerBoxOwnerArgv, DOCKER_BG_WRAPPER_SH, dockerExecBackgroundArgv, dockerKillGroupArgv, dockerStatSizeArgv, dockerStatVersionArgv } from './docker-argv/exec'
export type { DockerExecOptions, DockerKillSignal } from './docker-argv/exec'
export { boxEnsurePlan, boxVolumeLost, boxCreateCheck, dockerBoxCreateArgv, DOCKER_BOX_INIT_SH, dockerWorkspaceLinkArgv, dockerWorkspaceLinkCheckArgv, dockerBoxChownArgv, DOCKER_BOX_MIGRATE_SH, dockerBoxMigrateArgv, BOX_MIGRATION_MARKER, dockerBoxMarkerCheckArgv, dockerBoxMarkerWriteArgv } from './docker-argv/ensure'
export type { BoxEnsureFacts, BoxEnsurePlan } from './docker-argv/ensure'
export { PLUGINS_VOLUME, PLUGINS_MOUNT, dockerPluginsVolumeCreateArgv, pluginsContainerPath, dockerPluginCopyCreateArgv, dockerPluginsMkdirArgv, dockerPluginCpArgv, dockerPluginsChownArgv, dockerPluginsChmodArgv, dockerPluginsRmHelperArgv, dockerBoxMountsArgv, boxHasPluginsMountRo, boxHasBrowserMountRw } from './docker-argv/mounts'
export { BOX_IMAGE_BUILD_TIMEOUT_MS, dockerImageInspectArgv, dockerImageSizeArgv, dockerContainerImageArgv, dockerBuildArgv, dockerPruneSafeArgv, dockerRemoveImageArgv, dockerRemoveVolumesArgv } from './docker-argv/images'
export { dockerStdioMcpArgv, dockerRmDirArgv } from './docker-argv/mcp'
export { BROWSER_IDLE_MS, BROWSER_SERVER_IDLE_MS, BROWSERS_PER_BOX_MAX, BROWSER_VOLUME, BROWSER_MOUNT, dockerBrowserVolumeCreateArgv, BROWSER_USER, browserStateDir, browserProfilePath, DOCKER_BROWSER_ROOT_SH, dockerBrowserRootArgv, dockerBrowserWritableArgv, dockerBrowserOldProfileRmArgv, dockerBrowserLocksRmArgv, browserPidFile, DOCKER_BROWSER_WRAPPER_SH, DOCKER_BROWSER_PID_BOOT_SH, dockerBrowserPidBootReadArgv, browserViewSocket, browserControlSocket, browserControlPidFile, DOCKER_BROWSER_DESKTOP_WRAPPER_SH, browserMcpFlags, BROWSER_MCP_FORBIDDEN_FLAGS, PLAYWRIGHT_MCP_CONFIG, PLAYWRIGHT_MCP_CONFIG_JSON, dockerBrowserMcpArgv, dockerBrowserReadFileArgv, dockerBrowserReadB64Argv, DOCKER_WRITE_B64_SH, DOCKER_NEW_B64_SH, dockerBrowserWriteB64Argv, dockerBrowserRmFileArgv, dockerBrowserStatSizeArgv, dockerBrowserPutB64Argv, dockerBrowserRmDirArgv } from './docker-argv/browser'
export { DOCKER_SCREEN_CONTROL_VNC_SH, dockerScreenControlVncArgv, dockerScreenControlPidReadArgv, dockerScreenSocketReadyArgv, dockerScreenDisplayReadArgv, SCREEN_BRIDGE_NODE_JS, dockerScreenBridgeArgv, dockerXdotoolArgv, dockerScreenCaptureArgv, dockerScreenGeometryArgv } from './docker-argv/screen'
export { terminalPidDir, TERMINAL_PROGRAM_PY, dockerTerminalArgv, dockerTermPidListArgv, dockerTermPidCleanArgv } from './docker-argv/terminal'
export { dockerRealpathArgv, FIND_LIST_PRINTF, dockerFindListArgv, dockerBoxReadB64Argv, dockerTestPathArgv, dockerStopArgv, dockerDfArgv } from './docker-argv/misc'
