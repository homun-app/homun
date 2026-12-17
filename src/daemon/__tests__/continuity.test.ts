import { afterAll, beforeAll, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../test-tmp'
import { createAgent, db, setDataDir, recordModelUsage, setSetting, updateAgent } from '../../main/store/db'
import { addGroupMessage, createGroup } from '../../main/store/groups'
import { enqueueJob, listJobs } from '../../main/store/jobs'
import { currentMission } from '../../main/store/mission-context'
import { missionCommand, teamMissions } from '../../main/store/missions'
import { JobWorker } from '../worker'

const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-continuity-'))
beforeAll(() => {
  setDataDir(dir)
  setSetting('providers', [{ id: 'fake', name: 'Offline', kind: 'openai', baseUrl: 'http://127.0.0.1:9', enabled: true }])
})
afterAll(() => {
  db().close()
  rmSync(dir, { recursive: true, force: true })
})

function team() {
  const agent = createAgent('Ada', 'Coordinator')
  updateAgent(agent.id, { providerId: 'fake', model: 'offline' })
  const { id } = createGroup('Studio', '', agent.id, [], agent.id)
  const start = (objective: string, criteria = ['source', 'draft']) =>
    missionCommand(id, { action: 'start', objective, criteria })
  const summary = (root: number, text: string) => addGroupMessage({
    groupId: id, rootId: root, authorKind: 'agent', authorId: agent.id, authorName: 'Ada', text, summary: true
  })
  const info = (root: number) => teamMissions(id).get(root)!
  return { id, agent, start, summary, info }
}

function usage(costUsd: number | null) {
  recordModelUsage({ agentId: null, model: 'fake', providerId: 'fake', providerKind: 'local',
    input: 20, output: 5, costUsd, source: 'test' })
}

it('separates coalesced work, distinct events and two child costs on one store', async () => {
  const {createRoutine} = await import('../../main/store/db')
  const {acceptWebhook} = await import('../../main/store/delivery')
  const {tickScheduler} = await import('../scheduler')
  const {agent, start, summary, info} = team()
  const root = start('Review two independent sources')
  const children = [createAgent('A',''),createAgent('B','')]
  const calendar = createRoutine(agent.id,'Calendar','report','* * * * *',{
    trigger:{type:'schedule',kind:'cron',cron:'* * * * *',recoverWhenBusy:true}
  })
  const hook = createRoutine(agent.id,'Events','report','',{enabled:0})
  let now = Math.floor(Date.now()/60000)*60000 + 120000
  const received:string[] = []
  const worker = new JobWorker(db(),{now:()=>now,maxSubagentLeases:()=>2,runJob:async job=>{
    if(job.kind==='group-turn' && job.agent_id===agent.id){
      for(const child of children) enqueueJob(db(),{agentId:child.id,kind:'subagent-run',payload:{},now,runAt:now})
      summary(root,'Both sources reviewed')
    } else if (children.some(child=>child.id===job.agent_id)) {
      await Promise.resolve()
      expect(currentMission()).toBe(root)
      usage(job.agent_id===children[0]!.id ? 2 : null)
      received.push(job.agent_id)
    } else if(job.agent_id===agent.id) {
      received.push(String(job.payload.eventKey ?? 'calendar'))
    }
  }},()=>{})
  worker.tick()
  for (const time of [now,now+60000]) expect(tickScheduler(db(),()=>{},time).filter(j=>j.agent_id===agent.id)).toHaveLength(0)
  expect(db().prepare('SELECT count(*) n FROM routine_waiting WHERE routine_id=?').get(calendar.id)?.n).toBe(1)
  await worker.drain()
  now+=61000
  expect(tickScheduler(db(),()=>{},now).filter(j=>j.agent_id===agent.id)).toHaveLength(1)
  const submit=(key:string)=>acceptWebhook(db(),hook.id,key,Buffer.from('same'),now,()=>
    enqueueJob(db(),{agentId:agent.id,kind:'routine-run',payload:{routineId:hook.id,eventKey:key},now,runAt:now}))
  expect(['A','B','A'].map(submit)).toEqual(['accepted','accepted','duplicate'])
  for(let i=0;i<5;i++){worker.tick();await worker.drain()}
  expect(received.sort()).toEqual(['A','B','calendar',...children.map(c=>c.id)].sort())
  expect(info(root)).toMatchObject({calls:2,unknown:1,cost:2})
  expect(listJobs(db()).filter(j=>j.agent_id===agent.id && j.kind==='user-message')).toHaveLength(0)
})
