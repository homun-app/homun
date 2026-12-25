// Adapted from the offline dual timer probe. One process per phase.
import { expect, it, vi } from 'vitest'
import { writeFileSync } from 'node:fs'
import { modelloFinto } from '../lib/modello-finto.mjs'
import { db, setDataDir, createAgent, updateAgent, createRoutine, listRoutines,
  getEntries, allHeldOutbox, setSetting } from '../../src/main/store/db'
import { claimDueJobs, requeueAllLeased, listJobs } from '../../src/main/store/jobs'
import { nextScheduleRun } from '../../src/daemon/triggers'
import { runSchedulerCheck } from '../../src/daemon/scheduler'
import { makeJobRunner } from '../../src/daemon/run-job'
import { JobWorker } from '../../src/daemon/worker'
import { deliverDueHeld, deliverHeldForAgent } from '../../src/daemon/outbox'
import type { SandbotEvent } from '../../src/shared/types'

it('resumes interrupted jobs and releases the original replies once', async () => {
  const phase = Number(process.env.PHASE)
  const root = process.env.HOMUN_BUILD_ROOT
  expect(process.cwd()).toBe(root + '/work')
  const dir = root + '/queue-case'
  setDataDir(dir)
  const base = Date.UTC(2026, 11, 21, 5)
  let now = base + [0, 1000, 10000, 64000, 90000, 9900000, 9960000][phase]
  const calls: string[] = []
  const model = modelloFinto({ inspectMessages: (messages: unknown) => {
    const name = JSON.stringify(messages).includes('ORDER-A') ? 'A' : 'B'
    calls.push(name)
    now += name === 'A' ? 1200 : 3400
    model.script.push({ text: 'Delivery ' + name })
  } })
  model.mode = 'tools'
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => now)
  const d = db()
  try {
    const port = await model.avvia()
    setSetting('providers', [{ id: 'offline', name: 'Offline', enabled: true,
      kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:' + port + '/v1', apiKey: 'fixture' }])
    setSetting('userTimeZone', 'Europe/Rome')
    if (phase === 1) {
      for (const [minute, name] of ['A', 'B'].entries()) {
        const who = createAgent(name, 'Test').id
        updateAgent(who, { providerId: 'offline', model: 'finto' })
        const r = createRoutine(who, name, 'ORDER-' + name, minute + ' 6 * * *', { timezone: 'Europe/Rome' })
        d.prepare('UPDATE routines SET created_at=? WHERE id=?').run(base - 120000, r.id)
      }
      const due = listRoutines().map(r => [r.id, nextScheduleRun(r, r.created_at)])
      writeFileSync(dir + '/due.json', JSON.stringify(due))
    }
    const resume = phase === 2 || phase === 4
    expect(requeueAllLeased(d)).toBe(resume ? 1 : 0)
    runSchedulerCheck(d, () => {}, now)
    const signals: number[] = []
    const hidden: number[] = []
    const emit = (event: SandbotEvent) => {
      if (event.type === 'entries') {
        for (const row of event.entries) {
          if (row.kind !== 'send-message') continue
          // The renderer suppresses held entries until outbox release.
          const target = row.meta?.held === true ? hidden : signals
          target.push(row.id)
        }
      }
    }
    if (phase === 1 || phase === 3) {
      // Leave a committed lease behind before the model or activity starts.
      const claimed = claimDueJobs(d, now, 120000)
      expect(claimed.map(j => [j.payload.title, j.attempts])).toEqual([[phase === 1 ? 'A' : 'B', 1]])
    } else {
      const worker = new JobWorker(d, { now: () => now, runJob: makeJobRunner(d) }, emit)
      worker.tick()
      await worker.drain()
    }
    if (phase === 5) {
      const held = allHeldOutbox()
      expect(held).toHaveLength(2)
      d.exec('CREATE TEMP TRIGGER fail_release BEFORE UPDATE ON entries WHEN OLD.id=' +
        Number(held[0].entry_id) + " AND json_extract(OLD.meta,'$.held')=1 BEGIN SELECT RAISE(IGNORE); END")
    }
    deliverDueHeld(emit, now, () => 0)
    for (const r of listRoutines()) {
      if (phase === 6) expect(deliverHeldForAgent(r.agent_id, emit, { now, lastSeen: 0 })).toEqual([])
      const entries = getEntries(r.agent_id)
      const done = phase >= (r.title === 'A' ? 2 : 4)
      expect(entries.filter(e => e.meta?.turnEnd).map(e => e.meta.turnEnd)).toEqual(done ? ['FINISHED'] : [])
      expect(entries.filter(e => e.kind === 'send-message')).toHaveLength(done ? 1 : 0)
    }
    expect(calls).toEqual(phase === 2 ? ['A'] : phase === 4 ? ['B'] : [])
    const held = allHeldOutbox().map(o => o.entry_id)
    expect(held).toHaveLength([0, 0, 1, 1, 2, 1, 0][phase])
    const jobs = listJobs(d).map(j => [j.id, j.status, j.attempts])
    writeFileSync(dir + '/' + phase + '.json', JSON.stringify({ jobs, calls, signals, hidden, held }))
  } finally {
    clock.mockRestore()
    model.chiudi()
    d.close()
  }
}, 20000)
