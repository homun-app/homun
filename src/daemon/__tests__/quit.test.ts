// The engine's side of a quit: who counts as working, what stops and in which order, and
// what the bots find at the next start. Runner and commands of the computer are fake.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../test-tmp'

const { setDataDir, dataDir, db, setSetting, createAgent } = await import('../../main/store/db')
const { setDockerRunnerForTests } = await import('../../main/sandbox')
const { initBoxRuntime, resetBoxRuntimeForTests } = await import('../../main/sandbox/box-runtime')
const { BOX_CONTAINER } = await import('../../main/sandbox/docker-argv')
const { running } = await import('../../main/agent/turn/shared')
const { createShellJob, getShellJob } = await import('../../main/store/shell-jobs')
const { stopMacShells, settleShellsAtQuit, runForegroundShell } = await import('../../main/agent/shells')
const { workingNow, stopBotsComputer, quitForGood } = await import('../quit')

const cli: string[] = []
let state = 'running'
let stopExit = 0
let bot = ''

beforeAll(() => {
  setDataDir(mkdtempSync(join(TEST_TMP_BASE, 'sandbot-quit-')))
  db()
  setSetting('sandbox.mode', 'box')
  setSetting('sandbox.engine', 'apple-container')
  const runner = async (argv: string[]) => {
    cli.push(argv.join(' '))
    if (argv[0] === 'ls') return { stdout: JSON.stringify([{ id: BOX_CONTAINER, configuration: { id: BOX_CONTAINER }, status: { state } }]), stderr: '', exitCode: 0, signal: null }
    return { stdout: '', stderr: 'refused', exitCode: stopExit, signal: null }
  }
  setDockerRunnerForTests(runner)
  initBoxRuntime({ emit: () => undefined, run: runner, boxMode: () => true })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  bot = createAgent('Marta', '').id
})
beforeEach(() => {
  cli.length = 0
  state = 'running'
  stopExit = 0
  running.clear()
  db().exec('DELETE FROM shell_jobs')
  resetBoxRuntimeForTests()
})
afterAll(() => {
  setDockerRunnerForTests(null)
  vi.restoreAllMocks()
  rmSync(dataDir(), { recursive: true, force: true })
})

const shell = (id: string, mode: 'host' | 'box', pid: number | null = null) =>
  createShellJob(db(), { id, agent_id: bot, command: 'build', secret_names: [], mode, pid, log_path: `${id}.log`, started_at: 1 })

describe('who is working', () => {
  it('a turn, a command left running and a helper, each under the name of the bot', () => {
    expect(workingNow(db())).toEqual({ working: false, names: [] })
    shell('sh-1', 'box')
    expect(workingNow(db())).toEqual({ working: true, names: ['Marta'] })
    db().prepare(`INSERT INTO subagents(id, parent_id, batch_id, title, brief, status, created_at, deadline_at)
      VALUES('sub-1', ?, 'b', 't', 'b', 'running', 1, 2)`).run(bot)
    running.set('sub-1', {} as never)
    expect(workingNow(db())).toEqual({ working: true, names: ['Marta'] })
  })
})

describe('the bots\' computer', () => {
  const stops = () => cli.filter((c) => c.startsWith('stop'))
  it('on: it is stopped by name, and nothing else is', async () => {
    expect(await stopBotsComputer()).toBe(true)
    expect(stops()).toEqual([`stop ${BOX_CONTAINER}`])
  })
  it('already off: nothing to do', async () => {
    state = 'stopped'
    expect(await stopBotsComputer()).toBe(true)
    expect(stops()).toEqual([])
  })
  it('a refusal is a failure, not a computer that is off', async () => {
    stopExit = 1
    await expect(stopBotsComputer()).rejects.toThrow('refused')
  })
})

describe('commands in progress', () => {
  it('a command on the Mac really dies', async () => {
    const child = spawn('/bin/sleep', ['60'], { detached: true, stdio: 'ignore' })
    const gone = new Promise((r) => child.once('exit', (_c, signal) => r(signal)))
    shell('sh-mac', 'host', child.pid!)
    await stopMacShells()
    expect(await gone).toBe('SIGTERM')
  })

  it('one left running is closed and its bot is told, without reading from the computer', async () => {
    shell('sh-box', 'box')
    const told: string[] = []
    const read = vi.fn(async () => null)
    await settleShellsAtQuit(true, { readBoxFile: read, enqueue: (_a, text) => { told.push(text) } })
    expect(getShellJob(db(), 'sh-box')).toMatchObject({ status: 'lost', notified: true })
    expect(told).toHaveLength(1)
    expect(told[0]).toContain('sh-box.log')
    expect(read).not.toHaveBeenCalled()
  })

  it('a computer that did not stop still has its commands', async () => {
    shell('sh-box', 'box')
    await settleShellsAtQuit(false, { enqueue: () => undefined })
    expect(getShellJob(db(), 'sh-box')!.status).toBe('running')
  })

  it('one its turn was waiting for wakes nobody: the turn resumes by itself', async () => {
    let release = (): void => undefined
    const held = new Promise<void>((r) => { release = r })
    const command = runForegroundShell(bot, 'make', {}, [], {}, {
      launch: async () => ({ ok: true, pid: null }), sleep: () => held, readBoxFile: async () => '0'
    })
    await vi.waitFor(() => expect(workingNow(db()).working).toBe(true))
    const told = vi.fn()
    await settleShellsAtQuit(true, { enqueue: told })
    expect(db().prepare('SELECT status, awaited FROM shell_jobs').get()).toEqual({ status: 'lost', awaited: 1 })
    expect(told).not.toHaveBeenCalled()
    release()
    await command
  })
})

describe('the order of a quit', () => {
  const steps = (log: string[], broken: string[] = []) => {
    const step = (name: string) => async () => {
      log.push(name)
      if (broken.includes(name)) throw Error(name)
    }
    return {
      freeze: () => { log.push('freeze') },
      finishWriting: step('writing'),
      stopMacCommands: step('commands'),
      stopComputer: async () => { await step('computer')(); return true },
      settleCommands: async (off: boolean) => { log.push(`settle ${off}`) },
      shutdown: () => { log.push('shutdown') }
    }
  }
  it('the turns freeze before the computer goes, so they do not take it for a fault', async () => {
    const log: string[] = []
    await quitForGood(steps(log))
    expect(log).toEqual(['freeze', 'writing', 'commands', 'computer', 'settle true', 'shutdown'])
  })
  it('whatever breaks, Homun closes', async () => {
    const log: string[] = []
    await quitForGood(steps(log, ['writing', 'commands', 'computer']))
    expect(log.slice(-2)).toEqual(['settle false', 'shutdown'])
  })
})
