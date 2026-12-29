// The person quit Homun: bots, routines, commands and the bots' computer stop, and the
// work in progress stays in the queue for the next start. An update takes the other way
// out (daemon:restart), which leaves the computer on because Homun is back in seconds.
import type { DatabaseSync } from 'node:sqlite'
import { closeAllBrowsers } from '../main/agent/browser'
import { running } from '../main/agent/turn/shared'
import { closeBoxServers } from '../main/mcp'
import { runDockerRaw } from '../main/sandbox'
import { refreshBoxRuntime, setBoxRuntime } from '../main/sandbox/box-runtime'
import { BOX_CONTAINER } from '../main/sandbox/docker-argv'
import { activeBoxEngine } from '../main/sandbox/engine'
import { listAgents } from '../main/store/db'
import { runningShellJobsAll } from '../main/store/shell-jobs'

/** Who is working: turns in progress and commands left running. A helper counts as the bot that called it. */
export function workingNow(database: DatabaseSync): { working: boolean; names: string[] } {
  const ids = new Set([...running.keys(), ...runningShellJobsAll(database).map((job) => job.agent_id)])
  const parentOf = database.prepare('SELECT parent_id FROM subagents WHERE id = ?')
  const names = new Map(listAgents().map((a) => [a.id, a.name]))
  const found = new Set<string>()
  for (const id of ids) {
    const parent = (parentOf.get(id) as { parent_id: string } | undefined)?.parent_id
    const name = names.get(parent ?? id)
    if (name) found.add(name)
  }
  return { working: ids.size > 0, names: [...found] }
}

const BROWSERS_MS = 5_000
const BOX_STOP_MS = 20_000

/** Stops the bots' computer. True when it is certainly off. */
export async function stopBotsComputer(): Promise<boolean> {
  const engine = activeBoxEngine()
  if (!engine) return false
  const { state } = await refreshBoxRuntime()
  if (state !== 'running') return state === 'stopped' || state === 'missing'
  closeBoxServers()
  await Promise.race([
    closeAllBrowsers().catch(() => undefined),
    new Promise((r) => { setTimeout(r, BROWSERS_MS).unref() })
  ])
  const stop = await runDockerRaw(engine.argv.stop(BOX_CONTAINER), { timeoutMs: BOX_STOP_MS })
  if (stop.exitCode !== 0) throw new Error(`computer not stopped: ${stop.stderr.trim() || `exit ${stop.exitCode}`}`)
  setBoxRuntime('stopped')
  return true
}

export interface QuitSteps {
  /** No new work, and the turns in progress write nothing more: they resume from here. */
  freeze(): void
  /** A copy or a change of the chats' protection must not be cut in half. */
  finishWriting(): Promise<unknown>
  stopMacCommands(): Promise<void>
  stopComputer(): Promise<boolean>
  /** The commands that died with the computer are closed, and their bots will be told. */
  settleCommands(computerOff: boolean): Promise<void>
  shutdown(): void
}

/** The steps in order. One that fails is logged and never keeps Homun from closing. */
export async function quitForGood(steps: QuitSteps): Promise<void> {
  const attempt = async <T>(name: string, run: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await run()
    } catch (e) {
      console.error(`[sandbotd] quit, ${name}:`, e instanceof Error ? e.message : e)
      return fallback
    }
  }
  steps.freeze()
  await attempt('writing', async () => { await steps.finishWriting() }, undefined)
  await attempt('commands', steps.stopMacCommands, undefined)
  const off = await attempt('computer', steps.stopComputer, false)
  await attempt('closing commands', () => steps.settleCommands(off), undefined)
  steps.shutdown()
}
