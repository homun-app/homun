// Fase box-container (BX1): il motore DOCKER. Comportamento INTATTO: ogni
// argv è la funzione di oggi, richiamata tale e quale (il test di BX5 li
// confronta byte per byte). L'UNICA cosa che vive qui è la risoluzione
// dell'eseguibile e l'env dei figli: NESSUN ALTRO modulo del sorgente chiama
// resolveTool('docker') — un test lo cerca dappertutto.
import { resolveTool, dockerChildEnv, isToolResolved } from '../tool-paths'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { BoxEngine, BoxEngineArgv } from './engine'
import {
  dockerWorkspaceLinkArgv,
  dockerWorkspaceLinkCheckArgv,
  dockerContainerNetworkArgv,
  dockerExecArgv,
  dockerExecBackgroundArgv,
  dockerKillGroupArgv,
  dockerStatSizeArgv,
  dockerStdioMcpArgv,
  dockerReadFileArgv,
  dockerWriteFileArgv,
  dockerListDirArgv,
  dockerRealpathArgv,
  dockerFindListArgv,
  dockerBoxReadB64Argv,
  dockerBrowserWriteB64Argv,
  dockerTestPathArgv,
  dockerRmDirArgv,
  dockerPsArgv,
  dockerStartArgv,
  dockerStopArgv,
  dockerBoxCreateArgv,
  dockerBoxRmArgv,
  dockerBoxInitCheckArgv,
  dockerBoxMountsArgv,
  dockerBoxWritableArgv,
  dockerBoxOwnerArgv,
  dockerContainerImageArgv,
  dockerEnsureHomeArgv,
  dockerImageInspectArgv,
  dockerImageSizeArgv,
  dockerBuildArgv,
  dockerVolumeLsArgv,
  dockerPluginsVolumeCreateArgv,
  dockerPluginCopyCreateArgv,
  dockerPluginsMkdirArgv,
  dockerPluginCpArgv,
  dockerPluginsChownArgv,
  dockerPluginsChmodArgv,
  dockerPluginsRmHelperArgv,
  dockerBrowserVolumeCreateArgv,
  dockerBrowserRootArgv,
  dockerBrowserWritableArgv,
  dockerBrowserOldProfileRmArgv,
  dockerBrowserLocksRmArgv,
  dockerBrowserMcpArgv,
  dockerBrowserReadFileArgv,
  dockerBrowserPidBootReadArgv,
  dockerBrowserReadB64Argv,
  dockerBrowserRmFileArgv,
  dockerBrowserStatSizeArgv,
  dockerBrowserPutB64Argv,
  dockerBrowserRmDirArgv,
  dockerScreenControlVncArgv,
  dockerScreenControlPidReadArgv,
  dockerScreenSocketReadyArgv,
  dockerScreenDisplayReadArgv,
  dockerScreenBridgeArgv,
  dockerXdotoolArgv,
  dockerScreenCaptureArgv,
  dockerScreenGeometryArgv,
  dockerTerminalArgv,
  dockerTermPidListArgv,
  dockerTermPidCleanArgv,
  dockerBoxChownArgv,
  dockerBoxMigrateArgv,
  dockerBoxMarkerCheckArgv,
  dockerBoxMarkerWriteArgv,
  dockerDfArgv,
  dockerPruneSafeArgv,
  dockerRemoveImageArgv,
  dockerRemoveVolumesArgv
} from './docker-argv'

