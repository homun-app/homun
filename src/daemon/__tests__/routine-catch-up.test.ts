// A routine whose time passed while the computer was off or the bot was busy:
// one run as soon as possible, and it says that it is late.
import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../test-tmp'
import { createAgent, createRoutine, dataDir, db, getEntries, getRoutine, setDataDir, setSetting, updateRoutine } from '../../main/store/db'
import { claimDueJobs, enqueueJob, requeueAllLeased, type Job } from '../../main/store/jobs'
import { lookupDate } from '../../main/agent/lookup-date'
import { makeJobRunner } from '../run-job'
import { tickScheduler } from '../scheduler'
import { lastScheduleRun } from '../routine-lateness'

const at = (day: number, time: string) => Date.parse(`2026-12-${String(day).padStart(2, '0')}T${time}:00+01:00`)
const DAILY = '0 9 * * *'
let agent = ''

beforeAll(() => {
  setDataDir(mkdtempSync(join(TEST_TMP_BASE, 'homun-catch-up-')))
  dataDir()
  setSetting('ui.activeLanguage', 'it')
  vi.useFakeTimers({ toFake: ['Date'] })
})
afterAll(() => {
  vi.useRealTimers()
  rmSync(dataDir(), { recursive: true, force: true })
})
beforeEach(() => {
  vi.setSystemTime(at(20, '12:00'))
  agent = createAgent('Bot', '').id
})
afterEach(() => db().exec('DELETE FROM jobs; DELETE FROM routines'))

const routine = (cron = DAILY, extra: { recoverWhenBusy?: boolean } = {}) => createRoutine(agent, 'Rassegna', 'fai la rassegna', cron, {
  timezone: 'Europe/Rome', trigger: { type: 'schedule', kind: 'cron', cron, ...extra }
})
/** As a row that was there before the update. */
const existing = (id: number) => db().prepare('UPDATE routines SET catch_up_since=NULL WHERE id=?').run(id)
const tick = (day: number, time: string) => {
  vi.setSystemTime(at(day, time))
  return tickScheduler(db(), () => {}, Date.now())
}
const notices = () => getEntries(agent).filter(e => e.kind === 'notice').map(e => e.content)
const occupy = () => {
  enqueueJob(db(), { agentId: agent, kind: 'user-message', payload: { text: 'x' }, runAt: Date.now(), now: Date.now() })
  claimDueJobs(db(), Date.now(), 86_400_000)
}
const free = () => db().exec("UPDATE jobs SET status='done' WHERE status='leased'")
async function run(job: Job) {
  const seen: { text: string; late?: unknown }[] = []
  await makeJobRunner(db(), (async (_id: string, text: string, _e: unknown, _i: unknown, opts: { extraMeta?: Record<string, unknown> }) => {
    seen.push({ text, late: opts.extraMeta?.routineLate })
  }) as never)(job, () => {})
  expect(seen).toHaveLength(1)
  return seen[0]!
}

