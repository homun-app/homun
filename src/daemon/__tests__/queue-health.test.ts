import { DatabaseSync } from 'node:sqlite'
import { expect, it, vi } from 'vitest'
import { JOBS_DDL, enqueueJob, getJobById } from '../../main/store/jobs'
import { DaemonClient } from '../../main/daemon-client'
import { createApiContext } from '../api/context'
import { miscMethods } from '../api/misc'
import { JobWorker } from '../worker'
import { generateToken, startWsServer } from '../ws-server'

it('reports a stale queue over a live RPC without claiming work, then recovers once', async () => {
  const store = new DatabaseSync(':memory:')
  store.exec(JOBS_DDL)
  let now = 1000
  let allowed = true
  const runJob = vi.fn(async () => {})
  const worker = new JobWorker(store, { now:()=>now, runJob, maxSubagentLeases:()=>3, workAllowed:()=>allowed }, () => {})
  const token = generateToken()
  const server = await startWsServer({token})
  server.methods = miscMethods(createApiContext(() => {}, worker))
  const client = new DaemonClient({ ensure:async () => ({ pid:process.pid, port:server.port, token,
    version:'test', build:'fixture', startedAt:now }) })
  const check = async (state:string, lastCycleAgoMs:number|null) =>
    expect(await client.call('ping')).toEqual({ pong:true, pid:process.pid, queue:{state,lastCycleAgoMs} })
  try {
    await client.start()
    await check('starting',null)
    worker.start(600000)
    await check('ready',0)
    const job = enqueueJob(store,{ agentId:'PRIVATE',kind:'user-message',payload:{text:'PRIVATE'},now,runAt:now })!
    now += 90000
    await check('ready',90000)
    now++
    await check('stale',90001)
    await check('stale',90001)
    expect(getJobById(store,job.id)?.attempts).toBe(0)
    worker.stop()
    await check('stopped',90001)
    allowed=false
    worker.start(600000)
    await check('paused',90001)
    expect(runJob).not.toHaveBeenCalled()
    allowed=true
    store.exec("CREATE TEMP TRIGGER fault BEFORE UPDATE ON jobs BEGIN SELECT RAISE(ABORT,'PRIVATE'); END")
    expect(() => worker.tick()).toThrow('PRIVATE')
    await check('failed',90001)
    store.exec('DROP TRIGGER fault')
    worker.tick()
    await worker.drain()
    await check('ready',0)
    expect(runJob).toHaveBeenCalledTimes(1)
    expect(getJobById(store,job.id)).toMatchObject({status:'done',attempts:1})
    now--
    await check('stale',null)
  } finally {
    worker.stop()
    client.stop()
    await server.close()
    store.close()
  }
})
