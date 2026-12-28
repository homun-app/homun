import { avviaSonda } from './lib/sonda.mjs'
import { preparaDeterministica } from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'

const label = 'Alex Demo'
const messages = []
const model = modelloFinto({ inspectMessages: rows => messages.push(JSON.stringify(rows)) })
model.mdText = 'Ricevuto.'
const local = ollamaFinto()
const providerPort = await model.avvia()
const url = await local.avvia()
const s = await avviaSonda({ prefix: 'sandbot-account-name-' + process.pid,
  envExtra: { SANDBOT_TEST_LOCAL_LLM_URLS: 'ollama=' + url } })
const wait = (expr, motivo) => s.attendi(expr,{entro:15000,motivo})
const account = "document.querySelector('[data-testid=account-name]')"
const check = async name => {
  await wait(account + "?.textContent==='Alex Demo'",'synthetic sidebar name')
  assert.equal(await s.eval("return document.querySelector('main').innerText.includes('Alex Demo')"), false)
  if (process.env.SHOTS) writeFileSync(process.env.SHOTS+'/'+name+'.png',await s.screenshotRaw())
}
let porta
try {
  porta = (await s.avvia()).porta
  const { ctx } = await preparaDeterministica(s,{providerPort})
  const bot = JSON.stringify(ctx.mainBot.id)
  await s.viewport(1100,800,{scala:1})
  await s.tema('chiaro')
  await s.rpc(`sendMessage(${bot},"Controllo privato 085")`)
  await wait(`(await window.sandbot.getEntries(${bot},0)).some(e=>e.content.includes("Ricevuto."))`,'private reply')
  await check('private')
  model.mode = 'tools'
  model.script.push({toolCalls:[{name:'post_to_group',args:{groupId:ctx.group.id,text:'Ricevuto.'}}]}, {text:'Fatto.'})
  await s.rpc(`groupSendUser(${ctx.group.id},"Controllo squadra 085")`)
  await wait(`(await window.sandbot.groupMessages(${ctx.group.id})).some(e=>e.text.includes("Ricevuto."))`,'team reply').catch(async error => {
    console.log('team request reached the model',messages.some(text=>text.includes('Controllo squadra 085')))
    console.log('team tool available',model.requests.some(r=>r.tools.includes('post_to_group')))
    console.log('team rows',(await s.rpc(`groupMessages(${ctx.group.id})`)).map(row=>[row.authorKind,row.text.slice(0,40)]))
    throw error
  })
  const rows = await s.rpc(`groupMessages(${ctx.group.id})`)
  const user = rows.find(e=>e.text==='Controllo squadra 085')
  assert.equal(user.authorName,'user')
  assert.equal(JSON.stringify(rows).includes(label),false)
  assert.equal(JSON.stringify(await s.rpc(`getEntries(${bot},0)`)).includes(label),false)
  await s.eval('location.reload();return true')
  await wait(account + "?.textContent==='Alex Demo'",'reloaded name')
  await wait(`[...document.querySelectorAll('[data-testid=row-name]')].some(x=>x.textContent.includes(${JSON.stringify(ctx.teamName)}))`,'reloaded team')
  await s.eval(`[...document.querySelectorAll('[data-testid=row-name]')].find(x=>x.textContent.includes(${JSON.stringify(ctx.teamName)})).click();return true`)
  await wait("document.querySelector('main').innerText.includes('Controllo squadra 085')",'team chat')
  await s.tema('scuro')
  await check('team')
  for (const marker of ['Controllo privato 085','Controllo squadra 085']) assert.ok(messages.some(text=>text.includes(marker)),marker)
  assert.ok(messages.every(text=>!text.includes(label)))
  console.log('PASS synthetic account, private and team histories and model messages')
} finally {
  const clean=await s.fine({porta})
  model.chiudi()
  await local.chiudi()
  assert.equal(clean.conteggio,0)
  assert.deepEqual(clean.tentativiLocali,[])
  assert.deepEqual(clean.llamaDellaCorsa,[])
}
