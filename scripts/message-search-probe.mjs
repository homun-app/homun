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
const s = await avviaSonda({ prefix: 'sandbot-message-search-' + process.pid,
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
  const lookup = async (term, count) => {
    await s.eval("[...document.querySelectorAll('[data-testid=sidebar-nav-fixed] button')].find(b=>b.textContent.trim()==='Cerca').click();return true")
    // i messaggi si cercano da soli, quando si smette di scrivere
    await s.scrivi('[data-testid=search-dialog] [data-testid=search-input]', term)
    await wait("document.querySelectorAll('[data-testid=message-hit]').length===" + count, 'message hits')
  }
  await lookup('fornitore unico', 1)
  await shot('team-results')
  await s.clic('message-hit')
  await wait("document.activeElement.id.startsWith('post-') && document.activeElement.innerText.includes('Fornitore unico')",'team focus')
  await s.tema('scuro')
  await lookup('[listino]', 2)
  await shot('bot-results')
  await s.eval("document.querySelectorAll('[data-testid=message-hit]')[1].click();return true")
  await wait("document.activeElement.hasAttribute('data-entry-id') && document.activeElement.innerText.includes('[Listino] 8')",'direct focus')
  await sleep(600)
  await wait("document.querySelector('main form textarea')?.value==='Bozza da conservare'",'draft')
  await shot('target')
  assert.ok(await s.eval("const r=document.querySelector('[data-entry-id]').getBoundingClientRect();return r.top>40&&r.bottom<innerHeight-100"))
  withDb(s,db=>assert.equal(db.prepare("SELECT COUNT(*) AS n FROM entries WHERE content='Bozza da conservare'").get().n,0))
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
if (!process.exitCode) console.log('PASS message search')