/** L'argv del motore Docker: OGNI funzione di oggi, richiamata tale e quale. */
const argv: BoxEngineArgv = {
  ps: dockerPsArgv,
  start: dockerStartArgv,
  stop: dockerStopArgv,
  boxCreate: dockerBoxCreateArgv,
  boxRm: dockerBoxRmArgv,
  boxInitCheck: dockerBoxInitCheckArgv,
  boxMounts: dockerBoxMountsArgv,
  workspaceLink: dockerWorkspaceLinkArgv,
  workspaceLinkCheck: dockerWorkspaceLinkCheckArgv,
  boxWritable: dockerBoxWritableArgv,
  boxOwner: dockerBoxOwnerArgv,
  containerImage: dockerContainerImageArgv,
  containerNetwork: dockerContainerNetworkArgv,
  ensureHome: dockerEnsureHomeArgv,
  imageInspect: dockerImageInspectArgv,
  imageSize: dockerImageSizeArgv,
  build: dockerBuildArgv,
  volumeLs: dockerVolumeLsArgv,
  exec: dockerExecArgv,
  execBackground: dockerExecBackgroundArgv,
  killGroup: dockerKillGroupArgv,
  statSize: dockerStatSizeArgv,
  stdioMcp: dockerStdioMcpArgv,
  readFile: dockerReadFileArgv,
  writeFile: dockerWriteFileArgv,
  listDir: dockerListDirArgv,
  realpath: dockerRealpathArgv,
  findList: dockerFindListArgv,
  readB64: dockerBoxReadB64Argv,
  testPath: dockerTestPathArgv,
  rmDir: dockerRmDirArgv,
  pluginsVolumeCreate: dockerPluginsVolumeCreateArgv,
  pluginCopyCreate: dockerPluginCopyCreateArgv,
  pluginsMkdir: dockerPluginsMkdirArgv,
  pluginCp: dockerPluginCpArgv,
  pluginsChown: dockerPluginsChownArgv,
  pluginsChmod: dockerPluginsChmodArgv,
  pluginsRmHelper: dockerPluginsRmHelperArgv,
  browserVolumeCreate: dockerBrowserVolumeCreateArgv,
  browserRoot: dockerBrowserRootArgv,
  browserWritable: dockerBrowserWritableArgv,
  browserOldProfileRm: dockerBrowserOldProfileRmArgv,
  browserLocksRm: dockerBrowserLocksRmArgv,
  browserMcp: dockerBrowserMcpArgv,
  browserReadFile: dockerBrowserReadFileArgv,
  browserReadB64: dockerBrowserReadB64Argv,
  browserWriteB64: dockerBrowserWriteB64Argv,
  browserRmFile: dockerBrowserRmFileArgv,
  browserStatSize: dockerBrowserStatSizeArgv,
  browserPutB64: dockerBrowserPutB64Argv,
  browserRmDir: dockerBrowserRmDirArgv,
  screenControlVnc: dockerScreenControlVncArgv,
  screenControlPidRead: dockerScreenControlPidReadArgv,
  screenSocketReady: dockerScreenSocketReadyArgv,
  screenDisplayRead: dockerScreenDisplayReadArgv,
  screenBridge: dockerScreenBridgeArgv,
  xdotool: dockerXdotoolArgv,
  screenCapture: dockerScreenCaptureArgv,
  screenGeometry: dockerScreenGeometryArgv,
  terminal: dockerTerminalArgv,
  termPidList: dockerTermPidListArgv,
  termPidClean: dockerTermPidCleanArgv,
  boxChown: dockerBoxChownArgv,
  boxMigrate: dockerBoxMigrateArgv,
  boxMarkerCheck: dockerBoxMarkerCheckArgv,
  boxMarkerWrite: dockerBoxMarkerWriteArgv,
  df: dockerDfArgv,
  pruneSafe: dockerPruneSafeArgv,
  removeImage: dockerRemoveImageArgv,
  removeVolumes: dockerRemoveVolumesArgv
}

/** Il motore Docker (il comportamento di oggi, intatto). */
export const dockerEngine: BoxEngine = {
  id: 'docker',
  command: () => resolveTool('docker'),
  childEnv: (env) => dockerChildEnv(env),
  argv,
  /** BR3: Docker usa i SUOI nomi di rete, nessuna rete di Homun. */
  networkNameOf: (network) => network,
  /** BRB1 (fase browser-riavvio-box): la lettura pid+boot in un solo exec. */
  browserPidBootRead: dockerBrowserPidBootReadArgv
}

/** What Docker answered at the last probe: on Windows there is no socket file to look at. */
let windowsDockerResponds = false

/** Docker on Windows also runs Windows containers, which cannot be the computer of the bots: it counts only when it answers as Linux. */
export async function probeDockerOnWindows(run: (file: string, argv: string[], timeoutMs: number) => Promise<{ stdout: string; exitCode: number | null }>): Promise<boolean> {
  const r = isToolResolved('docker')
    ? await run(resolveTool('docker'), ['version', '--format', '{{.Server.Os}}'], 10_000).catch(() => null)
    : null
  windowsDockerResponds = r?.exitCode === 0 && r.stdout.trim() === 'linux'
  return windowsDockerResponds
}

/**
 * Lo stato del tool docker per la UI (ex dockerToolStatus del daemon, fase
 * rilascio A7): installed = trovato su disco, running = c'è un socket a cui
 * parlare (NIENTE spawn: costo zero, senza rete). Vive QUI perché la
 * risoluzione del percorso non esce dal modulo del motore.
 */
export function dockerToolStatusInfo(): { installed: boolean; running: boolean; path: string } {
  const installed = isToolResolved('docker')
  if (process.platform === 'win32') return { installed, running: installed && windowsDockerResponds, path: resolveTool('docker') }
  const socket = Boolean(process.env.DOCKER_HOST) ||
    existsSync('/var/run/docker.sock') ||
    existsSync(join(homedir(), '.docker', 'run', 'docker.sock'))
  return { installed, running: installed && socket, path: resolveTool('docker') }
}