describe('missed routine times', () => {
  it('runs once after days with the computer off, and says it is late', async () => {
    routine()
    const jobs = tick(24, '11:20')
    expect(jobs).toHaveLength(1)
    expect(tick(24, '11:21')).toEqual([])
    const { text, late } = await run(jobs[0]!)
    expect(late).toBe('09:00')
    expect(text).toMatch(/^\[recurring routine: Rassegna\] fai la rassegna\n\n\[This recurring run started late: due at 09:00, started at 11:21 \(Europe\/Rome\), 2 h 21 min after its time\./)
  })

  it('names the day when the missed time is not of today', async () => {
    routine()
    expect((await run(tick(25, '00:30')[0]!)).late).toBe('gio 24 dic, 09:00')
  })

  it('skips a missed time when the next is near, says so, and is on time for that one', async () => {
    routine()
    expect(tick(24, '08:40')).toEqual([])
    expect(notices()).toEqual(['Routine "Rassegna" saltata: era prevista mer 23 dic, 09:00 e la prossima parte a breve (09:00).'])
    expect(tick(24, '08:41')).toEqual([])
    const jobs = tick(24, '09:00')
    expect(jobs).toHaveLength(1)
    expect((await run(jobs[0]!)).late).toBeUndefined()
    expect(notices()).toHaveLength(1)
  })

  it('scales the window for a frequent routine', () => {
    routine('0 * * * *')
    expect(tick(24, '10:20')).toHaveLength(1)
    free(); db().exec('DELETE FROM jobs')
    expect(tick(24, '12:40')).toEqual([])
    routine('*/5 * * * *')
    expect(tick(24, '12:46')).toHaveLength(1)
  })

  it('waits for a busy bot and then runs once', async () => {
    routine('0 9,11 * * *')
    vi.setSystemTime(at(24, '08:59'))
    db().prepare('UPDATE routines SET last_run=?').run(Date.now())
    occupy()
    for (const time of ['09:00', '09:30', '11:00', '12:00']) expect(tick(24, time)).toEqual([])
    expect(notices()).toEqual([expect.stringContaining('in attesa')])
    free()
    const jobs = tick(24, '12:10')
    expect(jobs).toHaveLength(1)
    expect((await run(jobs[0]!)).late).toBe('11:00')
    expect(tick(24, '12:11')).toEqual([])
  })

  it('counts the time spent in the queue behind other work', async () => {
    routine()
    db().prepare('UPDATE routines SET last_run=?').run(at(23, '09:00'))
    const [job] = tick(24, '09:00')
    vi.setSystemTime(at(24, '09:40'))
    expect((await run(job!)).late).toBe('09:00')
  })

  it('does not repeat a run interrupted by a restart', () => {
    routine()
    db().prepare('UPDATE routines SET last_run=?').run(at(23, '09:00'))
    expect(tick(24, '09:00')).toHaveLength(1)
    claimDueJobs(db(), Date.now(), 120_000)
    // Same order as the daemon start: the check first, then the orphaned work.
    expect(tick(24, '09:10')).toEqual([])
    expect(requeueAllLeased(db())).toBe(1)
    expect(tick(24, '09:11')).toEqual([])
    expect(db().prepare("SELECT id FROM jobs WHERE kind='routine-run'").all()).toHaveLength(1)
  })

  it('leaves routines created before as they were', async () => {
    const r = routine()
    existing(r.id)
    const jobs = tick(24, '08:40')
    expect(jobs).toHaveLength(1)
    const { text, late } = await run(jobs[0]!)
    expect([text, late]).toEqual(['[recurring routine: Rassegna] fai la rassegna', undefined])
    occupy()
    expect(tick(24, '09:00')).toEqual([])
    expect(notices()).toEqual([expect.stringContaining('saltata: il bot è occupato')])
    free()
    expect(tick(24, '09:01')).toEqual([])
    updateRoutine(r.id, { enabled: 0 })
    updateRoutine(r.id, { enabled: 1, title: 'Altra' })
    expect(getRoutine(r.id)!.catch_up_since).toBeNull()
  })

  it('does not mark the routines of a profile that is updated', async () => {
    const r = routine()
    db().exec('ALTER TABLE routines DROP COLUMN catch_up_since')
    vi.resetModules()
    const updated = await import('../../main/store/db')
    updated.setDataDir(dataDir())
    try {
      expect(updated.getRoutine(r.id)!.catch_up_since).toBeNull()
      expect(updated.createRoutine(agent, 'Nuova', 'x', DAILY).catch_up_since).toBe(0)
    } finally {
      updated.db().close()
      vi.resetModules()
    }
  })

  it('respects the switch turned off on a new routine', () => {
    routine(DAILY, { recoverWhenBusy: false })
    vi.setSystemTime(at(24, '08:59'))
    occupy()
    expect(tick(24, '09:00')).toEqual([])
    free()
    expect(tick(24, '09:01')).toEqual([])
    expect(notices()).toEqual([expect.stringContaining('saltata: il bot è occupato')])
  })

  it('does not owe a time that passed during a pause or before a new schedule, but does after an absence', () => {
    const r = routine()
    updateRoutine(r.id, { enabled: 0 })
    vi.setSystemTime(at(24, '12:00'))
    updateRoutine(r.id, { enabled: 1 })
    expect(tick(24, '12:01')).toEqual([])
    updateRoutine(r.id, { trigger: { type: 'schedule', kind: 'cron', cron: '0 8 * * *' } })
    expect(tick(24, '12:02')).toEqual([])
    updateRoutine(r.id, { enabled: 0, paused_for_away: 1 })
    vi.setSystemTime(at(26, '12:00'))
    updateRoutine(r.id, { enabled: 1, paused_for_away: 0 })
    expect(tick(26, '12:01')).toHaveLength(1)
  })

  it('finds the last of many times in a burst', () => {
    const r = { ...routine('*/7 9 * * *') }
    expect(lastScheduleRun(r, at(20, '12:00'), at(24, '20:00'))).toBe(at(24, '09:56'))
    expect(lastScheduleRun(r, at(24, '09:56'), at(24, '20:00'))).toBeNull()
  })

  it('keeps the date the routine asks about readable', async () => {
    const r = routine()
    updateRoutine(r.id, { prompt: 'cerca hotel per il 3 gennaio' })
    const { text } = await run(tick(24, '11:20')[0]!)
    expect(lookupDate(text, Date.now(), 'Europe/Rome')?.label).toBe('03/01/2027')
  })
})
