import { running, midTurnDeliveries, type Running } from '../../main/agent/turn/shared'
import { beforeAll, afterAll, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../test-tmp'
import { appendEntry, createAgent, createRoutine, db, getEntries, getSetting, listAgents,
  listRoutines, setDataDir, setSetting, updateAgent, updateRoutine } from '../../main/store/db'
import { claimDueJobs, enqueueJob, listJobs, MAX_USER_MESSAGE_QUEUE } from '../../main/store/jobs'
import { buildApiMethods } from '../api'
import { createPresence } from '../presence'
import { JobWorker } from '../worker'

const dir = mkdtempSync(join(TEST_TMP_BASE, 'away-answer-'))
beforeAll(() => setDataDir(dir))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

function setup() {
  db().exec('DELETE FROM jobs; DELETE FROM routines; DELETE FROM entries; DELETE FROM chat_receipts')
  const agentId = createAgent('Alfa', '').id
  const add = (away: 0 | 1) => {
    const { id } = createRoutine(agentId, 'Test', 'Test', '0 0 1 1 *')
    updateRoutine(id, { enabled: 0, paused_for_away: away })
    return id
  }
  const paused = add(1)
  const manual = add(0)
  const card = appendEntry({
    agentId, kind: 'send-message', role: 'assistant', content: 'Resume?',
    meta: { awayResume: true, message: { type: 'widget', prompt: 'Resume?', options: [
      { label: 'Resume', value: 'resume-away' }, { label: 'Keep', value: 'keep-paused' }
    ] } }
  })
  const emit = vi.fn(() => db().isTransaction)
  const poke = vi.fn()
  const presence = createPresence({ now: Date.now, emit, getSetting, setSetting, listAgents,
    listRoutines, updateRoutine, appendSystemSend: vi.fn(), enqueueLookaround: vi.fn(),
    enqueueRoutineRun: vi.fn(), pokeWorker: vi.fn() })
  const api = buildApiMethods(emit, { poke } as unknown as JobWorker, undefined, presence)
  const answer = (value: string | string[] = 'resume-away') => api['widget:respond']!([agentId, card.id, value])
  const enabled = (id = paused) => listRoutines(agentId).find(r => r.id === id)?.enabled
  const response = () => getEntries(agentId).find(e => e.id === card.id)?.meta?.respondedValue
  const jobs = () => listJobs(db()).filter(j => j.agent_id === agentId)
  return { agentId, paused, manual, emit, poke, answer, enabled, response, jobs, api, card, presence }
}

it('does not resume again when an answered card is replayed after another absence', async () => {
  const s = setup()
  expect(await s.answer()).toEqual({ ok: true })
  expect(s.enabled()).toBe(1)
  expect(s.enabled(s.manual)).toBe(0)
  updateRoutine(s.paused, { enabled: 0, paused_for_away: 1 })
  expect(s.emit.mock.results.map(r => r.value)).toEqual([false, false])
  s.emit.mockClear()
  expect(await s.answer()).toEqual({ ok: false })
  expect(s.enabled()).toBe(0)
  expect(s.emit).not.toHaveBeenCalled()
  expect(s.poke).toHaveBeenCalledTimes(1)
  expect(s.jobs()).toHaveLength(1)
})

it('keeps the card open and routines paused when the queue refuses delivery', async () => {
  const s = setup()
  const now = Date.now()
  const queue = () => enqueueJob(db(), { agentId: s.agentId, kind: 'user-message', payload: { text: 'busy' }, runAt: now, now })
  queue()
  expect(claimDueJobs(db(), now + 1000, 120000).map(j => j.agent_id)).toEqual([s.agentId])
  for (let i = 0; i < MAX_USER_MESSAGE_QUEUE; i++) queue()
  expect(await s.answer()).toEqual({ ok: false })
  expect(s.enabled()).toBe(0)
  expect(s.response()).toBeUndefined()
  expect(s.poke).not.toHaveBeenCalled()
})

it('rejects conflicting choices without consuming the card', async () => {
  const s = setup()
  expect(await s.answer(['keep-paused', 'resume-away'])).toEqual({ ok: false })
  expect(await s.answer('keep-paused')).toEqual({ ok: true })
  expect(s.enabled()).toBe(0)
  expect(s.response()).toBe('keep-paused')
})

it.each(['answer', 'resume', 'receipt', 'chat-answer', 'job'])('rolls back an ignored %s write', async kind => {
  const s = setup()
  const chat = kind === 'receipt' || kind === 'chat-answer'
  const target = kind === 'job' ? 'INSERT ON jobs' :
    kind === 'answer' || kind === 'chat-answer' ? 'UPDATE OF meta ON entries' :
    kind === 'resume' ? 'UPDATE OF enabled ON routines' : 'INSERT ON chat_receipts'
  if (chat) appendEntry({ agentId: s.agentId, kind: 'event', role: 'system',
    content: 'waiting', meta: { turnEnd: 'AWAITING_USER' } })
  const send = async () => chat
    ? s.api['chat:send']!([s.agentId, 'Keep', undefined, undefined, 'reply']) : s.answer()
  db().exec('CREATE TEMP TRIGGER skip BEFORE ' + target + ' BEGIN SELECT RAISE(IGNORE); END')
  try {
    await expect(send()).rejects.toThrow()
  } finally { db().exec('DROP TRIGGER skip') }
  expect(s.response()).toBeUndefined()
  expect(s.jobs()).toHaveLength(0)
  expect(s.enabled()).toBe(0)
  expect(s.emit).not.toHaveBeenCalled()
  expect(s.poke).not.toHaveBeenCalled()
  expect(db().prepare('SELECT * FROM chat_receipts WHERE agent=?').get(s.agentId)).toBeUndefined()
  const id = await send()
  if (chat) expect(await send()).toBe(id)
  expect(s.jobs()).toHaveLength(1)
  expect(s.response()).toBe(chat ? 'Keep' : 'resume-away')
  expect(s.enabled()).toBe(chat ? 0 : 1)
})

it('keeps the accepted choice when the notification fails', async () => {
  const s = setup()
  s.emit.mockImplementationOnce(() => { throw Error('Disconnected') })
  expect(await s.answer()).toEqual({ ok: true })
  expect(await s.answer()).toEqual({ ok: false })
  expect(s.jobs()).toHaveLength(1)
  expect(s.enabled()).toBe(1)
  expect(s.poke).toHaveBeenCalledTimes(1)
})

it.each([true, false])('keeps rollback out of the running turn (approval=%s)', async approval => {
  const s = setup()
  const agentId = s.agentId
  const now = Date.now()
  enqueueJob(db(), { agentId, kind: 'user-message', payload: { text: 'busy' }, runAt: now, now })
  expect(claimDueJobs(db(), now + 1000, 120000).map(j => j.agent_id)).toEqual([s.agentId])
  const resolve = vi.fn()
  const run = { controller: new AbortController(), approvals: new Map() } as Running
  if (approval) {
    updateAgent(agentId, { status: 'paused-for-approval' })
    run.approvals.set('one', resolve)
    appendEntry({ agentId, kind: 'approval', role: 'system', content: 'Approve?',
      meta: { approvalId: 'one', status: 'pending' } })
  }
  running.set(agentId, run)
  try {
    const send = async () => approval ? s.answer()
      : s.api['chat:send']!([agentId, 'More context', undefined, undefined, 'steer'])
    const target = approval ? 'UPDATE OF enabled ON routines' : 'INSERT ON chat_receipts'
    db().exec('CREATE TEMP TRIGGER skip BEFORE ' + target + ' BEGIN SELECT RAISE(IGNORE); END')
    try { await expect(send()).rejects.toThrow() } finally { db().exec('DROP TRIGGER skip') }
    expect(run.controller.signal.aborted).toBe(false)
    expect(run.superseded).toBeUndefined()
    expect(resolve).not.toHaveBeenCalled()
    expect(midTurnDeliveries.has(agentId)).toBe(false)
    expect(s.jobs()).toHaveLength(1)
    if (approval) expect(getEntries(agentId).find(e => e.kind === 'approval')?.meta?.status).toBe('pending')
    await send()
    await send()
    expect(s.jobs()).toHaveLength(2)
    expect(s.poke).toHaveBeenCalledTimes(1)
    expect(run.controller.signal.aborted).toBe(approval)
    if (approval) {
      expect(resolve).toHaveBeenCalledExactlyOnceWith('superseded')
      expect(getEntries(agentId).find(e => e.kind === 'approval')?.meta?.status).toBe('superseded')
    } else {
      expect(midTurnDeliveries.get(agentId)).toMatchObject([{ text: 'More context' }])
    }
  } finally {
    running.delete(agentId)
    midTurnDeliveries.delete(agentId)
  }
})

it.each([false, true])('rejects older open return cards across bots (newer answered=%s)', async answered => {
  const s = setup()
  const agentId = createAgent('Beta', '').id
  const next = appendEntry({ agentId, kind: 'send-message', role: 'assistant', content: 'Resume?',
    meta: { ...s.card.meta } })
  if (answered) expect(await s.api['widget:respond']!([agentId, next.id, 'keep-paused'])).toEqual({ ok: true })
  s.poke.mockClear()
  expect(await s.answer()).toEqual({ ok: false })
  expect(s.response()).toBeUndefined()
  expect(getEntries(s.agentId).find(e => e.id === s.card.id)?.meta?.widgetDismissed).toBe(true)
  expect(s.enabled()).toBe(0)
  expect(s.jobs()).toHaveLength(0)
  expect(s.poke).not.toHaveBeenCalled()
  if (!answered) {
    expect(await s.api['widget:respond']!([agentId, next.id, 'resume-away'])).toEqual({ ok: true })
    expect(s.enabled()).toBe(1)
  }
  expect(s.enabled(s.manual)).toBe(0)
})

it.each(['chat', 'widget', 'away'])('preserves %s acceptance through a failed immediate claim', async channel => {
  const s = setup()
  const runJob = vi.fn(async () => {})
  const worker = new JobWorker(db(), { now: Date.now, runJob }, s.emit)
  const api = buildApiMethods(s.emit, worker, undefined, s.presence)
  const ordinary = appendEntry({ agentId: s.agentId, kind: 'send-message', role: 'assistant',
    content: 'Choose', meta: { message: s.card.meta?.message } })
  const send = async () => channel === 'chat'
    ? api['chat:send']!([s.agentId, 'More context', undefined, undefined, 'retry'])
    : api['widget:respond']!([s.agentId, channel === 'away' ? s.card.id : ordinary.id, 'resume-away'])
  db().exec("CREATE TEMP TRIGGER fail_claim BEFORE UPDATE OF status ON jobs WHEN NEW.status='leased' BEGIN SELECT RAISE(ABORT,'busy'); END")
  let result
  try { result = await send() } finally { db().exec('DROP TRIGGER fail_claim') }
  expect(s.jobs()).toHaveLength(1)
  expect(s.jobs()[0]?.status).toBe('queued')
  expect(result).toEqual(channel === 'chat' ? s.jobs()[0]?.id : { ok: true })
  expect(runJob).not.toHaveBeenCalled()
  expect(await send()).toEqual(channel === 'chat' ? result : { ok: false })
  worker.tick()
  await worker.drain()
  expect(runJob).toHaveBeenCalledTimes(1)
  expect(s.jobs().map(j => j.status)).toEqual(['done'])
  expect(s.enabled()).toBe(channel === 'away' ? 1 : 0)
})

it.each(['chat', 'widget'])('wakes the worker after a failed %s event', async channel => {
  const s = setup()
  const ordinary = appendEntry({ agentId: s.agentId, kind: 'send-message', role: 'assistant',
    content: 'Choose', meta: { message: s.card.meta?.message } })
  appendEntry({ agentId: s.agentId, kind: 'event', role: 'system', content: 'waiting',
    meta: { turnEnd: 'AWAITING_USER' } })
  s.emit.mockImplementationOnce(() => { throw Error('Disconnected') })
  const result = channel === 'chat'
    ? await s.api['chat:send']!([s.agentId, 'More context', undefined, undefined, 'retry'])
    : await s.api['widget:respond']!([s.agentId, ordinary.id, 'resume-away'])
  expect(s.emit).toHaveBeenCalled()
  expect(s.poke).toHaveBeenCalledTimes(1)
  expect(s.jobs()).toHaveLength(1)
  expect(result).toEqual(channel === 'chat' ? s.jobs()[0]?.id : { ok: true })
  expect(s.enabled()).toBe(0)
})
