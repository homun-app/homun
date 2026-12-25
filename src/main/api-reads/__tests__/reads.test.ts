import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TEST_TMP_BASE } from '../../../test-tmp'
import { preview } from '../spec'
import { editReads, readTool } from '..'
import { fetchRead } from '../request'
import { check } from '../../agent/permissions'
import { executeTool } from '../../agent/tools'
import * as store from '../../store/db'

vi.mock('../request', () => ({ fetchRead: vi.fn(async () => '{"items":[]}') }))
const url = 'https://inventory.example.org/v1'
const spec = (base = url) => JSON.stringify({openapi:'3.1.0',servers:[{url:base}],paths:{
  '/items':{get:{},post:{}}, '/writes':{post:{}}, '/x/{id}':{get:{}}, '/private':{get:{security:[{}]}},
  '/withargs':{get:{parameters:[{}]}}, '/override':{get:{servers:[{}]}}, '/other':{parameters:[{}],get:{}},
  '/redirect':{servers:[{}],get:{}}, '/a/../b':{get:{}}, '//elsewhere':{get:{}}
}})
let dir:string, owner:string, other:string
beforeAll(() => {
  dir = mkdtempSync(join(TEST_TMP_BASE,'read-api-'))
  store.setDataDir(dir)
  owner = store.createAgent('Ada').id
  other = store.createAgent('Max').id
})
beforeEach(() => {
  vi.clearAllMocks()
  store.setSetting('permissions',{default:'needs_approval',rules:[]})
})
afterEach(() => {
  for (const op of editReads({kind:'list'}).active) editReads({kind:'remove',id:op.id})
})
afterAll(() => {
  store.db().close()
  rmSync(dir,{recursive:true,force:true})
})
function add() {
  const operation = {method:'GET', url:url+'/items'} as const
  return editReads({kind:'add',json:spec(),endpoint:'',owner,operation}).active[0]!
}
it('never contacts servers during review, and rejects forged selection',()=>{
  expect(preview(spec(),'')).toEqual([{method:'GET',url:url+'/items'}])
  expect(editReads({kind:'add',json:spec(),endpoint:'',owner,operation:{method:'GET',url}}).failed).toBe(true)
  expect(readTool(owner)).toBeUndefined()
  expect(fetchRead).not.toHaveBeenCalled()
})
it.each(['http://inventory.example.org','https://127.0.0.1','https://localhost','https://internal.local','https://u:p@host.example','https://host.example/?secret','https://host.example/../private','https://host.example:443/a'])('rejects %s',base=>{
  expect(()=>preview(spec(base),'')).toThrow()
})
it('no inheritance, automatic mode, extra arguments or unapproved execution',async()=>{
  const {id}=add()
  expect(readTool(other)).toBeUndefined()
  expect((await check('read_api',{id},other,{userDirectTurn:true})).kind).toBe('deny')
  expect((await check('read_api',{id},owner)).kind).toBe('deny')
  expect((await check('read_api',{id,url},owner,{userDirectTurn:true})).kind).toBe('deny')
  expect((await executeTool(owner,'read_api',{id})).meta.error).toBe(true)
  expect(fetchRead).not.toHaveBeenCalled()
})
it('requires a one-use proposal even with allow rules',async()=>{
  const {id}=add()
  store.setSetting('permissions',{default:'always_allow',rules:[]})
  const v=await check('read_api',{id},owner,{userDirectTurn:true})
  if(v.kind!=='ask'||!v.readCommit)throw Error('manual approval missing')
  const commit=()=>v.readCommit!(owner,{id},new AbortController().signal,()=>{})
  expect(await commit()).toBe('{"items":[]}')
  await expect(commit()).rejects.toThrow()
  expect(fetchRead).toHaveBeenCalledOnce()
})
it.each(['remove','block','abort'])('revalidates after %s',async change=>{
  const {id}=add()
  const v=await check('read_api',{id},owner,{userDirectTurn:true})
  if(v.kind!=='ask'||!v.readCommit)throw Error('manual approval missing')
  const c=new AbortController()
  if(change==='remove'){editReads({kind:'remove',id});add()}
  if(change==='abort')c.abort()
  if(change==='block')store.setSetting('permissions',{default:'blocked',rules:[]})
  await expect(v.readCommit(owner,{id},c.signal,()=>{})).rejects.toThrow()
  expect(fetchRead).not.toHaveBeenCalled()
})
it('preserves evidence on resume and does not deny an individual coordinator',async()=>{
  const {id}=add()
  const v=await check('read_api',{id},owner,{userDirectTurn:true,teamScope:{}})
  if(v.kind!=='ask'||!v.readCommit)throw Error('missing confirmation')
  expect((await check('read_api',{id},owner,{userDirectTurn:true,teamScope:{groupId:1}})).kind).toBe('deny')
  const result=await executeTool(owner,'read_api',{id},{readOnce:()=>v.readCommit!(owner,{id},new AbortController().signal,()=>{})})
  const { resumedExternalEvidence }=await import('../../agent/resume')
  const start=store.appendEntry({agentId:owner,kind:'message',role:'user',content:'Read'})
  store.appendEntry({agentId:owner,kind:'tool-result',role:'system',content:result.output,meta:result.meta})
  expect(resumedExternalEvidence(store.getEntries(owner),start.id,owner)).toBe(true)
  expect(fetchRead).toHaveBeenCalledOnce()
})

