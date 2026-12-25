import { afterEach, expect, it, vi } from 'vitest'
import { followTheme, publishTheme, type UiTheme } from '../theme'

afterEach(() => vi.unstubAllGlobals())

function setup() {
  const toggle = vi.fn()
  const mq = { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }
  const channels = new Set<FakeChannel>()
  class FakeChannel {
    onmessage?: (event: { data: unknown }) => void
    constructor(readonly name: string) { channels.add(this) }
    postMessage(data: unknown) {
      for (const peer of channels) if (peer !== this && peer.name === this.name) peer.onmessage?.({ data })
    }
    close() { channels.delete(this) }
  }
  vi.stubGlobal('document', { documentElement: { classList: { toggle } } })
  vi.stubGlobal('window', { matchMedia: () => mq, BroadcastChannel: FakeChannel })
  return { toggle, mq, channels }
}

it('opens PiP with the saved theme, follows system changes only on system and cleans up', async () => {
  const { toggle, mq, channels } = setup()
  const stop = followTheme(async () => 'dark')
  await Promise.resolve()
  await Promise.resolve()
  expect(toggle).toHaveBeenLastCalledWith('dark', true)
  const changed = mq.addEventListener.mock.calls[0]![1]
  changed()
  expect(toggle).toHaveBeenLastCalledWith('dark', true)
  publishTheme('system')
  expect(toggle).toHaveBeenLastCalledWith('dark', false)
  mq.matches = true
  changed()
  expect(toggle).toHaveBeenLastCalledWith('dark', true)
  publishTheme('light')
  expect(toggle).toHaveBeenLastCalledWith('dark', false)
  stop()
  expect(mq.removeEventListener).toHaveBeenCalledWith('change', changed)
  expect(channels.size).toBe(0)
})

it('does not overwrite a newer theme with the stale startup value', async () => {
  const { toggle } = setup()
  let resolve!: (value: UiTheme) => void
  const stop = followTheme(() => new Promise<UiTheme>(done => { resolve = done }))
  publishTheme('dark')
  resolve('light')
  await Promise.resolve()
  await Promise.resolve()
  expect(toggle).toHaveBeenCalledTimes(1)
  expect(toggle).toHaveBeenCalledWith('dark', true)
  stop()
})
