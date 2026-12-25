import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../test-tmp'
import { appendEntry, createAgent, createRoutine, db, getEntries, getSetting, listAgents,
  listRoutines, setDataDir, setSetting, updateRoutine } from '../../main/store/db'
import { claimDueJobs, completeJob, listJobs } from '../../main/store/jobs'
import { buildApiMethods } from '../api'
import { createPresence, LAST_SEEN_SETTING, LOOKAROUND_LAST_SETTING } from '../presence'
import { enqueueRoutineRun } from '../scheduler'
import { enqueueUserMessage } from '../enqueue'
import type { JobWorker } from '../worker'

const dir = mkdtempSync(join(TEST_TMP_BASE, 'return-signal-'))
beforeAll(() => setDataDir(dir))
afterAll(() => { db().close(); rmSync(dir, { recursive: true, force: true }) })

it.each(['active', 'typing', 'viewing', 'tick-first', 'retry'])('checks the absence before replacing lastSeen (%s)', async mode => {
  db().exec('DELETE FROM jobs; DELETE FROM routines; DELETE FROM entries; DELETE FROM chat_receipts')
  const main = createAgent('Main').id
  const other = createAgent('Other').id
  const active = createRoutine(other, 'Return', 'Check', '', { trigger: { type: 'presence_return' } })
  const manual = createRoutine(main, 'Manual', 'Check', '0 9 * * *')
  updateRoutine(manual.id, { enabled: 0 })
  let now = Date.now()
  setSetting('mainAgentId', other)
  setSetting('awayPauseDays', 1)
  setSetting('minAwayHours', mode === 'tick-first' ? 48 : 12)
  setSetting(LAST_SEEN_SETTING, 0)
  setSetting(LOOKAROUND_LAST_SETTING, 0)
  const emit = vi.fn()
  const presence = createPresence({ now: () => now, emit, getSetting, setSetting, listAgents,
    listRoutines, updateRoutine,
    appendSystemSend: (agentId, message, meta) => {
      appendEntry({ agentId, kind: 'send-message', role: 'assistant', content: 'fixture', meta: { message, ...meta } })
    },
    enqueueLookaround: id => { enqueueUserMessage(db(), id, 'fixture', undefined, emit, undefined, 'LOOK_AROUND') },
    enqueueRoutineRun: (routine, event) => { enqueueRoutineRun(db(), routine, now, event) },
    pokeWorker: vi.fn() })
  const api = buildApiMethods(emit, { poke: vi.fn() } as unknown as JobWorker, undefined, presence)
  await api['presence:signal']!(['active'])
  expect(listJobs(db())).toHaveLength(0)
  setSetting('mainAgentId', main)
  now += 86_400_000
  if (mode === 'retry') {
    db().exec('CREATE TEMP TRIGGER ignore_pause BEFORE UPDATE OF enabled ON routines BEGIN SELECT RAISE(IGNORE); END')
    try {
      expect(() => presence.onSignal('active')).toThrow('Could not pause')
      expect(presence.lastSeen()).toBe(now - 86_400_000)
      expect(listJobs(db())).toHaveLength(0)
    } finally {
      db().exec('DROP TRIGGER ignore_pause')
    }
  }
  if (mode === 'tick-first') expect(presence.maybePauseForAway()).toBe(1)
  if (mode === 'viewing') await api['presence:viewing']!([other])
  else await api['presence:signal']!([mode === 'typing' ? 'typing' : 'active'])
  await api['presence:signal']!(['typing'])
  expect(listRoutines(other)[0]).toMatchObject({ enabled: 0, paused_for_away: 1 })
  expect(listJobs(db()).filter(job => job.kind === 'routine-run')).toHaveLength(0)
  expect(listJobs(db()).filter(job => job.kind === 'user-message')).toHaveLength(mode === 'tick-first' ? 0 : 1)
  const wakeups = () => listJobs(db()).filter(job => job.payload.initiator === 'LOOK_AROUND')
  expect(wakeups().map(job => job.agent_id)).toEqual(mode === 'tick-first' ? [] : [main])
  expect(getEntries(other)).toHaveLength(0)
  const cards = getEntries(main).filter(entry => entry.meta?.awayResume)
  expect(cards).toHaveLength(1)
  expect(await api['widget:respond']!([main, cards[0]!.id, 'resume-away'])).toEqual({ ok: true })
  expect(listRoutines(main)[0]?.enabled).toBe(0)
  expect(listRoutines(other)[0]?.enabled).toBe(1)
  expect(listJobs(db()).filter(job => job.kind === 'routine-run')).toHaveLength(0)
  if (mode === 'tick-first') {
    // The answer is a user job. A pending human turn deliberately blocks
    // look-around, so let it finish before simulating a later return.
    const jobs = claimDueJobs(db(), now, 30_000)
    expect(jobs).toHaveLength(1)
    expect(jobs[0]).toMatchObject({ agent_id: main, kind: 'user-message' })
    expect(completeJob(db(), jobs[0]!, now)).toBe(true)
  }
  setSetting('minAwayHours', 1)
  now += 3_600_000
  await api['presence:signal']!(['active'])
  const runs = listJobs(db()).filter(job => job.kind === 'routine-run')
  expect(runs).toHaveLength(1)
  expect(wakeups().map(job => job.agent_id)).toEqual([main])
  expect(runs[0]).toMatchObject({ agent_id: other, payload: { routineId: active.id, event: { source: 'presence_return', at: now } } })
})
