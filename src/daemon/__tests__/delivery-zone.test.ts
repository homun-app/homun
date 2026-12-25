import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TEST_TMP_BASE } from '../../test-tmp'

async function open(dir: string) {
  vi.resetModules()
  const store = await import('../../main/store/db')
  store.setDataDir(dir)
  const connection = store.db()
  const { proposeDeliveryZone } = await import('../../main/agent/delivery-zone')
  const { deliverDueHeld } = await import('../outbox')
  return { store, connection, proposeDeliveryZone, deliverDueHeld }
}

const rome = { target: 'delivery_zone', action: 'update', timezone: 'Europe/Rome' }
const local = { ...rome, timezone: 'local' }
const windowConfig = {
  mode: 'morning',
  morning: { start: '08:30', end: '09:30' },
  working: { start: '10:00', end: '16:00' }
}
let h: Awaited<ReturnType<typeof open>>
let dir: string
let owner: string
let other: string
beforeEach(async () => {
  dir = mkdtempSync(join(TEST_TMP_BASE, 'delivery-zone-'))
  h = await open(dir)
  owner = h.store.createAgent('Synthetic coordinator').id
  other = h.store.createAgent('Synthetic reviewer').id
  h.store.setSetting('mainAgentId', owner)
  h.store.setSetting('userTimeZone', 'America/New_York')
  h.store.setSetting('deliveryWindow', windowConfig)
  h.store.setSetting('ui.activeLanguage', 'it')
})

afterEach(() => {
  if (h?.connection.isOpen) h.connection.close()
  rmSync(dir, { recursive: true, force: true })
})

async function reopen() {
  h.connection.close()
  h = await open(dir)
}

const zone = () => h.store.getSetting('userTimeZone', 'missing')
const otherSettings = () => h.connection.prepare("SELECT key,value FROM settings WHERE key <> 'userTimeZone' ORDER BY key").all()
const routines = () => h.connection.prepare('SELECT * FROM routines ORDER BY id').all()

it('applies the confirmed zone at the next outbox tick after restart, without moving routines or changing the window', async () => {
  h.store.createRoutine(owner, 'Morning', 'Synthetic A', '0 9 * * *', { timezone: 'Asia/Tokyo' })
  h.store.createRoutine(other, 'Paused', 'Synthetic B', '0 10 * * *', { timezone: '', enabled: 0 })
  const held = h.store.appendEntry({
    agentId: other, kind: 'send-message', role: 'assistant', content: 'Synthetic notice',
    meta: { held: true, message: { type: 'text', text: 'Synthetic notice' } }
  })
  const settingsBefore = otherSettings()
  const routinesBefore = routines()
  const now = Date.UTC(2026, 9, 26, 7, 45) // 08:45 Rome, outside the New York morning window.
  const emit = vi.fn()
  const tick = () => h.deliverDueHeld(emit, now, () => now)
  const proposal = h.proposeDeliveryZone(owner, { ...rome })
  expect(proposal?.message).toBeTruthy()
  expect(zone()).toBe('America/New_York')
  tick()
  expect(h.store.heldOutboxForAgent(other)).toMatchObject([{ entry_id: held.id }])
  expect(emit).not.toHaveBeenCalled()

  const check = vi.fn()
  expect(proposal!.commit(owner, { ...rome }, check)).toBe(true)
  expect(check).toHaveBeenCalled()
  expect(zone()).toBe('Europe/Rome')
  expect(h.store.heldOutboxForAgent(other)).toHaveLength(1)
  await reopen()
  expect(zone()).toBe('Europe/Rome')
  expect(otherSettings()).toEqual(settingsBefore)
  expect(routines()).toEqual(routinesBefore)
  tick()
  expect(h.store.heldOutboxForAgent(other)).toHaveLength(0)
  expect(h.store.getEntries(other).find(e => e.id === held.id)?.meta?.held).toBeFalsy()
  expect(emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'entries', agentId: other }))
  emit.mockClear()
  tick()
  expect(emit).not.toHaveBeenCalled()

  const restore = h.proposeDeliveryZone(owner, { ...local })
  expect(restore?.message).toBeTruthy()
  expect(zone()).toBe('Europe/Rome')
  expect(restore!.commit(owner, { ...local }, () => {})).toBe(true)
  await reopen()
  expect(zone()).toBe('')
  expect(h.proposeDeliveryZone(owner, local)).toBeNull()
  expect(otherSettings()).toEqual(settingsBefore)
  expect(routines()).toEqual(routinesBefore)
})

it('rejects invalid zones, extra fields, other actions, and unchanged settings before consent', () => {
  for (const input of [
    { ...rome, timezone: 'Invalid/Nowhere' },
    { ...rome, timezone: '' },
    { ...rome, timezone: 42 },
    { ...rome, timezone: 'America/New_York' },
    { ...rome, action: 'create' },
    { ...rome, target: 'routine' },
    { ...rome, schedule: '0 1 * * *' },
    { target: 'delivery_zone', action: 'update' }
  ]) {
    expect(h.proposeDeliveryZone(owner, input), JSON.stringify(input)).toBeNull()
  }
  expect(zone()).toBe('America/New_York')
})

it('binds confirmation to its owner, exact arguments and current setting', () => {
  for (const [agent, args] of [
    [other, { ...rome }],
    [owner, { ...local }],
    [owner, { ...rome, timezone: 'Asia/Tokyo' }],
    [owner, { ...rome, enabled: true }]
  ] as const) {
    const proposal = h.proposeDeliveryZone(owner, { ...rome })
    expect(proposal!.commit(agent, args, () => {})).toBe(false)
    expect(zone()).toBe('America/New_York')
  }
  const stale = h.proposeDeliveryZone(owner, { ...rome })
  h.store.setSetting('userTimeZone', 'Asia/Tokyo')
  expect(stale!.commit(owner, { ...rome }, () => {})).toBe(false)
  expect(zone()).toBe('Asia/Tokyo')
})

it('requires fresh consent after a failed final check or a change back to the original setting', () => {
  const interrupted = h.proposeDeliveryZone(owner, rome)!
  expect(() => interrupted.commit(owner, rome, () => { throw Error('Consent withdrawn') })).toThrow('Consent withdrawn')
  expect(zone()).toBe('America/New_York')
  expect(interrupted.commit(owner, rome, () => {})).toBe(false)
  const fresh = h.proposeDeliveryZone(owner, rome)!
  expect(fresh.commit(owner, rome, () => {})).toBe(true)
  h.store.setSetting('userTimeZone', 'America/New_York')
  expect(fresh.commit(owner, rome, () => {})).toBe(false)
  expect(zone()).toBe('America/New_York')
})

it('does not report success when the preference write is ignored', () => {
  const change = h.proposeDeliveryZone(owner, rome)!
  h.connection.exec(`CREATE TEMP TRIGGER ignore_delivery BEFORE UPDATE ON settings
    WHEN NEW.key='userTimeZone' BEGIN SELECT RAISE(IGNORE); END`)
  expect(change.commit(owner, rome, () => {})).toBe(false)
  expect(zone()).toBe('America/New_York')
})
