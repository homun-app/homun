import { stubApiMethod } from '../../__tests__/render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { changeSetting, muteBot } from '../change-setting'
import { sendForm } from '../send-form'

const ends = () => ({ close: vi.fn(), failed: vi.fn(), lost: vi.fn(), saved: vi.fn() })

describe('a form that saves', () => {
  it('closes itself, and leaves alone the one opened while it was saving', async () => {
    const here = ends(), left = ends()
    await sendForm(() => false, async () => undefined, here)
    expect([here.close, here.saved].map((f) => f.mock.calls.length)).toEqual([1, 1])
    let gone = false
    await sendForm(() => gone, async () => { gone = true }, left)
    expect([left.close, left.saved].map((f) => f.mock.calls.length)).toEqual([0, 1])
  })
  it('says a failure where the person can still read it', async () => {
    const no = () => Promise.reject(new Error('no'))
    const here = ends(), left = ends()
    await sendForm(() => false, no, here)
    await sendForm(() => true, no, left)
    expect([here.failed, here.lost, here.close, here.saved].map((f) => f.mock.calls.length)).toEqual([1, 0, 0, 0])
    expect([left.failed, left.lost, left.close, left.saved].map((f) => f.mock.calls.length)).toEqual([0, 1, 0, 0])
  })
})

describe('two changes to the same setting close together', () => {
  it('both remain, and a failed one does not stop the next', async () => {
    const saved: Record<string, unknown> = {}
    let fail = false
    const later = () => new Promise((r) => setTimeout(r, 1))
    stubApiMethod('settingsGet', async (...[key, fallback]) => { await later(); return saved[String(key)] ?? fallback })
    stubApiMethod('settingsSet', async (...[key, value]) => { await later(); if (fail) { fail = false; throw new Error('no') } saved[String(key)] = value })
    await Promise.all([muteBot('a', true), muteBot('b', true), muteBot('a', false), muteBot('c', true)])
    expect(saved['notifications.disabledAgents']).toEqual(['b', 'c'])
    fail = true
    const lost = changeSetting<number>('n', 0, (n) => n + 1), kept = changeSetting<number>('n', 0, (n) => n + 10)
    await expect(lost).rejects.toThrow()
    expect(await kept).toBe(10)
  })
})
