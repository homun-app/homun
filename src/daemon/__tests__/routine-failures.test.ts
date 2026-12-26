import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../test-tmp'
import type { SandbotEvent } from '../../shared/types'

const { setDataDir, dataDir, db, createRoutine, getRoutine, updateRoutine, setSetting, getEntries } = await import('../../main/store/db')
const { enqueueJob, getJobById } = await import('../../main/store/jobs')
const { pauseFailingRoutine } = await import('../routine-failures')

const AGENT = 'agent_f'
let events: SandbotEvent[] = []

beforeAll(() => { setDataDir(mkdtempSync(join(TEST_TMP_BASE, 'sandbot-routine-failures-'))); db() })
afterAll(() => rmSync(dataDir(), { recursive: true, force: true }))
beforeEach(() => {
  events = []
  db().exec('DELETE FROM jobs; DELETE FROM routines; DELETE FROM settings; DELETE FROM entries')
  setSetting('ui.activeLanguage', 'it')
})

/** One finished occurrence: null is a success, a string the error the queue kept. */
function occurrence(id: number, error: string | null): void {
  const job = enqueueJob(db(), { agentId: AGENT, kind: 'routine-run', payload: { routineId: id }, runAt: 1, now: 1 })!
  db().prepare('UPDATE jobs SET status=?, last_error=? WHERE id=?').run(error === null ? 'done' : 'failed', error, job.id)
  if (error !== null) pauseFailingRoutine(db(), getJobById(db(), job.id)!, e => events.push(e), 7)
}
const mk = (): number => createRoutine(AGENT, 'Listini', 'controlla', '0 8 * * *').id
const enabled = (id: number): boolean => Boolean(getRoutine(id)!.enabled)

it('pauses after five failures in a row, says why and notifies once', () => {
  const id = mk()
  for (let i = 0; i < 4; i++) occurrence(id, 'HTTP 402 insufficient credit')
  expect(enabled(id)).toBe(true)
  occurrence(id, 'HTTP 402 insufficient credit')
  expect(enabled(id)).toBe(false)
  const notice = getEntries(AGENT).filter(e => e.kind === 'notice')
  expect(notice).toHaveLength(1)
  expect(notice[0]!.content).toContain('Listini')
  expect(notice[0]!.content).toContain('credito')
  expect(events.filter(e => e.type === 'agent-notify')).toMatchObject([{ kind: 'needs-input', agentId: AGENT, at: 7 }])
})

it.each(['rate-limit', 'fetch failed', 'HTTP 503'])('never pauses for a passing fault (%s)', error => {
  const id = mk()
  for (let i = 0; i < 8; i++) occurrence(id, error)
  expect(enabled(id)).toBe(true)
  expect(events).toEqual([])
})

it('a success starts the count again, and so does turning the routine back on', () => {
  const id = mk()
  for (const error of ['x', 'x', 'x', 'x', null, 'x', 'x', 'x', 'x']) occurrence(id, error)
  expect(enabled(id)).toBe(true)
  occurrence(id, 'x')
  expect(enabled(id)).toBe(false)
  updateRoutine(id, { enabled: 1 })
  for (let i = 0; i < 4; i++) occurrence(id, 'x')
  expect(enabled(id)).toBe(true)
})