it('binds one authorization to a single approved bot read and consumes it on failure', async () => {
  const json = JSON.stringify({ ...JSON.parse(spec()), security:[{session:[]}],
    components:{securitySchemes:{session:{type:'http',scheme:'bearer'}}} })
  const operation = preview(json,'')[0]
  expect(operation).toEqual({method:'GET',url:url+'/items',requiresBearer:true})
  const add = {kind:'add',json,endpoint:'',owner,operation} as const
  const bearer = 'test-placeholder-12345'
  expect(editReads(add).failed).toBe(true)
  expect(editReads({...add,bearer:bearer+'\r\n'}).failed).toBe(true)
  const {id} = editReads({...add,bearer}).active[0]
  expect(JSON.stringify([editReads({kind:'list'}), readTool(owner)])).not.toContain(bearer)
  expect(readTool(other)).toBeUndefined()
  const approve = async () => {
    const v=await check('read_api',{id},owner,{userDirectTurn:true})
    if(v.kind!=='ask'||!v.readCommit)throw Error('manual approval missing')
    expect(JSON.stringify(v.ui)).not.toContain(bearer)
    return v.readCommit
  }
  const first = await approve(), second = await approve()
  vi.mocked(fetchRead).mockRejectedValueOnce(Error('network'))
  await expect(first(owner,{id},new AbortController().signal,()=>{})).rejects.toThrow()
  await expect(second(owner,{id},new AbortController().signal,()=>{})).rejects.toThrow()
  expect(fetchRead).toHaveBeenCalledOnce()
  expect(editReads({kind:'list'}).active).toEqual([])
})

it('expires temporary credentials before a delayed approval', async () => {
  vi.useFakeTimers()
  try {
    const operation = {method:'GET',url:url+'/items'} as const
    const {id} = editReads({kind:'add',json:spec(),endpoint:'',owner,operation,bearer:'test-placeholder-12345'}).active[0]
    const v=await check('read_api',{id},owner,{userDirectTurn:true})
    if(v.kind!=='ask'||!v.readCommit)throw Error('manual approval missing')
    vi.advanceTimersByTime(600000)
    await expect(v.readCommit(owner,{id},new AbortController().signal,()=>{})).rejects.toThrow()
    expect(fetchRead).not.toHaveBeenCalled()
  } finally { vi.useRealTimers() }
})
