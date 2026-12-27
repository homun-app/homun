// The bots' computer can stay on while its network is gone: the gateway
// address leaves the Mac, the browser loses its only way out, and nothing
// brings it back until the computer (or Apple's engine) restarts.
// This module notices that and repairs it: one automatic attempt per fault,
// never while somebody works, never stopping other containers unasked.
import { AsyncLocalStorage } from 'node:async_hooks'
import { networkInterfaces } from 'node:os'
import { boxRuntime, setBoxNetwork } from './box-runtime'

export interface BoxNetworkDeps {
  /** Only Apple's engine, in box mode, with the bridged network. */
  applies: () => boolean
  /** Address of the bots' network on the Mac; null when not read yet. */
  gateway: () => string | null
  hasAddress: (ip: string) => boolean
  boxRunning: () => Promise<boolean>
  /** Work that stopping the computer would interrupt, leaving out the asking bot's own turn. */
  busy: (requester?: string) => boolean
  /** Names of the other running containers; null when the list cannot be read. */
  otherContainers: () => Promise<string[] | null>
  /** Close idle browsers, connector processes and the proxy listener. */
  closeIdle: () => Promise<void>
  stopBox: () => Promise<void>
  startBox: () => Promise<void>
  restartEngine: () => Promise<void>
  sleep?: (ms: number) => Promise<void>
}

export interface BoxNetworkRequest {
  /** The bot whose own turn needs the network. */
  requester?: string
  /** The person pressed the button: allows a new attempt after a failure. */
  manual?: boolean
  /** Containers the person agreed to stop. */
  consented?: string[]
}

/** off: the computer is not running, so a missing network is normal. */
export type BoxNetworkResult = 'ok' | 'off' | 'waiting' | 'consent' | 'failed'

/** The address appears a moment after the computer starts. */
const CONFIRM_MS = 1_500
const COMEBACK_POLL_MS = 500
const COMEBACK_POLLS = 20

export const hostHasAddress = (ip: string): boolean =>
  Object.values(networkInterfaces()).some(list => list?.some(a => a.address === ip))

let deps: BoxNetworkDeps | null = null
/** The attempt for the current fault was made; seeing the network again clears it. */
let spent = false
let inFlight: Promise<BoxNetworkResult> | null = null
let repairing: Promise<unknown> | null = null
const insideRepair = new AsyncLocalStorage<true>()

export function initBoxNetwork(d: BoxNetworkDeps): void {
  deps = d
}

export function resetBoxNetworkForTests(): void {
  deps = null
  spent = false
  inFlight = null
  repairing = null
}

/** The gateway is known and is not on this Mac. */
export function boxNetworkMissing(): boolean {
  if (!deps?.applies()) return false
  const ip = deps.gateway()
  return ip !== null && !deps.hasAddress(ip)
}

/** Work that needs the computer waits here, so it cannot start while the computer is being restarted. */
export async function boxNetworkRepairDone(): Promise<void> {
  if (repairing && !insideRepair.getStore()) await repairing.catch(() => undefined)
}

export async function repairBoxNetwork(req: BoxNetworkRequest = {}): Promise<BoxNetworkResult> {
  while (inFlight) {
    const result = await inFlight
    // Another caller's "somebody is working" may have meant this very bot
    if (result !== 'waiting' && result !== 'off') return result
  }
  inFlight = check(req).finally(() => { inFlight = null })
  return inFlight
}

/** Every daemon tick. Costs nothing while the network is there. */
export async function tickBoxNetwork(): Promise<void> {
  if (!boxNetworkMissing()) {
    if (boxRuntime().network) healthy()
    return
  }
  if (boxRuntime().state !== 'running' && !boxRuntime().network) return
  await repairBoxNetwork()
}

function healthy(): 'ok' {
  spent = false
  setBoxNetwork(null)
  return 'ok'
}

async function check(req: BoxNetworkRequest): Promise<BoxNetworkResult> {
  const d = deps
  if (!d || !boxNetworkMissing()) return healthy()
  const sleep = d.sleep ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms)))
  const known = boxRuntime().network?.kind
  if (req.manual) spent = false
  else {
    if (spent) return known === 'consent' ? 'consent' : failed()
    if (!await d.boxRunning()) {
      setBoxNetwork(null)
      return 'off'
    }
    await sleep(CONFIRM_MS)
    if (!boxNetworkMissing()) return healthy()
  }
  if (d.busy(req.requester)) {
    setBoxNetwork({ kind: 'waiting' })
    return 'waiting'
  }
  // From here to the assignment below nothing awaits: no work can slip in
  spent = true
  setBoxNetwork({ kind: 'repairing' })
  const run = insideRepair.run(true, () => repair(d, sleep, req.consented))
  repairing = run
  try {
    return await run
  } catch (e) {
    console.error('[box-network] repair failed:', e)
    return failed()
  } finally {
    repairing = null
  }
}

function failed(): 'failed' {
  setBoxNetwork({ kind: 'failed' })
  return 'failed'
}

async function repair(d: BoxNetworkDeps, sleep: (ms: number) => Promise<void>, consented?: string[]): Promise<BoxNetworkResult> {
  const back = async (): Promise<boolean> => {
    for (let i = 0; i < COMEBACK_POLLS; i++) {
      if (!boxNetworkMissing()) return true
      await sleep(COMEBACK_POLL_MS)
    }
    return false
  }
  console.warn('[box-network] the gateway is not on this Mac: restarting the bots\' computer')
  await d.closeIdle()
  if (!consented) {
    try {
      await d.stopBox()
      await d.startBox()
      if (await back()) return healthy()
    } catch (e) {
      console.error('[box-network] restarting the computer was not enough:', e)
    }
  }
  const others = await d.otherContainers()
  if (!others) return failed()
  if (others.some(name => !consented?.includes(name))) {
    setBoxNetwork({ kind: 'consent', others })
    return 'consent'
  }
  console.warn('[box-network] restarting the engine')
  await d.restartEngine()
  await d.startBox()
  return await back() ? healthy() : failed()
}
