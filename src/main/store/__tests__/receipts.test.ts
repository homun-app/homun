import { DatabaseSync } from 'node:sqlite'
import { it, expect } from 'vitest'
import { DELIVERY_DDL, beginEffect, effectState, confirmEffect, acceptChat } from '../delivery'
import { JOBS_DDL, enqueueJob, listJobs } from '../jobs'
import { TEST_TMP_BASE } from '../../../test-tmp'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'

it.each(['form','connector:write'])('preserves %s across loss before dispatch, after acceptance and after confirmation', operation => {
  const dir=mkdtempSync(join(TEST_TMP_BASE,'sandbot-receipts-'))
  const open=()=>new DatabaseSync(join(dir,'test.db'))
  let db=open()
  const restart=()=>{db.close(); db=open()}
  try {
    db.exec(JOBS_DDL + `CREATE TABLE agents(id TEXT PRIMARY KEY, deleted_at, archived_at);
      CREATE TABLE entries(id INTEGER PRIMARY KEY);
      CREATE TABLE routines(id INTEGER PRIMARY KEY,enabled,trigger_json,schedule,timezone);
      INSERT INTO agents VALUES('a',NULL,NULL);
      INSERT INTO entries VALUES(1),(2);` + DELIVERY_DDL)
    const send=()=>acceptChat(db,'a','retry',['hello'],()=>enqueueJob(db,{agentId:'a',kind:'user-message',payload:{text:'hello'},runAt:1,now:1}))
    const id=send()
    restart()
    expect(send()).toBe(id)
    expect(listJobs(db)).toHaveLength(1)
    let effects=0
    const dispatch=(root:number)=>{if(beginEffect(db,root,operation)) effects++}
    expect(beginEffect(db,2,operation)).toBe(true)
    restart()
    dispatch(2)
    expect(effects).toBe(0)
    dispatch(1)
    restart()
    expect(effectState(db,1,operation)).toBe('uncertain')
    dispatch(1)
    expect(effects).toBe(1)
    confirmEffect(db,1,operation)
    restart()
    dispatch(1)
    expect(effectState(db,1,operation)).toBe('confirmed')
    expect(effects).toBe(1)
  } finally {db.close(); rmSync(dir,{recursive:true})}
})

it('persists an uncertain draft and rejects replays with a new card after restart',async()=>{
  const {claimDraft,draftOperation} = await import('../delivery')
  const dir=mkdtempSync(join(TEST_TMP_BASE,'sandbot-claim-'))
  const open=()=>new DatabaseSync(join(dir,'db'))
  let db=open()
  try {
    db.exec(`CREATE TABLE agents(id TEXT PRIMARY KEY);
      CREATE TABLE entries(id INTEGER PRIMARY KEY,agent_id TEXT,kind TEXT,meta TEXT);
      CREATE TABLE routines(id INTEGER PRIMARY KEY,enabled,trigger_json,schedule,timezone);
      INSERT INTO entries VALUES (1,'a','message',NULL),(2,'a','send-message','{}'),(3,'a','send-message','{}');
      `+DELIVERY_DDL)
    expect(draftOperation('send',{b:1,a:{d:3,c:4}})).toBe(draftOperation('send',{a:{c:4,d:3},b:1}))
    const automatic={root:1,operation:'email-1'}
    expect(claimDraft(db,2,'a','{}',{},automatic)).toBe(true)
    db.close()
    db=open()
    expect(claimDraft(db,2,'a','{"status":"error","dispatchPending":true}',{})).toBe(false)
    expect(claimDraft(db,3,'a','{}',{},automatic)).toBe(false)
    expect(effectState(db,1,'email-1')).toBe('uncertain')
    expect(claimDraft(db,3,'a','{}',{},{...automatic,operation:'email-2'})).toBe(true)
  } finally {db.close();rmSync(dir,{recursive:true})}
})
