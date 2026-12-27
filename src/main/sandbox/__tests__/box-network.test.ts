// The bots' network falls while their computer stays on: the gateway address
// leaves the Mac. Everything here is a fake machine, no container is touched.
import { beforeEach, describe, expect, it } from 'vitest'
import {
  initBoxNetwork, repairBoxNetwork, tickBoxNetwork, boxNetworkRepairDone, resetBoxNetworkForTests, type BoxNetworkDeps
} from '../box-network'
import { boxRuntime, initBoxRuntime, resetBoxRuntimeForTests, setBoxRuntime } from '../box-runtime'
import type { SandbotEvent } from '../../../shared/types'

const GATEWAY = '192.0.51.1'
let machine: {
  present: boolean; running: boolean; busy: boolean; others: string[] | null
  boxRestartHeals: boolean; engineRestartHeals: boolean
}
let steps: string[]
let events: SandbotEvent[]
let askedBy: Array<string | undefined>

beforeEach(() => {
  resetBoxNetworkForTests()
  resetBoxRuntimeForTests()
  machine = { present: false, running: true, busy: false, others: [], boxRestartHeals: true, engineRestartHeals: true }
  steps = []
  events = []
  askedBy = []
  initBoxRuntime({ emit: e => { events.push(e) }, run: async () => ({ stdout: '', stderr: '', exitCode: 0 }), boxMode: () => true, now: () => 1 })
  setBoxRuntime('running')
  const deps: BoxNetworkDeps = {
    applies: () => true,
    gateway: () => GATEWAY,
    hasAddress: () => machine.present,
    boxRunning: async () => machine.running,
    busy: requester => { askedBy.push(requester); return machine.busy },
    otherContainers: async () => machine.others,
    closeIdle: async () => { steps.push('close') },
    stopBox: async () => { steps.push('stop box') },
    startBox: async () => { steps.push('start box'); if (machine.boxRestartHeals) machine.present = true },
    restartEngine: async () => { steps.push('restart engine'); machine.boxRestartHeals = machine.engineRestartHeals },
    sleep: async () => undefined
  }
  initBoxNetwork(deps)
})

describe('fallen bot network', () => {
  it('comes back by itself when nobody is working', async () => {
    expect(await repairBoxNetwork()).toBe('ok')
    expect(steps).toEqual(['close', 'stop box', 'start box'])
    expect(boxRuntime().network).toBeUndefined()
    expect(events.some(e => e.type === 'box' && e.runtime.network?.kind === 'repairing')).toBe(true)
  })

  it('stops nothing while someone works, says so, then repairs on a later tick', async () => {
    machine.busy = true
    expect(await repairBoxNetwork()).toBe('waiting')
    expect(await repairBoxNetwork({ manual: true })).toBe('waiting')
    expect(steps).toEqual([])
    expect(boxRuntime().network).toEqual({ kind: 'waiting' })
    machine.busy = false
    await tickBoxNetwork()
    expect(steps).toEqual(['close', 'stop box', 'start box'])
    expect(boxRuntime().network).toBeUndefined()
  })

  it('restarts the engine only when the computer alone is not enough', async () => {
    machine.boxRestartHeals = false
    expect(await repairBoxNetwork()).toBe('ok')
    expect(steps).toEqual(['close', 'stop box', 'start box', 'restart engine', 'start box'])
  })

  it('asks before stopping other containers, and again if the list grew', async () => {
    machine.boxRestartHeals = false
    machine.others = ['postgres']
    expect(await repairBoxNetwork()).toBe('consent')
    expect(steps).not.toContain('restart engine')
    expect(boxRuntime().network).toEqual({ kind: 'consent', others: ['postgres'] })
    machine.others = ['postgres', 'redis']
    expect(await repairBoxNetwork({ manual: true, consented: ['postgres'] })).toBe('consent')
    expect(steps).not.toContain('restart engine')
    expect(await repairBoxNetwork({ manual: true, consented: ['postgres', 'redis'] })).toBe('ok')
    expect(steps).toContain('restart engine')
  })

  it('never restarts the engine when the other containers cannot be read', async () => {
    machine.boxRestartHeals = false
    machine.others = null
    expect(await repairBoxNetwork()).toBe('failed')
    expect(steps).not.toContain('restart engine')
  })

  it('makes one automatic attempt per fault, then only the person can retry', async () => {
    machine.boxRestartHeals = machine.engineRestartHeals = false
    expect(await repairBoxNetwork()).toBe('failed')
    expect(boxRuntime().network).toEqual({ kind: 'failed' })
    const spent = steps.length
    await tickBoxNetwork()
    expect(await repairBoxNetwork({ requester: 'a' })).toBe('failed')
    expect(steps).toHaveLength(spent)
    machine.engineRestartHeals = true
    expect(await repairBoxNetwork({ manual: true })).toBe('ok')
    // healthy again: a new fault gets its own attempt
    machine.present = false
    expect(await repairBoxNetwork()).toBe('ok')
  })

  it('a retry asked while someone works still happens when they finish', async () => {
    machine.boxRestartHeals = machine.engineRestartHeals = false
    expect(await repairBoxNetwork()).toBe('failed')
    machine.engineRestartHeals = machine.busy = true
    expect(await repairBoxNetwork({ manual: true })).toBe('waiting')
    machine.busy = false
    await tickBoxNetwork()
    expect(boxRuntime().network).toBeUndefined()
  })

  it('leaves a computer that is off alone', async () => {
    machine.running = false
    expect(await repairBoxNetwork()).toBe('off')
    expect(steps).toEqual([])
    expect(boxRuntime().network).toBeUndefined()
  })

  it('repairs once for callers arriving together and holds new work meanwhile', async () => {
    let release = (): void => undefined
    const gate = new Promise<void>(r => { release = r })
    let held = true
    initBoxNetwork({
      applies: () => true, gateway: () => GATEWAY, hasAddress: () => machine.present, boxRunning: async () => true,
      busy: () => false, otherContainers: async () => [], closeIdle: async () => undefined,
      stopBox: async () => { steps.push('stop box'); await gate },
      // the repair itself goes through the same door as any other work
      startBox: async () => { await boxNetworkRepairDone(); machine.present = true },
      restartEngine: async () => undefined, sleep: async () => undefined
    })
    const both = Promise.all([repairBoxNetwork({ manual: true }), repairBoxNetwork({ requester: 'a' })])
    const work = boxNetworkRepairDone().then(() => { held = false })
    await new Promise(r => setTimeout(r, 5))
    expect(held).toBe(true)
    release()
    expect(await both).toEqual(['ok', 'ok'])
    await work
    expect(steps).toEqual(['stop box'])
  })

  it('does not count the asking bot as other work', async () => {
    await repairBoxNetwork({ requester: 'a' })
    expect(askedBy).toEqual(['a'])
  })
})
