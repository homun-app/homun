import { it, expect } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { TEST_TMP_BASE } from '../../test-tmp'
import { db, setDataDir, createAgent, createRoutine, appendEntry, promoteReply } from '../../main/store/db'
import { claimDueJobs, requeueAllLeased } from '../../main/store/jobs'
import { pruneRoutineRuns } from '../../main/store/routine-runs'
import { enqueueRoutineRun } from '../scheduler'
import { makeJobRunner } from '../run-job'
import { JobWorker } from '../worker'
import { deliverHeldForAgent } from '../outbox'

it('traces two same-name routines on one agent through lease recovery and a rolled back release', async () => {
  const dir = mkdtempSync(join(TEST_TMP_BASE, 'routine-delivery-'))
  setDataDir(dir)
  const store = db()
  const reopen = () => { store.close(); store.open() }
  const trace = (id: number) => {
    const json = execFileSync(process.execPath, ['scripts/routine-delivery.mjs', join(dir, 'sandbot.db'), String(id)],
      { encoding: 'utf8', env: { ...process.env, NODE_NO_WARNINGS: '1' } })
    expect(json).not.toContain('PRIVATE')
    const rows = JSON.parse(json)
    expect(rows).toHaveLength(1)
    return rows[0]
  }
  try {
    const agent = createAgent('PRIVATE', 'PRIVATE').id
    const outputs: number[] = []
    const calls: string[] = []
    const runJob = makeJobRunner(store, async (id, text, _emit, _images, opts) => {
      calls.push(text)
      const opening = appendEntry({agentId:id, kind:'message', role:'user', content:text,
        meta:{initiator:'ROUTINE',routineTitle:'PRIVATE'}})
      opts?.onTurnEntry?.(opening.id)
      const meta = { held:true, message:{type:'text',text:'PRIVATE'} }
      const row = appendEntry({agentId:id, kind:outputs.length ? 'thinking' : 'send-message',
        role:'assistant', content:'PRIVATE', meta:outputs.length ? {} : meta})
      if (outputs.length) promoteReply(row.id, id, 'PRIVATE', meta)
      outputs.push(row.id)
      appendEntry({agentId:id,kind:'event',role:'system',content:'',meta:{turnEnd:'FINISHED'}})
    })
    const jobs = []
    for (const suffix of ['A','B']) {
      const routine = createRoutine(agent,'PRIVATE','PRIVATE-' + suffix,'0 6 * * *')
      const job = enqueueRoutineRun(store, routine, Date.now())!
      jobs.push(job.id)
      if (!outputs.length) {
        expect(claimDueJobs(store, Date.now(), 60000)).toHaveLength(1)
        reopen()
        expect(requeueAllLeased(store)).toBe(1)
      }
      const worker = new JobWorker(store,{now:Date.now, runJob}, () => {})
      worker.tick()
      await worker.drain()
      expect(outputs).toHaveLength(jobs.length)
    }
    const delivered: number[] = []
    const release = () => deliverHeldForAgent(agent, event => {
      if (event.type === 'entries') delivered.push(...event.entries.map(e => e.id))
    }, {now:Date.now(),lastSeen:Date.now()})
    store.exec(`CREATE TEMP TRIGGER fault BEFORE DELETE ON outbox WHEN OLD.entry_id=${outputs[1]}
      BEGIN SELECT RAISE(ABORT,'PRIVATE'); END`)
    expect(() => release()).toThrow('PRIVATE')
    expect(delivered).toEqual([])
    reopen()
    const before = jobs.map(trace)
    expect(before[0].run).not.toEqual(before[1].run)
    for (const [i, job] of jobs.entries()) {
      expect(before[i]).toMatchObject({job,attempt:2-i,attempts:2-i,status:'done',entry:outputs[i],
        delivery:'held',deferrals:1,releasedAt:null,lastDeferredAt:expect.any(Number)})
    }
    expect(release().map(e => e.id)).toEqual(outputs)
    reopen()
    expect(release()).toEqual([])
    expect(delivered).toEqual(outputs)
    for (const [i, job] of jobs.entries()) {
      expect(trace(job)).toEqual({...before[i],delivery:'released',releasedAt:expect.any(Number)})
    }
    expect(calls).toHaveLength(2)
    expect(calls[0]).toContain('PRIVATE-A')
    expect(calls[1]).toContain('PRIVATE-B')
    expect(pruneRoutineRuns(store, Date.now()+86400000, 0)).toBe(2)
    expect(trace(jobs[0]!).delivery).toBe('untracked')
    expect(store.prepare('PRAGMA foreign_key_check').all()).toEqual([])
  } finally {
    store.close()
    rmSync(dir,{recursive:true,force:true})
  }
})
