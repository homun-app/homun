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
