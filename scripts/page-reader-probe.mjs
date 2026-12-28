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
import { cpSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
const launch = name => avviaSonda({ prefix: 'sandbot-reader-'+name+'-'+process.pid,
  envExtra: { SANDBOT_TEST_LOCAL_LLM_URLS: 'ollama=' + url } })
const sleep = n => new Promise(resolve=>setTimeout(resolve,n))
async function finish(s, porta) {
  const clean = await s.fine({porta})
  assert.equal(clean.conteggio,0)
  assert.deepEqual(clean.tentativiLocali,[])
  assert.deepEqual(clean.llamaDellaCorsa,[])
}
import { readFileSync, renameSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
const id = 'lib_gall_01'
const md = '# Consegne\n\n## Verifica\n\n- [ ] Conferma indirizzo\n- [x] Richiedi listino\n\nLotto ALFA'
const note = 'Nota riservata 782'
const checks = '.page-prose input[type=checkbox]'
const text = '[data-testid=page-view] details textarea'
const shot = async (s,name) => {
  if(process.env.SHOTS) writeFileSync(join(process.env.SHOTS,name+'.png'),await s.screenshotRaw())
}
async function open(s) {
  await s.viewport(1200,820,{scala:1})
  await s.attendi("!!document.querySelector('main form textarea')",{entro:12000,motivo:'chat ready'})
  await s.eval(`[...document.querySelectorAll('button')].find(x=>x.innerText.trim()==='Libreria').click();return true`)
  await s.clic('library-open-'+id)
  await s.attendi(`!!document.querySelector('${text}') && document.querySelectorAll('${checks}:enabled').length===2`,{entro:8000,motivo:'page ready'})
}
async function exportPage(s,format,fail=false) {
  await s.eval(`const b=document.querySelector('[data-testid=page-export]');b.focus();return true`)
  for(const type of ['rawKeyDown','keyUp']) await s.tasto({type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
  await s.attendi(`[...document.querySelectorAll('[role=menuitem]')].some(x=>x.innerText.trim()==='${format}')`,{entro:4000,motivo:'export choices'})
  await s.eval(`[...document.querySelectorAll('[role=menuitem]')].find(x=>x.innerText.trim()==='${format}').click();return true`)
  if(fail) {
    await s.attendi("document.body.innerText.includes('Esportazione non riuscita. Riprova.')",{entro:8000,motivo:'export error'})
    return
  }
  await s.attendi(`document.querySelector('[data-testid=page-export-path]')?.innerText.endsWith('.${format}')`,{entro:15000,motivo:'export '+format})
  const path = await s.eval("return document.querySelector('[data-testid=page-export-path]').innerText")
  assert.ok(path.startsWith(join(s.home,'Downloads','Homun')+'/'))
  const contents=format==='pdf'?execFileSync('pdftotext',[path,'-'],{encoding:'utf8'}):readFileSync(path,'utf8')
  assert.match(contents,/ALFA/)
  assert.doesNotMatch(contents,/BETA|782/)
  if(format==='md') assert.equal(contents,md)
  console.log(format,'v1 only',contents.length)
}
const s = await launch('after')
let porta
try {
  const first = await launch('before')
  let port
  try {
    port = (await first.avvia()).porta
    await preparaDeterministica(first,{providerPort})
    writeFileSync(join(first.data,'data','library',id,'v1.md'),md)
    withDb(first,db=>db.prepare('UPDATE library_items SET title=? WHERE id=?').run('Consegne',id))
    await open(first)
    await first.eval(`document.querySelector('${checks}').click();document.querySelector('[data-testid=page-view] details').open=true;return true`)
    await first.scrivi(text,note)
    await first.attendi(`(await window.sandbot.pageMarks('${id}',1)).note==='${note}'`,{entro:5000,motivo:'saved note'})
    mkdirSync(join(s.data,'data'),{recursive:true})
    withDb(first,db=>db.prepare('VACUUM INTO ?').run(s.db))
    cpSync(first.data,s.data,{recursive:true,filter:path=>!path.includes('sandbot.db') && !path.includes('Singleton') && !path.includes('Cache') && !path.includes('LOCK')})
    console.log('saved',first.pid)
  } catch(e) {await shot(first,'first-failure').catch(()=>{});throw e}
  finally {await finish(first,port)}
  porta=(await s.avvia()).porta
  await open(s)
  console.log('restart',s.pid)
  await s.eval("document.querySelector('[data-testid=page-view] details').open=true;return true")
  assert.deepEqual(await s.eval(`return [...document.querySelectorAll('${checks}')].map(e=>e.checked)`),[true,true])
  assert.equal(await s.eval(`return document.querySelector('${text}').value`),note)
  assert.deepEqual(await s.eval(`return [...document.querySelectorAll('${checks}')].map(e=>e.getAttribute('aria-label'))`),['Conferma indirizzo','Richiedi listino'])
  assert.equal(await s.eval(`return getComputedStyle(document.querySelector('${checks}').closest('li')).listStyleType`),'none')
  await shot(s,'saved')
  const dir=join(s.data,'data','library',id)
  writeFileSync(join(dir,'v2.md'),md.replace('ALFA','BETA'))
  withDb(s,db=>db.prepare('UPDATE library_items SET current_version=2 WHERE id=?').run(id))
  for(const fmt of ['md','html','pdf','md']) await exportPage(s,fmt)
  assert.equal(readdirSync(join(s.home,'Downloads','Homun')).length,4)
  renameSync(join(dir,'v1.md'),join(dir,'hold.md'))
  try {await exportPage(s,'html',true);await sleep(350);await shot(s,'failed')}
  finally {renameSync(join(dir,'hold.md'),join(dir,'v1.md'))}
  await exportPage(s,'html')
  await s.attendi("!document.querySelector('[role=menu]')",{entro:4000,motivo:'export menu closed'})
  for (const type of ['rawKeyDown', 'keyUp']) await s.tasto({ type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await s.attendi(`!document.querySelector('[data-testid=page-view]') && document.activeElement?.dataset.testid === 'library-open-${id}'`, { entro: 5000, motivo: 'Esc riporta il fuoco alla scheda' }).catch(async e => { console.log('focus', await s.eval(`const a=document.activeElement;return [a?.tagName,a?.dataset.testid,a?.getAttribute('aria-label'),!!document.querySelector('[data-testid=page-view]'),!!document.querySelector('[data-testid=library-open-${id}]')]`)); throw e })
  await s.clic('library-open-'+id)
  await s.attendi(`!!document.querySelector('${text}') && document.body.innerText.includes('BETA')`,{entro:6000,motivo:'revision 2'})
  assert.equal(await s.eval(`return document.querySelector('${text}').value`),'')
  assert.equal(await s.eval(`return document.querySelector('${checks}').checked`),false)
  await s.clic('page-version')
  const historyButton = async label => {
    const selector=`[...document.querySelectorAll('button')].find(x=>x.innerText.trim()==='${label}')`
    await s.attendi('!!'+selector,{entro:5000,motivo:label})
    await s.eval(selector+'.click();return true')
  }
  await historyButton('v1')
  await s.attendi(`document.body.innerText.includes('ALFA') && document.querySelector('${text}')?.value==='${note}'`,{entro:5000,motivo:'v1 and original note'})
  await s.eval("document.querySelector('[data-testid=page-view] details').open=true;return true")
  await shot(s,'history')
  await historyButton('Ripristina v1 come nuova versione')
  await s.attendi("[...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='v3')",{entro:6000,motivo:'restored v3'})
  assert.equal((await s.rpc(`libraryGet('${id}')`)).content,md)
  assert.deepEqual(await s.rpc(`pageMarks('${id}',3)`),{note:'',checks:{}})
  assert.equal((await s.rpc(`pageMarks('${id}',1)`)).note,note)
} catch(e) {
  console.error(e)
  if(porta) await shot(s,'failure').catch(()=>{})
  process.exitCode=1
} finally {
  await finish(s,porta)
  model.chiudi()
  await local.chiudi()
}
if(!process.exitCode) console.log('PASS page reader')
