// The daemon side of the network repair: what counts as work, which commands
// reach Apple's CLI and what the person's button does. Runner and CLI are fake.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../test-tmp'

const { setDataDir, dataDir, db } = await import('../../main/store/db')
const engine = await import('../../main/sandbox/engine')
const { setDockerRunnerForTests } = await import('../../main/sandbox')
const { setBoxNetworkGateway } = await import('../../main/sandbox/apple-container-engine')
const { initBoxRuntime, resetBoxRuntimeForTests, boxRuntime } = await import('../../main/sandbox/box-runtime')
const { repairBoxNetwork, resetBoxNetworkForTests } = await import('../../main/sandbox/box-network')
const { running } = await import('../../main/agent/turn/shared')
const { createShellJob, updateShellJob } = await import('../../main/store/shell-jobs')
const { setSetting } = await import('../../main/store/db')
const { BOX_CONTAINER } = await import('../../main/sandbox/docker-argv')
const { wireBoxNetwork } = await import('../box-network')
const { buildApiMethods } = await import('../api')

const cli: string[][] = []
let others: string[] = []
const entry = (id: string, state = 'running') => ({ id, configuration: { id }, status: { state } })

beforeAll(() => {
  setDataDir(mkdtempSync(join(TEST_TMP_BASE, 'sandbot-box-network-')))
  db()
  setSetting('sandbox.mode', 'box')
  setSetting('sandbox.engine', 'apple-container')
  setSetting('sandbox.network', 'bridge')
  // the computer never manages to start again: the repair must go all the way
  const runner = async (argv: string[]) => {
    cli.push(argv)
    if (argv[0] === 'ls') return { stdout: JSON.stringify([entry(BOX_CONTAINER), entry('asleep', 'stopped'), ...others.map(o => entry(o))]), stderr: '', exitCode: 0, signal: null }
    if (argv[0] === 'stop') return { stdout: '', stderr: '', exitCode: 0, signal: null }
    return { stdout: '', stderr: 'fake refusal', exitCode: 1, signal: null }
  }
  setDockerRunnerForTests(runner)
  engine.engineProbeDeps.runCli = async (_file, argv) => { cli.push(argv); return { stdout: '', stderr: '', exitCode: 0 } }
  initBoxRuntime({ emit: () => undefined, run: runner, boxMode: () => true })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})
beforeEach(() => {
  cli.length = 0
  others = []
  running.clear()
  resetBoxNetworkForTests()
  resetBoxRuntimeForTests()
  setBoxNetworkGateway('192.0.51.1') // not an address of this machine
  wireBoxNetwork(db())
})
afterAll(() => {
  setDockerRunnerForTests(null)
  setBoxNetworkGateway(null)
  vi.restoreAllMocks()
  rmSync(dataDir(), { recursive: true, force: true })
})

const stops = () => cli.filter(a => a.includes('stop')).map(a => a.join(' '))

describe('repair of the bots\' network, daemon side', () => {
  it('a turn or a background command keeps the computer on; the asking bot does not', async () => {
    running.set('b', {} as never)
    expect(await repairBoxNetwork({ requester: 'a' })).toBe('waiting')
    running.clear()
    createShellJob(db(), { id: 'sh-1', agent_id: 'b', command: 'build', secret_names: [], mode: 'box', pid: null, log_path: 'x.log', started_at: 1 })
    expect(await repairBoxNetwork()).toBe('waiting')
    expect(stops()).toEqual([])
    updateShellJob(db(), 'sh-1', { status: 'done' as never })
    running.set('a', {} as never)
    others = ['postgres']
    expect(await repairBoxNetwork({ requester: 'a' })).toBe('consent')
    expect(stops()).toEqual([`stop ${BOX_CONTAINER}`])
  })

  it('names the running containers and stops the engine only with that consent', async () => {
    others = ['postgres']
    expect(await repairBoxNetwork()).toBe('consent')
    expect(boxRuntime().network).toEqual({ kind: 'consent', others: ['postgres'] })
    expect(stops()).not.toContain('system stop')
    const api: Record<string, (p: unknown[]) => unknown> = buildApiMethods(() => undefined, { poke: () => undefined } as never)
    expect(await api['box:network-repair']!([['postgres']])).toEqual({ ok: true })
    await vi.waitFor(() => expect(boxRuntime().network).toEqual({ kind: 'failed' }), { timeout: 5_000 })
    expect(stops()).toContain('system stop')
    expect(cli.map(a => a.join(' '))).toContain('system start --disable-kernel-install')
  })
})
