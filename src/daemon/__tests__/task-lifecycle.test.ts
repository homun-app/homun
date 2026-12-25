import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { TEST_TMP_BASE } from '../../test-tmp'
import type { JobWorker } from '../worker'

vi.mock('../../main/agent/loop', () => ({ interruptTask: vi.fn() }))

let dir: string
let connection: import('node:sqlite').DatabaseSync | undefined

async function open() {
  connection?.close()
  connection = undefined
  vi.resetModules()
  const store = await import('../../main/store/db')
  store.setDataDir(dir)
  connection = store.db()
  const jobs = await import('../../main/store/jobs')
  const { updateTaskTool } = await import('../../main/agent/tools/tasks')
  const { tasksMethods } = await import('../api/tasks')
  const { createApiContext } = await import('../api/context')
  const api = tasksMethods(createApiContext(() => undefined, {} as JobWorker))
  return {
    store, jobs,
    list: (agent: string) => api['tasks:list']!([agent]),
    cancel: (id: number) => api['tasks:cancel']!([id]),
    finish: (agent: string, id: number, taskId = id) =>
      updateTaskTool(agent, 'update_task', { id, status: 'done', summary: 'Report A' }, { taskId })
  }
}

afterEach(() => {
  connection?.close()
  connection = undefined
  rmSync(dir, { recursive: true, force: true })
})

it('keeps same-title tasks distinct across SQLite reopen, completion and cancellation', async () => {
  dir = mkdtempSync(join(TEST_TMP_BASE, 'task-lifecycle-'))
  const first = await open()
  const agent = first.store.createAgent('A').id
  const other = first.store.createAgent('B').id
  const a = first.store.createTask(agent, 'Report', { automatic: true, untrusted: true })
  const b = first.store.createTask(agent, 'Report')
  const c = first.store.createTask(other, 'Report')
  first.store.updateTask(a.id, { status: 'needs_input' })
  for (const task of [b, c]) {
    first.jobs.enqueueJob(first.store.db(), {
      agentId: task.agent_id, kind: 'task-run', payload: { taskId: task.id, brief: 'Report' },
      now: 1, runAt: 1
    })
  }
  const pending = first.list(agent)
  expect(pending).toMatchObject([
    { id: b.id, agentId: agent, status: 'working' },
    { id: a.id, agentId: agent, status: 'needs_input' }
  ])

  const second = await open()
  expect(second.list(agent)).toEqual(pending)
  await second.finish(other, a.id)
  await second.finish(agent, a.id, b.id)
  expect(second.list(agent)).toEqual(pending)
  expect(second.store.updateTask(a.id, { status: 'working' })?.status).toBe('working')
  expect((await second.finish(agent, a.id)).meta.task).toBe(a.id)
  await second.finish(agent, a.id)
  second.cancel(a.id)
  second.cancel(b.id)
  second.cancel(b.id)
  await second.finish(agent, b.id)

  const third = await open()
  expect(third.list(agent)).toMatchObject([
    { id: b.id, agentId: agent, status: 'cancelled', summary: null },
    { id: a.id, agentId: agent, status: 'done', summary: 'Report A' }
  ])
  expect(third.store.getTask(c.id)).toEqual(c)
  expect(third.jobs.listJobs(third.store.db())).toMatchObject([
    { agent_id: other, kind: 'task-run', payload: { taskId: c.id } },
    { agent_id: agent, kind: 'user-message', payload: {
      initiator: 'TASK_DONE', extraMeta: { taskRef: a.id }, untrusted: true, automatic: true
    } }
  ])
})

it.each(['done', 'failed', 'cancelled'] as const)('rejects a stale transition in full after %s', async status => {
  dir = mkdtempSync(join(TEST_TMP_BASE, 'task-lifecycle-'))
  const { store } = await open()
  const task = store.createTask(store.createAgent('A').id, 'Report')
  const closed = store.updateTask(task.id, { status, summary: 'Original' })
  store.updateTask(task.id, { status: 'working', summary: 'Stale' })
  expect(store.getTask(task.id)).toEqual(closed)
})

it('recovers only the selected namesake after a crash between claim and turn', async () => {
  dir = mkdtempSync(join(TEST_TMP_BASE, 'task-lifecycle-'))
  const first = await open()
  const agentId = first.store.createAgent('A').id
  const { enqueueWidgetResponse } = await import('../enqueue')
  function ask(label: string) {
    const { id } = first.store.createTask(agentId, 'Report')
    const task = first.store.updateTask(id, { status: 'needs_input' })
    const card = first.store.appendEntry({
      agentId, kind: 'send-message', role: 'assistant', content: label,
      meta: { taskId: id, message: { type: 'widget', prompt: label, options: [
        { label, value: 'yes' }, { label: 'No', value: 'no' }
      ] } }
    })
    return { task, card, id }
  }
  const a = ask('First brief')
  const b = ask('Second brief')
  const emit = () => undefined
  const job = enqueueWidgetResponse(first.store.db(), agentId, b.card.id, 'yes', emit)!
  expect(first.jobs.claimDueJobs(first.store.db(), Date.now(), 100)).toMatchObject([{ id: job.id }])
  const turns: unknown[] = []
  async function restart() {
    const data = await open()
    const { JobWorker } = await import('../worker')
    const { makeJobRunner } = await import('../run-job')
    const runJob = makeJobRunner(data.store.db(), async (agent, text, _emit, _images, opts) => {
      turns.push({ agent, text, id: opts?.taskId, reply: opts?.respondedTo })
      if (opts?.taskId) await data.finish(agent, opts.taskId)
    })
    const worker = new JobWorker(data.store.db(), { now: () => Date.now() + 1000, runJob, maxSubagentLeases: () => 3 }, emit, 60000, 0)
    worker.tick()
    await worker.drain()
    return data
  }
  const second = await restart()
  expect(turns).toEqual([{ agent: agentId, text: expect.stringContaining('Second brief'), id: b.id, reply: b.card.id }])
  expect(JSON.stringify(turns)).not.toContain('First brief')
  expect(second.store.getTask(b.id)?.status).toBe('done')
  expect(second.store.openTaskStates(agentId)).toEqual([{ id: a.id, status: 'needs_input' }])
  // The worker clears the user-message payload after delivery.
  expect(second.jobs.listJobs(second.store.db())).toMatchObject([
    { id: job.id, status: 'done', attempts: 2 },
    { kind: 'user-message', payload: { initiator: 'TASK_DONE', extraMeta: { taskRef: b.id } } }
  ])
  const third = await restart()
  expect(turns).toHaveLength(2)
  expect(third.jobs.listJobs(third.store.db()).map(j => j.status)).toEqual(['done', 'done'])
  const last = await restart()
  expect(turns).toHaveLength(2)
  expect(last.store.getTask(a.id)).toEqual(a.task)
  expect(last.store.getEntries(agentId).find(e => e.id === a.card.id)).toEqual(a.card)
})
