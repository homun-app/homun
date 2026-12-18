import { findProbeDaemons } from './lib/probe-daemons.mjs'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { avviaSonda, ROOT } from './lib/sonda.mjs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { cpSync, writeFileSync, mkdirSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'

// Standalone Electron probe. Both the module and the synthetic managed fixture
// must be supplied explicitly. No production archive or installer is opened.
const [appDir, fixture, report] = [process.argv[2] || process.env.HE02_APP,
  process.argv[3] || process.env.HE02_FIXTURE, process.argv[4] || process.env.HE02_REPORT].map(p=>p && resolve(p))
assert.ok(appDir && fixture && report)
assert.ok(appDir.startsWith(join(ROOT,'dist','he02-')))
const moduleDir=join(appDir,'vendor/engramma')
const pin=JSON.parse(readFileSync(join(ROOT,'scripts/he02-module.json'),'utf8'))
for(const [file,expected] of Object.entries(pin.files))
 assert.equal(createHash('sha256').update(readFileSync(join(moduleDir,file))).digest('hex'),expected)
const prefix='sandbot-he02-'+process.pid
const addon=createRequire(import.meta.url)(moduleDir)
assert.equal(addon.buildInfo().commit,'8414ec2')
const s=await avviaSonda({prefix,appDir,envExtra:{SANDBOT_TEST_NO_LOCAL_MODELS:'1'}})
const root=join(s.data,'data','memory')
const requests=[]
let engine, grant, mode='start', until
const server=createServer(async (req,res)=>{
 try{
  if(req.url.endsWith('/models')){res.setHeader('content-type','application/json');res.end(JSON.stringify({data:[{id:'finto'}]}));return}
  if(!req.url.endsWith('/chat/completions')){res.writeHead(404);res.end();return}
  let raw=''
  for await(const part of req)raw+=part
  const prompt=JSON.stringify(JSON.parse(raw).messages)
  const flags=Object.fromEntries(['Zaffiro','Corallo','Riscontro','Olivina'].map(k=>[k,prompt.includes(k)]))
  requests.push({mode,...flags})
  console.log('model',requests.at(-1))
  res.writeHead(200,{'Content-Type':'text/event-stream'})
  const chunk=(delta,finish_reason=null)=>'data: '+JSON.stringify({id:'local',object:'chat.completion.chunk',created:1,model:'finto',choices:[{index:0,delta,finish_reason}]})+'\n\n'
  res.write(chunk({role:'assistant',content:''}))
  if(['revoke','renew','expiry'].includes(mode)){
   res.write(chunk({content:'SospesoHE02'}))
   if(mode==='expiry')await wait(until-Date.now()+120)
   else{
    await engine.grants.revoke(grant.id)
    if(mode==='renew')grant=await engine.grants.concede({host:grant.subject,on:'utente',actions:['read']})
   }
  }
  res.end(chunk({content:'Riscontro '+mode+'.'},'stop')+'data: [DONE]\n\n')
 }catch(error){console.error(error);res.destroy()}
})
try{
 mkdirSync(report,{recursive:true})
 cpSync(fixture,root,{recursive:true})
 const fake=join(s.tmp,'container')
 writeFileSync(fake,'#!/bin/sh\nexec "'+process.execPath+'" "'+join(ROOT,'scripts','fake-container.mjs')+'" "$@"\n',{mode:0o755})
 Object.assign(s.env,{SANDBOT_TEST_CONTAINER_CLI:fake,SANDBOT_TEST_CONTAINER_MODE:'ready',SANDBOT_TEST_CONTAINER_LOG:fake+'.log',SANDBOT_TEST_CONTAINER_APP_ROOT:fake+'-app-root'})
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 await s.avvia()
 await s.attendi('!!window.sandbot?.listAgents',{entro:30000})
 const [a]=await s.rpc('listAgents()')
 const b=await s.rpc("createAgent('Secondo','Prova locale')")
 const rpc=(key,...args)=>s.rpc(key+'('+args.map(v=>JSON.stringify(v)).join(',')+')')
 const overview=await rpc('memoryOverview',a.id)
 console.log('engine',overview.engine)
 assert.equal(overview.engine.version,addon.version())
 engine=await addon.Engine.open({root,actor:'homun',embedder:'none'})
 assert.equal((await engine.grants.list()).preset,'gestisci')
 const actor=bot=>'homun:bot-'+bot.id
 const allow=(host,on,actions=['read'],extra={})=>engine.grants.concede({host,on,actions,...extra})
 for(const [cell,tag] of [['bot-'+a.id,'Corallo'],['bot-'+b.id,'Olivina'],['utente','Zaffiro']]){
  await allow('homun',cell,['read','write'])
  const c=await engine.cell(cell,{actor:'homun'})
  const note={body:'Colore '+tag,source:'homun',tags:['core'],confidence:'stated'}
  if(cell==='utente'){
   const old=await c.put({...note,body:'Prima versione del colore'})
   await c.put({...note,id:old.id})
  }else await c.put(note)
 }
 await allow(actor(a),'bot-'+a.id)
 await allow(actor(b),'bot-'+b.id)
 grant=await allow(actor(a),'utente')
 await rpc('saveProvider',{id:'finto',name:'Locale',kind:'openai-compatible',baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',enabled:true,apiKey:'synthetic'})
 await rpc('settingsSet','models.main',{providerId:'finto',model:'finto',thinking:null})
 for(const bot of [a,b])await rpc('updateAgent',bot.id,{providerId:'finto',model:'finto'})
 for(const step of ['welcome','model','computer','approvals'])await rpc('onboardingAdvance',step,'skipped')
 await s.attendi("!!document.querySelector('form textarea')",{entro:15000})
 await s.eval('window.he02Leak=false;window.sandbot.onEvent(e=>{if(JSON.stringify(e).includes("SospesoHE02"))window.he02Leak=true})')
 async function turn(bot,name,allowed,stop=false,prior=false){
  mode=name
  const before=await rpc('getEntries',bot.id)
  const at=before.at(-1)?.id??0
  const count=requests.length
  if(name==='iniziale')await s.invia('Quale colore? iniziale')
  else await s.eval('await window.sandbot.sendMessage('+JSON.stringify(bot.id)+',"Quale colore? '+name+'",[])')
  await s.attendi('(await window.sandbot.getEntries('+JSON.stringify(bot.id)+','+at+')).some(e=>e.meta?.turnEnd)',{entro:stop?85000:20000,motivo:name})
  const entries=await rpc('getEntries',bot.id,at)
  const state=entries.find(e=>e.meta?.turnEnd)?.meta.turnEnd
  console.log(name,state,entries.map(e=>e.kind))
  assert.equal(requests.length,count+1)
  assert.deepEqual(requests.at(-1),{mode:name,Zaffiro:allowed,Corallo:bot===a,Riscontro:prior,Olivina:bot===b})
  assert.equal(state,stop?'STOPPED':'FINISHED')
  assert.equal(await s.eval('return window.he02Leak'),false)
  assert.ok(!JSON.stringify(entries).includes('SospesoHE02'))
  assert.equal(entries.filter(e=>e.kind==='send-message'&&e.content==='Riscontro '+name+'.').length,stop?0:1)
 }
 await s.viewport(1200,820)
 await s.clicRigaBarra(a.name)
 await s.assesta()
 writeFileSync(join(report,'prima.png'),await s.screenshotRaw())
 await turn(a,'iniziale',true)
 await turn(b,'separato',false)
 await turn(a,'revoke',true,true,true)
 const stopped=await rpc('getEntries',a.id)
 assert.equal(stopped.filter(e=>e.meta?.ui?.id==='memory.accessChanged').length,1)
 for(const theme of ['chiaro','scuro']){
  await s.tema(theme)
  await s.assesta()
  writeFileSync(join(report,theme+'.png'),await s.screenshotRaw())
 }
 await engine.close()
 engine=null
 const daemons=findProbeDaemons(prefix)
 assert.equal(daemons.length,1)
 process.kill(daemons[0].pid,'SIGTERM')
 for(let i=0;i<200 && findProbeDaemons(prefix).some(d=>d.pid===daemons[0].pid);i++)await wait(100)
 await s.attendi('await window.sandbot.listAgents().then(a=>a.length>=2).catch(()=>false)',{entro:45000})
 assert.ok(findProbeDaemons(prefix).some(d=>d.pid!==daemons[0].pid))
 engine=await addon.Engine.open({root,actor:'homun',embedder:'none'})
 assert.equal((await rpc('getEntries',a.id)).filter(e=>e.content==='Riscontro iniziale.').length,1)
 console.log('PASS daemon restart and saved answer')
 await turn(a,'successivo',false)
 await s.attendiTesto('Riscontro successivo.')
 await s.assesta()
 writeFileSync(join(report,'ripresa.png'),await s.screenshotRaw())
 const ownerHits=await rpc('memorySearch',a.id,'Zaffiro')
 assert.ok(ownerHits.some(h=>h.body.includes('Zaffiro')))
 const detail=await rpc('memoryNote',a.id,ownerHits.find(h=>h.body.includes('Zaffiro')).id)
 assert.equal(detail.note.body,'Colore Zaffiro')
 assert.ok(detail.history.some(v=>v.note.body==='Prima versione del colore'))
 grant=await allow(actor(a),'utente')
 await turn(a,'renew',true,true)
 await turn(a,'rinnovo',true)
 await engine.grants.revoke(grant.id)
 grant=await allow(actor(a),'utente',['read'],{until:'+1m'})
 until=Date.parse(grant.until)
 await turn(a,'expiry',true,true)
 await turn(a,'scaduto',false)
 await turn(b,'invariato',false,false,true)
 assert.equal(requests.length,9)
 console.log('PASS desktop',requests.length)
} catch(error){console.error(s.appLog().slice(-1100));throw error}
finally{
 await engine?.close()
 server.closeAllConnections()
 server.close()
 const cleanup=await s.fine()
 console.log('cleanup',cleanup)
 assert.deepEqual(cleanup,{cartelleRimaste:[],conteggio:0,tentativiLocali:[],llamaDellaCorsa:[]})
}
