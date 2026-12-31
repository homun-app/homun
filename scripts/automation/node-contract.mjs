// Each reopen uses a new process. The optional old binding is macOS-only.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { join,resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync,readFileSync,writeFileSync,rmSync,existsSync,readdirSync,lstatSync } from 'node:fs'
const message='Prova locale Zaffiro Ω'
const cell='bot-smoke'
const opts={root:resolve('memory'),actor:'homun',embedder:'none'}
const phase=process.argv[2]
if(phase!=='--child'){
  const base=mkdtempSync(join(tmpdir(),'homun-node #'))
  try{
    for(const action of ['seed','revoke','restart','again']){
      const dir=resolve(action==='seed'&&phase==='--legacy'?'engramma-before-preview':'vendor/engramma')
      execFileSync(process.execPath,[import.meta.filename,'--child',action,dir],{cwd:base,stdio:'inherit',timeout:45000})
    }
  }finally{rmSync(base,{recursive:true,force:true,maxRetries:5})}
}else{
 const [, , ,action,dir]=process.argv
 const lock=JSON.parse(readFileSync(join(dir,'engramma.lock.json')))
 for(const [name,sha] of Object.entries(lock.files)){
   const bytes=readFileSync(join(dir,name))
   assert.equal(bytes.length,lock.sizes[name])
   assert.equal(createHash('sha256').update(bytes).digest('hex'),sha)
 }
 const m=createRequire(import.meta.url)(join(dir,'index.js'))
 const legacy=action==='seed'&&lock.version==='0.6.20-beta.1'
 assert.deepEqual(m.buildInfo(),{version:lock.version,schema:24,commit:legacy?'327857e':lock.commit.slice(0,7)})
 const inventory=()=>!existsSync(opts.root)?null:readdirSync(opts.root,{recursive:true}).sort().map(f=>{
   const path=join(opts.root,f), st=lstatSync(path)
   return [f,st.mtimeMs,st.isFile()?createHash('sha256').update(readFileSync(path)).digest('hex'):null]
 })
 if(!legacy){
   const before=inventory()
   assert.equal((await m.preflight({root:opts.root})).code,'READY')
   assert.deepEqual(inventory(),before)
 }
 const e=await m.Engine.open(opts)
 try{
   const c=await e.cell(cell)
   if(action==='seed'){
     const n=await c.put({body:message,source:'smoke',confidence:'stated'})
     writeFileSync('id',n.id,{flag:'wx'})
   }else{
     const id=readFileSync('id','utf8')
     assert.equal((await c.get(id)).body,message)
     const actor='homun:bot-smoke'
     const reader=e.reader(actor)
     if(action==='revoke'){
       const grants=(await e.grants.list({allHosts:true})).grants.filter(g=>g.inForce)
       assert.equal(grants.length,1)
       assert.equal((await reader.get(cell,id)).body,message)
       await e.grants.revoke(grants[0].id)
       await assert.rejects(reader.get(cell,id),{code:'NOT_GRANTED'})
       const once=await e.grants.concede({host:actor,on:cell,actions:['read']})
       assert.equal((await reader.get(cell,id)).body,message)
       assert.deepEqual(await e.reader('homun:bot-other').cells(),[])
       await e.grants.revoke(once.id)
     }
     assert.deepEqual(await reader.cells(),[])
     await assert.rejects(reader.get(cell,id),{code:'NOT_GRANTED'})
     assert.deepEqual(await reader.search([cell],{text:'Zaffiro',mode:'text',k:1}),[])
   }
   console.log('PASS',process.platform,action,m.buildInfo())
 }finally{await e.close()}
}
