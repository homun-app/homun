import { avviaSonda } from './lib/sonda.mjs'
import { preparaDeterministica, withDb } from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
const seen = []
const model = modelloFinto({inspectMessages: messages => seen.push(messages)})
const local = ollamaFinto()
const providerPort = await model.avvia()
const url = await local.avvia()
const s = await avviaSonda({ prefix: 'sandbot-task-catalog-' + process.pid,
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
      entry.run(bot,title,JSON.stringify({message:{type:'task',taskId:id,title}}),time)
      const prompt = i===6?'Quale listino uso per Alfa?':'Quale listino uso per Beta?'
      const widget = {type:'widget',prompt,options:[{label:'Dicembre',value:'dic'},{label:'Novembre',value:'nov'}]}
      const q = Number(entry.run(bot,prompt,JSON.stringify({taskId:id,message:widget}),time+1).lastInsertRowid)
      ids.push({id,q})
    }
  })
  model.mode = 'tools'
  model.script.push({text:'Quale numero vuoi riprendere?'})
  await s.invia('Quali confronti sono ancora aperti?')
  await wait("document.body.innerText.includes('Quale numero vuoi riprendere?')",'direct chat')
  const [a,b] = ids
  const prompt = seen.at(-1)
  const system = prompt.filter(m=>m.role==='system').map(m=>m.content).join(' ')
  assert.ok(system.includes(`Open tasks at turn start: #${a.id} needs_input, #${b.id} needs_input.`))
  for (const {id} of ids) assert.ok(prompt.some(m=>m.role==='tool' && m.content.includes('Created task #'+id+'.')))
  assert.doesNotMatch(JSON.stringify(prompt),/Quale listino uso/)
  await sleep(600)
  const offset = seen.length
  model.script.push({text:'Uso dicembre per Beta.'})
  assert.ok((await s.rpc(`widgetRespond(${JSON.stringify(bot)},${b.q},"dic")`)).ok)
  await wait("document.body.innerText.includes('Uso dicembre per Beta.') || (await window.sandbot.getEntries("+JSON.stringify(bot)+")).some(e=>e.content.includes('Uso dicembre per Beta.'))",'task reply')
  const continuation = JSON.stringify(seen.slice(offset))
  assert.match(continuation,/Quale listino uso per Beta/)
  assert.match(continuation,/Dicembre/)
  assert.doesNotMatch(continuation,/Quale listino uso per Alfa|Open tasks at turn start/)
  console.log('PASS direct chat IDs and isolated Beta continuation',ids)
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
if (!process.exitCode) console.log('PASS task catalog')
