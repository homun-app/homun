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

it.each(['success', 'card-error', 'card-ignored', 'receipt-error', 'changed', 'wrong-agent', 'wrong-operation', 'missing'])(
  'settles a reserved automatic draft and its receipt together across restart (%s)', async mode => {
    const { claimDraft, draftOperation, completeAutomaticDraft } = await import('../delivery')
    const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-confirm-'))
    const open = () => new DatabaseSync(join(dir, 'db'))
    let db = open()
    try {
      db.exec(`CREATE TABLE agents(id TEXT PRIMARY KEY);
        CREATE TABLE entries(id INTEGER PRIMARY KEY, agent_id TEXT, kind TEXT, meta TEXT);
        CREATE TABLE routines(id INTEGER PRIMARY KEY, enabled, trigger_json, schedule, timezone);
        INSERT INTO entries VALUES (1,'a','message',NULL),(2,'a','send-message','{}'),(3,'a','send-message','{}');
        ` + DELIVERY_DDL)
      const operation = draftOperation('test', { value: 'sample' })
      const meta = { requestRoot: 1, status: 'pending', message: { type: 'draft', via: { tool: 'test', args: { value: 'sample' } } } }
      const claim = { root: 1, operation }
      expect(claimDraft(db, 2, 'a', '{}', meta, claim)).toBe(true)
      if (mode === 'card-error' || mode === 'card-ignored') db.exec(`CREATE TEMP TRIGGER fail_card BEFORE UPDATE ON entries
        BEGIN SELECT RAISE(${mode === 'card-error' ? "ABORT,'write failure'" : 'IGNORE'}); END`)
      if (mode === 'receipt-error') db.exec("CREATE TEMP TRIGGER fail_receipt BEFORE UPDATE ON effect_receipts BEGIN SELECT RAISE(ABORT,'write failure'); END")
      if (mode === 'changed') db.exec("UPDATE entries SET meta=json_set(meta,'$.revision',2) WHERE id=2")
      if (mode === 'missing') db.exec("DELETE FROM effect_receipts")
      if (mode === 'wrong-operation') beginEffect(db, 1, 'other')
      const settle = () => completeAutomaticDraft(db, 2, mode === 'wrong-agent' ? 'b' : 'a', meta,
        mode === 'wrong-operation' ? 'other' : operation, { autoBasis: 'request', sendResult: 'ok' })
      if (mode === 'success') settle()
      else expect(settle).toThrow()
      db.close()
      db = open()
      const card = JSON.parse(String(db.prepare('SELECT meta FROM entries WHERE id=2').get()?.meta))
      expect(effectState(db, 1, operation)).toBe(mode === 'success' ? 'confirmed' : mode === 'missing' ? undefined : 'uncertain')
      if (mode === 'success') {
        expect(card).toMatchObject({ status: 'sent', autoApproved: true, autoBasis: 'request', sendResult: 'ok' })
        expect(card.dispatchPending).toBeUndefined()
        expect(settle).toThrow()
      } else expect(card).toMatchObject({ status: 'error', dispatchPending: true })
      if (mode === 'changed') expect(card.revision).toBe(2)
      if (mode === 'wrong-operation') expect(effectState(db, 1, 'other')).toBe('uncertain')
      expect(claimDraft(db, 2, 'a', JSON.stringify(card), card)).toBe(false)
      if (mode !== 'missing') expect(claimDraft(db, 3, 'a', '{}', meta, claim)).toBe(false)
    } finally { db.close(); rmSync(dir, { recursive: true }) }
  })

it.each([false, true])('does not dispatch when the reservation write is ignored (automatic %s)', async automatic => {
  const { claimDraft } = await import('../delivery')
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(`CREATE TABLE agents(id TEXT PRIMARY KEY);
      CREATE TABLE entries(id INTEGER PRIMARY KEY, agent_id TEXT, kind TEXT, meta TEXT);
      CREATE TABLE routines(id INTEGER PRIMARY KEY, enabled, trigger_json, schedule, timezone);
      INSERT INTO entries VALUES (1,'a','message',NULL),(2,'a','send-message','{}');
      CREATE TEMP TRIGGER ignore_claim BEFORE UPDATE ON entries BEGIN SELECT RAISE(IGNORE); END;` + DELIVERY_DDL)
    const claim = () => claimDraft(db, 2, 'a', '{}', {}, automatic ? { root: 1, operation: 'test' } : undefined)
    expect(claim()).toBe(false)
    expect(db.prepare('SELECT meta FROM entries WHERE id=2').get()?.meta).toBe('{}')
    expect(effectState(db, 1, 'test')).toBeUndefined()
    db.exec('DROP TRIGGER ignore_claim')
    expect(claim()).toBe(true)
    expect(claim()).toBe(false)
  } finally { db.close() }
})

it.each(['manual', 'automatic'])('%s claim prevents the opposite path on a new card after restart', async first => {
  const { claimDraft, draftOperation } = await import('../delivery')
  const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-cross-draft-'))
  const open = () => new DatabaseSync(join(dir, 'db'))
  let db = open()
  try {
    db.exec(`CREATE TABLE agents(id TEXT PRIMARY KEY);
      CREATE TABLE entries(id INTEGER PRIMARY KEY, agent_id TEXT, kind TEXT, meta TEXT);
      CREATE TABLE routines(id INTEGER PRIMARY KEY, enabled, trigger_json, schedule, timezone);
      INSERT INTO entries VALUES (1,'a','message',NULL),(2,'a','send-message','{}'),(3,'a','send-message','{}');
      ` + DELIVERY_DDL)
    const via = { tool: 'test', args: { to: 'recipient.invalid', body: 'Alfa' } }
    const meta = { requestRoot: 1, status: 'pending', message: { type: 'draft', via } }
    const automatic = { root: 1, operation: draftOperation('test', { body: 'Alfa', to: 'recipient.invalid' }) }
    expect(claimDraft(db, 2, 'a', '{}', meta, first === 'automatic' ? automatic : undefined)).toBe(true)
    db.close()
    db = open()
    expect(claimDraft(db, 3, 'a', '{}', meta, first === 'manual' ? automatic : undefined)).toBe(false)
    expect(effectState(db, 1, automatic.operation)).toBe('uncertain')
  } finally { db.close(); rmSync(dir, { recursive: true }) }
})
