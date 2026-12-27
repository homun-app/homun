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
import { cpSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
const launch = name => avviaSonda({ prefix: 'sandbot-page-version-'+name+'-'+process.pid,
  envExtra: { SANDBOT_TEST_LOCAL_LLM_URLS: 'ollama=' + url } })
const sleep = n => new Promise(resolve=>setTimeout(resolve,n))
async function finish(s, porta) {
  const clean = await s.fine({porta})
  assert.equal(clean.conteggio,0)
  assert.deepEqual(clean.tentativiLocali,[])
  assert.deepEqual(clean.llamaDellaCorsa,[])
}
const s = await launch('chat')
const wait = (expr,motivo) => s.attendi(expr,{entro:15000,motivo})
const tool = (name,args) => ({toolCalls:[{name,args}]})
const tools = () => tool('find_tools',{group:'documents'})
const title = 'Controllo prezzi'
const content = '# Controllo prezzi\n\n- [ ] Conferma\n\nLotto ALFA prezzo 10'
const screenshot = async name => {
  if(process.env.SHOTS) writeFileSync(join(process.env.SHOTS,name+'.png'),await s.screenshotRaw())
}
let porta
try {
  porta=(await s.avvia()).porta
  await preparaDeterministica(s,{providerPort})
  await s.viewport(1200,820,{scala:1})
  model.mode='tools'
  model.script.push(tools(),tool('document',{action:'write',title,content}),{text:'Pagina listini salvata.'})
  await s.invia('Salva una pagina con il controllo prezzi del lotto ALFA.')
  await wait(`(await window.sandbot.libraryList()).some(i=>i.title==='${title}')`,'page created via model')
  const {id}=(await s.rpc('libraryList()')).find(i=>i.title===title)
  const open = async version => {
    await s.eval(`if (!document.querySelector('[data-testid=library-panel]')) [...document.querySelectorAll('button')].find(x=>x.innerText.trim()==='Libreria').click();return true`)
    await s.clic('library-open-'+id)
    await wait(`document.querySelector('[data-testid=page-version]')?.innerText.includes('Versione ${version},') && !!document.querySelector('.page-prose input:enabled')`,'open '+version)
  }
  await sleep(900)
  await open(1)
  await s.eval("document.querySelector('[data-testid=page-view] details').open=true;return true")
  await s.scrivi('[data-testid=page-view] details textarea','PERSONAL_NOTE_219')
  await wait(`(await window.sandbot.pageMarks('${id}',1)).note==='PERSONAL_NOTE_219'`,'note ready')
  const dir=join(s.data,'data','library',id)
  writeFileSync(join(dir,'v2.md'),content.replace('ALFA','BETA'))
  withDb(s,db=>db.prepare('UPDATE library_items SET current_version=2 WHERE id=?').run(id))
  const edit = () => tool('document',{action:'edit',id,edits:[{old:'prezzo 10',new:'prezzo 15'}]})
  const read = () => tool('document',{action:'read',id})
  const ask = async text => {
    await s.scrivi('[data-testid=library-request]', text)
    await s.clic('library-send')
  }
  const close = async () => {
    await s.eval(`document.querySelector('[data-testid="page-view"] [data-col-head="colonna"] > button').click();return true`)
    await wait("!document.querySelector('[data-testid=page-view]')", 'closed')
  }
  const start = seen.length
  model.script.push(tools(),read(),edit(),{text:'La pagina è cambiata. Riaprila prima di correggere il prezzo.'})
  await ask('Leggi la pagina aperta e correggi il prezzo da 10 a 15.')
  await wait(`(await window.sandbot.getEntries((await window.sandbot.listAgents())[0].id)).some(e=>e.kind==='tool-result' && e.content.includes('page changed'))`,'stale edit rejected')
  await sleep(800)
  const calls = seen.slice(start).flat()
  assert.ok(calls.some(m=>m.role==='user' && String(m.content).includes('id '+id+', version 1')))
  assert.ok(calls.some(m=>m.role==='tool' && String(m.content).includes('ALFA prezzo 10')))
  assert.ok(!JSON.stringify(calls).includes('PERSONAL_NOTE_219'))
  assert.deepEqual((await s.rpc(`libraryGet('${id}')`)).versions,[1,2])
  console.log('v1 prompt, v1 tool read, v2 preserved, private note excluded')
  await close()
  await open(2)
  model.script.push(tools(),edit(),read(),{text:'Prezzo corretto nella pagina.'})
  await ask('Adesso correggi il prezzo da 10 a 15 nella pagina aggiornata.')
  await wait(`(await window.sandbot.libraryGet('${id}')).content.includes('BETA prezzo 15')`,'fresh edit')
  await sleep(1000)
  await close()
  await open(3)
  await wait("document.body.innerText.includes('BETA prezzo 15')",'saved page reopened')
  assert.deepEqual((await s.rpc(`libraryGet('${id}')`)).versions,[1,2,3])
  assert.equal((await s.rpc(`libraryGet('${id}',1)`)).content,content)
  assert.ok(seen.slice(start).flat().some(m=>m.role==='tool' && String(m.content).includes('BETA prezzo 15')))
  await screenshot('reopened')
} catch(error) {
  console.error(error,model.requests.map(r=>r.lastUser.slice(-80)))
  console.log(seen.at(-1)?.filter(m=>m.role==='tool').map(m=>String(m.content).slice(-180)))
  await screenshot('failure').catch(()=>{})
  process.exitCode=1
} finally {
  await finish(s,porta)
  model.chiudi()
  await local.chiudi()
}
if(!process.exitCode) console.log('PASS page version')
