// Screen model selection with a disposable profile and a loopback model.
import { modelloFinto } from './lib/modello-finto.mjs'
import { createServer } from 'node:http'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'

import { avviaSonda } from './lib/sonda.mjs'
import { findProbeDaemons } from './lib/probe-daemons.mjs'

const prefix = 'sandbot-screen-model'
const s = await avviaSonda({ prefix })
const fake = join(s.data, 'container.sh')
writeFileSync(fake, '#!/bin/sh\necho "[]"\n', { mode: 0o755 })
s.env.HOMUN_CONTAINER_PATH = fake
s.env.SANDBOT_TEST_FAKE_BROWSER_MCP = join(process.cwd(), 'scripts/fake-browser-mcp.mjs')
const { porta } = await s.avvia()
const fakeModel = modelloFinto()
let catalogReads = 0
const catalog = createServer((req,res) => {
  if (req.url.endsWith('/api/tags')) catalogReads++
  res.setHeader('content-type','application/json')
  res.end(JSON.stringify(req.url.endsWith('/api/show') ? {capabilities:['tools','vision']} : {models:[{name:'advanced:cloud',digest:'synthetic'}]}))
})
const wait = (expr, motivo) => s.attendi(expr, { entro: 10000, motivo })
const shot = async name => {
  if (!process.env.HOMUN_BUILD_ROOT) return
  for (const dark of [false, true]) {
    await s.eval(`document.documentElement.classList.toggle('dark', ${dark}); return true`)
    await s.attendiStabile(name === 'settings' ? '[data-testid=screen-models]' : '[data-testid=approvals-center]', { entro: 4000 })
    await s.eval('await Promise.all(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished.catch(() => {}))); return true')
    await s.cattura(join(process.env.HOMUN_BUILD_ROOT, name + (dark ? '-dark' : '') + '.png'))
  }
  await s.eval("document.documentElement.classList.remove('dark'); return true")
}
try {
  await wait('!!window.sandbot', 'preload')
  await s.viewport(1280, 860, { scala: 1 })
  const port = await fakeModel.avvia()
  const provider = { id: 'finto', name: 'Finto locale', kind: 'openai-compatible', baseUrl: `http://127.0.0.1:${port}/v1`, enabled: true }
  await s.rpc(`saveProvider(${JSON.stringify(provider)})`)
  await s.rpc("settingsSet('models.main', {providerId: 'finto', model: 'finto', thinking: null})")
  for (let round = 0; round < 5; round++) {
    for (const step of ['welcome', 'model', 'computer', 'approvals']) {
      await s.rpc(`onboardingAdvance('${step}', 'skipped')`).catch(() => undefined)
      await s.attendiRete({ quieta: 250, entro: 3000 }).catch(() => undefined)
    }
    if (await s.eval("return !!document.querySelector('aside')")) break
  }
  await wait("!!document.querySelector('aside')", 'sidebar')
  await new Promise(resolve => catalog.listen(0, '127.0.0.1', resolve))
  const remote = { ...provider, id: 'esempio', kind: 'ollama', name: 'Esempio', baseUrl: `http://127.0.0.1:${catalog.address().port}` }
  await s.rpc(`saveProvider(${JSON.stringify(remote)})`)
  await s.rpc(`settingsSet('providers.modelPrices', {esempio:{'advanced:cloud':{input:2.5,output:12}}})`)
  const bot = async name => {
    const a = await s.rpc(`createAgent("${name}", "Acquisti")`)
    await s.rpc(`updateAgent("${a.id}", {providerId:"finto", model:"finto"})`)
    return a.id
  }
  fakeModel.mode = 'tools'

  const owner = await bot('Lea')
  await wait(`(await window.sandbot.getEntries("${owner}",0)).some(e=>e.meta?.turnEnd)`, 'intro')
  for (const type of ['rawKeyDown', 'keyUp']) {
    await s.tasto({ type, key: ',', code: 'Comma', windowsVirtualKeyCode: 188, nativeVirtualKeyCode: 188, modifiers: 4 })
  }
  await wait("!!document.querySelector('[role=dialog] nav button')", 'settings')
  await s.eval("document.querySelectorAll('[role=dialog] nav button').forEach(b=>{if(b.textContent.trim()==='Modelli')b.click()});return true")
  const picker = '[data-testid=screen-models] [role=combobox]'
  await wait(`!!document.querySelector('${picker}')`, 'picker')
  await s.eval(`const b=document.querySelector('${picker}');b.scrollIntoView({block:'center'});b.click();return true`)
  // the search looks in every source: first the model that does not see, then the one that does
  await s.scrivi('[data-slot=model-select-popover] input', 'finto')
  await wait("document.querySelector('[data-slot=model-select-popover]').textContent.includes('Nessun modello trovato')", 'no model without vision')
  await s.scrivi('[data-slot=model-select-popover] input', 'advanced')
  await wait("Array.from(document.querySelectorAll('[role=option]')).some(e=>e.textContent.includes('advanced:cloud'))", 'vision choice')
  assert.equal(await s.eval("return Array.from(document.querySelectorAll('[role=option]')).some(e=>e.textContent.includes('finto'))"), false)
  await s.eval("Array.from(document.querySelectorAll('[role=option]')).find(e=>e.textContent.includes('advanced:cloud')).click();return true")
  await wait(`document.querySelectorAll('${picker}').length===2`, 'saved')
  const routes = await s.rpc("settingsGet('models.screen',[])")
  assert.deepEqual(routes,[{providerId:'esempio',model:'advanced:cloud'}])
  await assert.rejects(s.rpc(`settingsSet('models.screen',${JSON.stringify([...routes,...routes])})`))
  await shot('settings')
  for (const type of ['rawKeyDown','keyUp']) await s.tasto({type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
  await wait("!document.querySelector('[data-testid=screen-models]')", 'closed')
  await s.rpc(`settingsSet('models.screen',${JSON.stringify([{providerId:'offline',model:'down'},...routes])})`)
  fakeModel.script.push({toolCalls:[{name:'computer_observe',args:{}}]},{toolCalls:[{name:'computer_observe',args:{}}]})
  await s.rpc(`sendMessage("${owner}", "Osserva lo schermo del bot per confrontare i listini")`)
  await wait(`(await window.sandbot.getEntries("${owner}",0)).some(e=>e.kind==='approval' && e.meta.status==='pending')`, 'approval')
    .catch(async e=>{console.log((await s.rpc(`getEntries("${owner}",0)`)).map(r=>[r.kind,r.content.slice(0,120)]));throw e})
  await s.clic('sidebar-approvals')
  await wait("!!document.querySelector('[data-testid=approval-allow-once]')", 'confirmation')
  await shot('screen')
  const text = await s.eval("return document.querySelector('[data-approval-id]').innerText")
  console.log(text)
  for (const value of ['Lea','Usa per questo incarico','schermate','riserva','resoconto testuale','cloud','2,5','12','Esempio','listini']) assert.ok(text.includes(value),value)
  assert.ok(await s.eval("const b=document.querySelector('[data-testid=approval-deny]'); b.focus(); return document.activeElement===b && b.tabIndex===0"))
  for (const type of ['keyDown', 'keyUp']) {
    await s.tasto({ type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : '' })
  }
  await wait(`(await window.sandbot.getEntries("${owner}",0)).some(e=>e.meta?.turnEnd==='STOPPED')`, 'stopped')
  assert.equal((await s.rpc('grantsList()')).length, 0)
  assert.equal((await s.rpc("settingsGet('models.main',null)")).providerId, 'finto')
  console.log('Isolated model chosen, fallback displayed, denied, no grant or main model change')
} catch (error) {
  console.error(fakeModel.requests.map(r => r.lastUser.slice(-90)), s.appLog().slice(-500))
  await s.cattura(join(process.env.HOMUN_BUILD_ROOT, 'failure.png'))
  throw error
} finally {
  catalog.close()
  fakeModel.chiudi()
  const end = await s.fine({ porta })
  assert.equal(end.conteggio + end.cartelleRimaste.length + end.tentativiLocali.length + end.llamaDellaCorsa.length + findProbeDaemons(prefix).length, 0)
}
