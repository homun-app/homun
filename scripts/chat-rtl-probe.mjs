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
const s = await avviaSonda({ prefix: 'sandbot-chat-rtl-' + process.pid,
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
  const md = ['API 42 — هذه هي **تفاصيل** الطلب الجديد.',
    'פרטים נוספים `SKU-123` זמינים כאן.',
    '| منبع | قیمت |\n| --- | --- |\n| تهران | ۱۲۳ |',
    '| Item | Price |\n| --- | --- |\n| Sedia | 29 EUR |',
    '~~~text\nمجموع = price * 2\n~~~'].join('\n\n')
  withDb(s,db=>{
    const add=db.prepare("INSERT INTO entries(agent_id,kind,role,content,meta,created_at) VALUES(?,'message',?,?,'{}',?)")
    add.run(bot,'user','שלום עולם',Date.now()-1)
    add.run(bot,'assistant',md,Date.now())
    const row=db.prepare("INSERT INTO group_messages(group_id,author_kind,author_id,author_name,text,reply_to,root_id,depth,automatic,summary,created_at) VALUES(?,'agent',?,?,?,NULL,NULL,0,0,0,?)").run(ctx.group.id,bot,ctx.mainName,md,Date.now())
    db.prepare('UPDATE group_messages SET root_id = ? WHERE id = ?').run(row.lastInsertRowid,row.lastInsertRowid)
  })
  await s.viewport(1100,900,{scala:1})
  await s.eval('location.reload();return true')
  const check=async name=>{
    await wait("[...document.querySelectorAll('main table')].some(t=>t.textContent.includes('تهران'))",'two tables')
    await s.scrivi('main form textarea','مرحبا بالعالم')
    await s.eval("document.querySelector('main form textarea').focus();return true")
    for (const type of ['rawKeyDown','keyUp']) await s.tasto({type,key:'ArrowLeft',code:'ArrowLeft',windowsVirtualKeyCode:37})
    await wait("document.activeElement?.value==='مرحبا بالعالم'",'focus and text after cursor movement')
    await sleep(350)
    await s.eval("const view=document.querySelector('main .chat-transcript');view.scrollTop=view.scrollHeight;return true")
    await wait("Array.from(document.querySelectorAll('main pre')).some(e=>e.textContent.includes('مجموع') && e.getBoundingClientRect().bottom<=document.querySelector('main form textarea').getBoundingClientRect().top)",'last line reachable')
    await shot(name)
    const result=await s.eval(`
      const dir=e=>getComputedStyle(e).direction
      const target=[...document.querySelectorAll('main table')].find(t=>t.textContent.includes('تهران')).parentElement.parentElement
      const tables=[...target.querySelectorAll('table')]
      const x=e=>e.getBoundingClientRect().x
      const p=[...document.querySelectorAll('main p')].filter(e=>/API 42|פרטים/.test(e.textContent))
      return [...p.map(dir),...tables.map(t=>x(t.rows[0].cells[0])>x(t.rows[0].cells[1])), ...tables.map(t=>t.rows[0].cells[0].textContent),dir(target.querySelector('pre')),dir(target.querySelector('code')),dir(document.querySelector('main form textarea')),dir(document.body),document.documentElement.scrollWidth<=innerWidth]`)
    console.log(name,result)
    assert.deepEqual(result,['rtl','rtl',true,false,'منبع','Item','ltr','ltr','rtl','ltr',true])
    await s.scrivi('main form textarea','Offerta')
    await wait("getComputedStyle(document.querySelector('main form textarea')).direction==='ltr'",'latin')
  }
  await wait("document.body?.innerText.includes('שלום עולם')",'chat ready')
  await s.tema('chiaro')
  await check('chat')
  assert.equal(await s.eval("return getComputedStyle([...document.querySelectorAll('[data-chat-text]')].find(e=>e.textContent.includes('שלום עולם'))).direction"),'rtl')
  await s.eval(`[...document.querySelectorAll('[data-testid="row-name"]')].find(x=>x.textContent.includes(${JSON.stringify(ctx.teamName)})).click();return true`)
  await wait("!document.body.innerText.includes('שלום עולם') && document.body.innerText.includes('تهران')",'team')
  await s.tema('scuro')
  await s.viewport(920,800,{scala:1})
  await check('team')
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
if (!process.exitCode) console.log('PASS RTL')
