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
const s = await avviaSonda({ prefix: 'sandbot-task-resume-' + process.pid,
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
  const ids = []
  withDb(s,db=>{
    const task = db.prepare("INSERT INTO tasks(agent_id,title,status,created_at,updated_at,summary,untrusted,automatic) VALUES(?,?,?,?,?,'',0,0)")
    const entry = db.prepare("INSERT INTO entries(agent_id,kind,role,content,meta,created_at) VALUES(?,'send-message','assistant',?,?,?)")
    const now = Date.now()
    for (let i=1;i<=7;i++) {
      const title = i>5 ? 'Confronto listini' : 'Archivio '+i
      const time = now-(8-i)*60000
      const id = Number(task.run(bot,title,i>5?'needs_input':'done',time,time).lastInsertRowid)
      if(i<=5) continue
      const prompt = i===6?'Quale listino uso per Alfa?':'Quale listino uso per Beta?'
      const widget = {type:'widget',prompt,options:[{label:'Dicembre',value:'dic'},{label:'Novembre',value:'nov'}]}
      const q = Number(entry.run(bot,prompt,JSON.stringify({taskId:id,message:widget}),time+1).lastInsertRowid)
      ids.push({id,q})
    }
  })
  await s.viewport(1440,900,{scala:1})
  await s.eval('location.reload();return true')
  await wait("!!document.querySelector('form textarea')",'chat')
  await sleep(600)
  await s.tema('chiaro')
  if(!await s.eval('return !!document.querySelector(\'[data-testid="bot-panel"]\')')){
    await s.eval(`const b=[...document.querySelectorAll('button')].find(x=>/pannello del bot/i.test(x.title+' '+x.ariaLabel));b?.click();return !!b`)
  }
  // the two tasks that wait are jobs of the bot under «Aspetta te» (newest first); with the same title, a row says its number too
  const rows='[data-testid="bot-group-waiting"] [data-testid="bot-job"] > button'
  await shot('panel')
  console.log(await s.eval(`return [document.querySelector('[data-testid="bot-panel"]')?.innerText,[...document.querySelectorAll('[data-testid="row-name"]')].map(e=>e.innerText)]`))
  await wait('!!document.querySelector('+JSON.stringify(rows)+')','task list')
  await s.eval(`document.querySelector('${rows}')?.scrollIntoView({block:'center'});return true`)
  await shot('list')
  const labels=await s.eval(`return [...document.querySelectorAll('${rows}')].map(b=>b.innerText)`)
  console.log(labels,ids)
  assert.equal(labels.length,2)
  assert.deepEqual(labels.map(t=>t.split('\n')[0]),ids.toReversed().map(t=>`#${t.id} · Confronto listini`))
  const keyboard = async index => {
    assert.ok(await s.eval(`const r=document.querySelectorAll('${rows}')[${index}];r.focus();return document.activeElement===r`))
    for (const type of ['keyDown','keyUp']) await s.tasto({type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,...(type==='keyDown'?{text:'\r'}:{})})
  }
  await s.viewport(800,800,{scala:1})
  await wait(`!!document.querySelector('[aria-modal="true"] [data-testid="bot-panel"]')`,'narrow panel')
  await wait(`document.querySelectorAll('${rows}').length >= 2`,'narrow tasks')
  // Enter enters the job that waits; from inside it, «Rispondi» opens the task in the chat (the newest: Beta)
  await keyboard(0)
  await wait(`!!document.querySelector('[data-testid="bot-job-inside"]')`,'inside the job')
  await s.clic('bot-job-answer')
  await wait("document.body.innerText.includes('Quale listino uso per Beta?')",'open Beta')
  assert.equal(await s.eval("return document.body.innerText.includes('Quale listino uso per Alfa?')"),false)
  await wait(`!document.querySelector('[data-testid="bot-panel"]')`,'close overlay')
  await shot('beta')
  await s.viewport(1440,900,{scala:1})
  await wait(`!!document.querySelector('[data-testid="row-name"]')`,'restore navigation')
  await s.eval(`[...document.querySelectorAll('[data-testid="row-name"]')].find(x=>x.textContent.includes('Novità AI')).click();return true`)
  await wait("!document.body.innerText.includes('Interrompi task') && !document.body.innerText.includes('Quale listino uso per Beta?')",'switch bots')
  await s.tema('scuro')
  await s.eval(`[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Attività').click();return true`)
  await wait(`!!document.querySelector('[data-testid="activity-panel"]')?.innerText.includes('Confronto listini')`,'activity list')
  await shot('activity')
  // approved mockups of 27 December 2026: a row (ListRow, role=button) opens the right column; «Apri la chat» opens the chat on the job
  await s.eval(`[...document.querySelectorAll('[data-testid="activity-panel"] [role="button"]')].find(x=>x.innerText.includes('#${ids[0].id} · Confronto listini')).click();return true`)
  await wait(`!!document.querySelector('[data-testid="activity-detail"]')`,'activity column')
  await s.eval(`[...document.querySelectorAll('[data-testid="activity-detail"] button')].find(x=>x.innerText.trim()==='Apri la chat').click();return true`)
  await wait("document.body.innerText.includes('Quale listino uso per Alfa?')",'open Alfa')
  assert.equal(await s.eval("return document.body.innerText.includes('Quale listino uso per Beta?')"),false)
  await shot('alfa')
  await s.clic('widget-option-dic')
  await sleep(1400)
  withDb(s,db=>{
    const values=ids.map(({q})=>JSON.parse(db.prepare('SELECT meta FROM entries WHERE id=?').get(q).meta).respondedValue)
    const jobs=db.prepare("SELECT json_extract(payload_json,'$.taskId') AS task, json_extract(payload_json,'$.respondedTo') AS question FROM jobs WHERE kind='task-run'").all()
    console.log('reply',values,jobs)
    assert.deepEqual(values,['dic',undefined])
    assert.deepEqual(jobs.map(x=>[x.task,x.question]),[[ids[0].id,ids[0].q]])
  })
} catch(e) {
  console.error(e)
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
if (!process.exitCode) console.log('PASS open task')
