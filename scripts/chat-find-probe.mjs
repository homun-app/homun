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
const s = await avviaSonda({ prefix: 'sandbot-chat-find-' + process.pid,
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
  withDb(s,db=>{
    const add = db.prepare("INSERT INTO entries(agent_id,kind,role,content,meta,created_at) VALUES(?,'message','user',?,'{}',?)")
    for(let i=1;i<=95;i++) add.run(bot, i===8 || i===74 ? 'Revisione [Listino] '+i : 'Nota di lavoro numero '+i, Date.now()+i)
  })
  withDb(s,db=>{
    const add = db.prepare("INSERT INTO group_messages(group_id,author_kind,author_id,author_name,text,reply_to,root_id,depth,automatic,summary,created_at) VALUES(?,'agent',?,?,?,NULL,NULL,0,0,0,?)")
    const messages = [
      'Prezzo **del** [ricambio](https://example.org) confermato.',
      'Prezzo     del ricambio aggiornato.',
      'Reparto nord\n\nFornitore unico',
      'İstanbul ΟΣ οσ ος',
      '~~~text\n'+ '0123456789'.repeat(28)+'COSTO_NETTO\n~~~',
      'Prima riga  \nSeconda riga',
      '| Articolo | Valore |\n| --- | --- |\n| Sedia | Trenta |',
      'Fine ordine', 'Inizio offerta'
    ]
    for(const [i,text] of messages.entries()) {
      const row = add.run(ctx.group.id,bot,ctx.mainName,text,Date.now()-1000+i)
      db.prepare('UPDATE group_messages SET root_id = ? WHERE id = ?').run(row.lastInsertRowid,row.lastInsertRowid)
    }
  })
  await s.viewport(1100,800,{scala:1})
  await s.eval('location.reload();return true')
  await wait("document.body.innerText.includes('Nota di lavoro numero 95')",'long chat')
  await s.tema('chiaro')
  await s.scrivi('form textarea','Bozza da conservare')
  await sleep(500)
  const key = async (key,code,n,modifiers=0) => {
    for(const type of ['rawKeyDown','keyUp']) await s.tasto({type,key,code,windowsVirtualKeyCode:n,modifiers})
  }
  const pos = () => s.eval("return document.querySelector('main .scroll-thin').scrollTop")
  const origin = await pos()
  assert.ok(origin>1000)
  await key('f','KeyF',70,4)
  const field = '[data-testid="chat-find"] input'
  await s.scrivi(field,'Nota di lavoro numero 1')
  await wait(`Array.from(CSS.highlights.get('chat-selected')??[])[0]?.getBoundingClientRect().top >= document.querySelector('[data-testid="chat-find"]').getBoundingClientRect().bottom`,'first row below controls')
  await s.scrivi(field,'[listino]')
  const current = "Array.from(CSS.highlights.get('chat-selected')??[])[0]"
  const check = (n,count) => wait(`document.querySelector('[data-testid="chat-find"]')?.innerText.includes('${count}') && ${current}?.startContainer.textContent.endsWith(' ${n}')`,'selected '+n)
  await check(8,'1/2')
  await shot('first')
  await key('Enter','Enter',13)
  await check(74,'2/2')
  await s.tema('scuro')
  await s.eval(`await window.sandbot.sendMessage(${JSON.stringify(bot)},'Nuovo [listino] 96');return true`)
  await check(74,'2/3')
  await shot('next')
  await key('Enter','Enter',13,8)
  await check(8,'1/3')
  await s.scrivi(field,'non presente 023')
  await wait(`document.querySelector('[data-testid="chat-find"]')?.innerText.includes('0/0') && !CSS.highlights.has('chat-selected')`,'no results')
  await key('Escape','Escape',27)
  await wait("document.activeElement===document.querySelector('form textarea') && document.activeElement.value==='Bozza da conservare' && !document.querySelector('[data-testid=chat-find]')",'restore draft')
  console.log(origin,await pos())
  assert.ok(Math.abs(origin-await pos())<3)
  await key('f','KeyF',70,4)
  await s.scrivi(field,'[listino]')
  await check(8,'1/3')
  await s.eval(`[...document.querySelectorAll('[data-testid="row-name"]')].find(x=>x.textContent.includes(${JSON.stringify(ctx.teamName)})).click();return true`)
  await wait("document.body.innerText.includes('Fine ordine') && !document.querySelector('[data-testid=chat-find]') && !CSS.highlights.has('chat-selected')",'team isolated')
  await s.scrivi('main form textarea','Bozza del gruppo')
  await sleep(350)
  const start = await pos()
  await key('f','KeyF',70,2)
  const count = async (term, expected) => {
    await s.scrivi(field,term)
    await wait(`(CSS.highlights.get('chat-hits')?.size ?? 0) === ${expected} && document.querySelector('[data-testid="chat-find"]').innerText.includes('/${expected}')`, term)
    console.log(term,expected)
  }
  await count('coordinatore',0)
  await count('prezzo del ricambio',2)
  assert.equal(await s.eval(`return ${current}.toString()`),'Prezzo del ricambio')
  await shot('team')
  await count('nord fornitore',0)
  await count('Fornitore unico',1)
  await count('riga seconda',0)
  await count('Sedia',1)
  await count('Sedia Trenta',0)
  await count('Inizio offerta',1)
  await count('ordine inizio',0)
  await count('οσ',3)
  await count('İstanbul',1)
  const codeOffset = () => s.eval("return document.querySelector('main .chat-transcript pre').scrollLeft")
  const beforeCode = await codeOffset()
  await count('COSTO_NETTO',1)
  assert.ok(await codeOffset() > beforeCode)
  await wait(`${current}.getBoundingClientRect().right <= document.querySelector('main .chat-transcript').getBoundingClientRect().right`,'wide code revealed')
  await shot('code')
  await count('prezzo del ricambio',2)
  await key('Enter','Enter',13)
  await wait(`document.querySelector('[data-testid="chat-find"]').innerText.includes('2/2')`,'second team hit')
  await s.rpc(`groupSendUser(${JSON.stringify(ctx.group.id)},'Prezzo del ricambio ricevuto.')`)
  await wait(`document.querySelector('[data-testid="chat-find"]').innerText.includes('2/3') && ${current}.startContainer.textContent.includes('aggiornato')`,'stable team result')
  await key('Escape','Escape',27)
  await wait("document.activeElement===document.querySelector('main form textarea') && document.activeElement.value==='Bozza del gruppo' && !CSS.highlights.has('chat-hits')",'team draft')
  assert.ok(Math.abs(start-await pos())<3)
  assert.equal(await codeOffset(),beforeCode)
  await key('f','KeyF',70,4)
  await count('ricambio',3)
  // the map opens from «+» in the right column
  await s.eval(`document.querySelector('button[aria-label="Mostra il pannello della squadra"]')?.click();return true`)
  await wait(`!!document.querySelector('button[aria-label="Aggiungi una scheda"]')`,'team column')
  await s.eval(`document.querySelector('button[aria-label="Aggiungi una scheda"]').focus();return true`)
  await key('Enter','Enter',13)
  await wait(`[...document.querySelectorAll('[role=menuitem]')].some(x=>x.innerText.trim()==='Mappa')`,'map command')
  await s.eval(`[...document.querySelectorAll('[role=menuitem]')].find(x=>x.innerText.trim()==='Mappa').click();return true`)
  await wait("!document.querySelector('[data-testid=chat-find]') && !CSS.highlights.has('chat-selected')",'map')
  await key('f','KeyF',70,4)
  assert.equal(await s.eval("return !!document.querySelector('[data-testid=chat-find]')"),false)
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
if (!process.exitCode) console.log('PASS chat find')
