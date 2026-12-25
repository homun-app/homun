import { avviaSonda } from './lib/sonda.mjs'
import { preparaDeterministica, withDb } from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
const model = modelloFinto()
const local = ollamaFinto()
const providerPort = await model.avvia()
const url = await local.avvia()
const s = await avviaSonda({ prefix: 'sandbot-away-return-' + process.pid,
  envExtra: { SANDBOT_TEST_LOCAL_LLM_URLS: 'ollama=' + url } })
const wait = (expr, motivo) => s.attendi(expr,{entro:8000,motivo})
const sleep = n => new Promise(resolve=>setTimeout(resolve,n))
const shot = async name => {
  await sleep(350)
  if (process.env.SHOTS) writeFileSync(process.env.SHOTS+'/'+name+'.png',await s.screenshotRaw())
}
let porta
try {
  porta = (await s.avvia()).porta
  const { ctx } = await preparaDeterministica(s,{providerPort})
  const bot = ctx.mainBot.id
  model.mdText = 'Controllo completato.'
  const other = (await s.rpc('listAgents()')).find(x=>x.name===ctx.botName).id
  const {id} = await s.rpc(`createRoutineTrigger("${other}","Rientro 099","Verifica al rientro 099",{type:"presence_return"})`)
  const set = (key,value)=>withDb(s, db=>db.prepare('INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)').run(key,JSON.stringify(value)))
  const state = ()=>withDb(s,db=>db.prepare('SELECT enabled,paused_for_away FROM routines WHERE id=?').get(id))
  const runs = ()=>withDb(s,db=>db.prepare('SELECT outcome FROM routine_runs WHERE routine_id=?').all(id))
  await s.viewport(1100,800,{scala:1})
  await s.tema('chiaro')
  set('mainAgentId',bot)
  set('awayPauseDays',1)
  set('minAwayHours',48)
  const before = model.requests.length
  set('presence.lastSeen',Date.now()-25*3600000)
  await s.rpc("presenceSignal('typing')")
  await wait("document.body.innerText.includes('Riattiva tutte')",'resume question')
  await shot('question')
  assert.equal(model.requests.length,before)
  assert.equal(state().paused_for_away,1)
  assert.equal(state().enabled,0)
  assert.equal(runs().length,0)
  await s.eval("const b=document.querySelector('[data-testid=widget-option-resume-away]');b.focus();return true")
  for(const type of ['keyDown','keyUp']) await s.tasto({type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:type==='keyDown'?'\r':''})
  await wait(`(await window.sandbot.listRoutines("${other}")).some(r=>r.id===${id}&&r.enabled)`,'enabled')
  await s.tema('scuro')
  await shot('resumed')
  assert.equal(state().paused_for_away,0)
  assert.equal(runs().length,0)
  set('minAwayHours',1)
  set('lookaround.lastAt',Date.now())
  set('presence.lastSeen',Date.now()-2*3600000)
  await s.rpc("presenceSignal('typing')")
  await s.rpc("presenceSignal('typing')")
  for(let i=0;i<100 && !runs()[0]?.outcome;i++) await sleep(150)
  assert.deepEqual(runs().map(r=>r.outcome),['ok'])
  console.log('PASS pause, question, keyboard resume, next return once')
} catch(error) {
  console.error(error)
  await shot('failure').catch(()=>{})
  process.exitCode=1
} finally {
  const clean=await s.fine({porta})
  model.chiudi()
  await local.chiudi()
  assert.equal(clean.conteggio,0)
  assert.deepEqual(clean.tentativiLocali,[])
  assert.deepEqual(clean.llamaDellaCorsa,[])
}
