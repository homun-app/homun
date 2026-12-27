// What the repair of the bots' network needs to know from the daemon: who is
// working in the shared computer, and how to stop and start it.
import type { DatabaseSync } from 'node:sqlite'
import { running } from '../main/agent/turn/shared'
import { closeAllBrowsers } from '../main/agent/browser'
import { closeBrowserProxyGateway } from '../main/agent/browser-proxy'
import { screenInUse } from '../main/agent/screen'
import { terminalConnCount } from '../main/agent/terminal'
import { closeBoxServers } from '../main/mcp'
import { boxImageBuilding, ensureBoxContainer, runDockerRaw, sandboxMode, sandboxNetwork } from '../main/sandbox'
import { appleOtherRunningFromLsJson, applePsArgv, appleStopArgv } from '../main/sandbox/apple-container-argv'
import { appleContainerEngine, boxNetworkGateway } from '../main/sandbox/apple-container-engine'
import { hostHasAddress, initBoxNetwork } from '../main/sandbox/box-network'
import { refreshBoxRuntime } from '../main/sandbox/box-runtime'
import { BOX_CONTAINER } from '../main/sandbox/docker-argv'
import { activeBoxEngine, engineProbeDeps, refreshAutoEngine, startAppleService } from '../main/sandbox/engine'
import { runningShellJobsAll } from '../main/store/shell-jobs'

export function wireBoxNetwork(database: DatabaseSync): void {
  initBoxNetwork({
    applies: () => sandboxMode() === 'box' && sandboxNetwork() === 'bridge' && activeBoxEngine()?.id === 'apple-container',
    gateway: boxNetworkGateway,
    hasAddress: hostHasAddress,
    boxRunning: async () => (await refreshBoxRuntime()).state === 'running',
    busy: requester =>
      [...running.keys()].some(id => id !== requester) ||
      runningShellJobsAll(database).some(job => job.mode === 'box') ||
      terminalConnCount() > 0 || screenInUse() || boxImageBuilding(),
    otherContainers: async () => {
      const ls = await runDockerRaw(applePsArgv(), { timeoutMs: 15_000 }).catch(() => null)
      return ls?.exitCode === 0 ? appleOtherRunningFromLsJson(ls.stdout, BOX_CONTAINER) : null
    },
    closeIdle: async () => {
      closeBoxServers()
      await closeAllBrowsers()
      await closeBrowserProxyGateway()
    },
    stopBox: async () => {
      const r = await runDockerRaw(appleStopArgv(BOX_CONTAINER), { timeoutMs: 60_000 })
      if (r.exitCode !== 0) throw new Error(`container stop: ${r.stderr.trim() || `exit ${r.exitCode}`}`)
    },
    startBox: ensureBoxContainer,
    restartEngine: async () => {
      const stop = await engineProbeDeps.runCli(appleContainerEngine.command(), ['system', 'stop'], 60_000)
      if (stop.exitCode !== 0) throw new Error(`container system stop: ${stop.stderr.trim() || `exit ${stop.exitCode}`}`)
      const start = await startAppleService()
      await refreshAutoEngine().catch(() => undefined)
      if (start?.exitCode !== 0) throw new Error(`container system start: ${start?.stderr.trim() || 'no answer'}`)
    }
  })
}
