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
const launch = name => avviaSonda({ prefix: 'sandbot-jump-'+name+'-'+process.pid,
  envExtra: { SANDBOT_TEST_LOCAL_LLM_URLS: 'ollama=' + url } })
const sleep = n => new Promise(resolve=>setTimeout(resolve,n))
async function finish(s, porta) {
  const clean = await s.fine({porta})
  assert.equal(clean.conteggio,0)
  assert.deepEqual(clean.tentativiLocali,[])
  assert.deepEqual(clean.llamaDellaCorsa,[])
}
const s = await launch('after')
const wait = (expr,motivo) => s.attendi(expr,{entro:8000,motivo})
const shot = async name => {
  if(process.env.SHOTS) writeFileSync(join(process.env.SHOTS,name+'.png'),await s.screenshotRaw())
}
let porta, group, old, recent
try {
  const first = await launch('before')
  let port
  try {
    port = (await first.avvia()).porta
    const {ctx} = await preparaDeterministica(first,{providerPort})
    group = ctx.group.id
    mkdirSync(join(s.data,'data'),{recursive:true})
    withDb(first,db=>{
      const post=db.prepare("INSERT INTO group_messages(group_id,author_kind,author_name,text,depth,automatic,summary,created_at) VALUES(?,'user','user',?,0,0,0,?)")
      const packet=db.prepare("INSERT INTO private_posts(root,group_id,recipient,name,files,status) VALUES(?,?,?,?,?,'answered')")
      for(let i=1;i<=60;i++) {
        const id=Number(post.run(group,'Controllo ordine '+i,Date.now()-100000+i*1000).lastInsertRowid)
        db.prepare('UPDATE group_messages SET root_id=? WHERE id=?').run(id,id)
        if(i!==8 && i!==44) continue
        if(i===8) old=id
        else recent=id
        const data=Buffer.from('Ordine '+i)
        packet.run(id,group,ctx.mainBot.id,ctx.mainName,JSON.stringify([{name:'Ordini.txt',size:data.length}]))
        db.prepare('INSERT INTO private_chunks VALUES(?,0,0,?)').run(id,data)
      }
      db.prepare('VACUUM INTO ?').run(s.db)
    })
    cpSync(first.data,s.data,{recursive:true,filter:path=>!path.includes('sandbot.db') && !path.includes('Singleton') && !path.includes('Cache') && !path.includes('LOCK')})
    console.log('seed',first.pid,group,old,recent)
  } finally {await finish(first,port)}
  porta=(await s.avvia()).porta
  console.log('restart',s.pid)
  await s.viewport(1200,820,{scala:1})
  await wait("!!document.querySelector('main form textarea')",'chat ready')
  const library = async () => {
    await s.eval(`[...document.querySelectorAll('button')].find(x=>x.innerText.trim()==='Libreria').click();return true`)
    await s.clic('library-tab-artifacts')
    await wait("!!document.querySelector('[data-testid=library-uploads]')",'library files')
  }
  const action = async (index,label='Altre azioni · Ordini.txt') => {
    const selector=`button[aria-label="${label}"]`
    await wait(`document.querySelectorAll('${selector}').length>${index}`,'file actions')
    await s.eval(`const b=document.querySelectorAll('${selector}')[${index}];b.focus();return true`)
    for(const type of ['rawKeyDown','keyUp']) await s.tasto({type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
    await wait(`[...document.querySelectorAll('[role=menuitem]')].some(x=>x.innerText.includes('Vai al messaggio'))`,'jump menu')
    await s.eval(`[...document.querySelectorAll('[role=menuitem]')].find(x=>x.innerText.includes('Vai al messaggio')).click();return true`)

  }
  const focused = async id => {
    await wait(`document.activeElement?.id==='post-${id}'`,'post focused '+id)
    const visible=await s.eval(`const e=document.getElementById('post-${id}');const r=e?.getBoundingClientRect();return [document.activeElement?.id, r?.top,r?.bottom,document.querySelector('main .chat-transcript')?.getBoundingClientRect().bottom]`)
    console.log('focus',id,visible)
    assert.equal(visible[0],'post-'+id)
    assert.ok(visible[1]>50 && visible[2]<=visible[3]+1)
  }
  await library()
  await action(1)
  await focused(old)
  await shot('library')
  await s.scrivi('main form textarea','Bozza intatta')
  await s.rpc(`groupSendUser(${group},'Nuovo ordine del team')`)
  await wait("document.body.innerText.includes('Nuovo ordine del team')",'incoming')
  await sleep(400)
  await focused(old)
  // the files of the team are in its column, «Artefatti»
  await s.eval(`if(!document.querySelector('[data-testid="team-overview"]'))document.querySelector('button[aria-label="Mostra il pannello della squadra"]')?.click();return true`)
  await wait("!!document.querySelector('[data-testid=\"team-produced\"] button')",'files of the team in its column')
  await s.eval(`document.querySelector('[data-testid="team-produced"] button').click();return true`)
  await wait("!!document.querySelector('[data-testid=team-artifacts]')",'team artifacts')
  await action(0,'Altre azioni su Ordini.txt')
  await focused(recent)
  await shot('team')
  for(const all of [false,true]) {
    await library()
    withDb(s,db=>all ? db.prepare('DELETE FROM group_messages WHERE group_id=?').run(group) : db.prepare('DELETE FROM group_messages WHERE id=?').run(recent))
    await action(0)
    await wait("!document.querySelector('section[aria-label=\"File della chat\"]')",'library closed')
    await wait("!!document.querySelector('[data-testid=message-jump-error]')",'missing message')
    assert.ok(await s.eval(`return !document.activeElement?.id?.startsWith('post-') && document.querySelector('main form textarea').value==='Bozza intatta'`))
    const notice = '[data-testid=message-jump-error]'
    assert.equal(await s.eval(`return document.querySelector('${notice}').textContent.trim()`),'Messaggio non più disponibile in questa chat.Chiudi')
    await shot(all?'empty':'missing')
    await s.eval(`document.querySelector('${notice} button').click();return true`)
    await wait(`!document.querySelector('${notice}')`,'dismiss notice')
    assert.equal(await s.eval("return document.querySelector('main form textarea').value"),'Bozza intatta')
    console.log(all?'empty':'missing','notice and dismiss OK')
  }
} catch(e) {
  console.error(e)
  await shot('failure').catch(()=>{})
  process.exitCode=1
} finally {
  await finish(s,porta)
  model.chiudi()
  await local.chiudi()
}
if(!process.exitCode) console.log('PASS message jump')
