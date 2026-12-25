// Team model selection with a disposable profile and a loopback model.
import { modelloFinto } from './lib/modello-finto.mjs'
import { createServer } from 'node:http'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'

import { avviaSonda } from './lib/sonda.mjs'
import { findProbeDaemons } from './lib/probe-daemons.mjs'

const prefix = 'sandbot-team-model'
const s = await avviaSonda({ prefix })
const fake = join(s.data, 'container.sh')
writeFileSync(fake, '#!/bin/sh\necho "[]"\n', { mode: 0o755 })
s.env.HOMUN_CONTAINER_PATH = fake
const { porta } = await s.avvia()
const fakeModel = modelloFinto()
let catalogReads = 0
const catalog = createServer((req,res) => {
  if (req.url.endsWith('/api/tags')) catalogReads++
  res.setHeader('content-type','application/json')
  res.end(JSON.stringify(req.url.endsWith('/api/show') ? {capabilities:['tools']} : {models:[{name:'advanced:cloud',digest:'synthetic'}]}))
})
const wait = (expr, motivo) => s.attendi(expr, { entro: 10000, motivo })
const shot = async name => {
  if (!process.env.HOMUN_BUILD_ROOT) return
  for (const dark of [false, true]) {
    await s.eval(`document.documentElement.classList.toggle('dark', ${dark}); return true`)
    await s.attendiStabile('[data-testid=approvals-center]', { entro: 4000 })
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
  const owner = await bot('Marco'), member = await bot('Lea')
  await s.rpc(`groupCreate("Acquisti", ["${owner}","${member}"], "${owner}", "Listini")`)
  for (const id of [owner, member]) {
    await s.attendi(`(await window.sandbot.getEntries("${id}",0)).some(e=>e.meta?.turnEnd)`, { entro: 20000, motivo: 'intro' })
  }
  const args = { target: 'member_model', action: 'change_model', recipient: 'Lea', provider: 'esempio', model: 'advanced:cloud' }
  const delegate = { toolCalls: [{ name: 'update_state', args }] }
  fakeModel.script.push(delegate, delegate, { text: 'Cambio completato.' })
  await s.rpc(`sendMessage("${owner}", "Proponi per Lea il modello advanced:cloud su Esempio")`)
  await wait(`(await window.sandbot.getEntries("${owner}",0)).some(e=>e.kind==='approval' && e.meta.status==='pending')`, 'approval')
    .catch(async e=>{console.log((await s.rpc(`getEntries("${owner}",0)`)).map(r=>[r.kind,r.content.slice(0,120)]));throw e})
  await s.clic('sidebar-approvals')
  await wait("!!document.querySelector('[data-testid=approval-allow-once]')", 'confirmation')
  await shot('model')
  const text = await s.eval("return document.querySelector('[data-approval-id]').innerText")
  console.log(text)
  for (const value of ['Lea', 'Acquisti', 'Cambia modello', 'cloud', 'documenti', '2,5', '12', 'Esempio', 'finto']) assert.ok(text.includes(value), value)
  const route = id => s.rpc(`listAgents()`).then(rows => rows.find(row=>row.id === id))
  assert.equal((await route(member)).model, 'finto')
  assert.ok(await s.eval("const b=document.querySelector('[data-testid=approval-allow-once]'); b.focus(); return document.activeElement===b && b.tabIndex===0"))
  for (const type of ['keyDown', 'keyUp']) {
    await s.tasto({ type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : '' })
  }
  await wait(`(await window.sandbot.listAgents()).some(a=>a.id==="${member}" && a.model==="advanced:cloud")`, 'saved')
  assert.equal((await route(member)).providerId, 'esempio')
  assert.equal((await route(owner)).model, 'finto')
  assert.equal((await s.rpc('grantsList()')).length, 0)
  assert.ok(catalogReads >= 2)
  console.log('Saved only for the recipient, catalog rechecked')
  const follow = { toolCalls: [{ name: 'update_state', args: { target:'member_model', action:'follow_main', recipient:'Lea' } }] }
  await wait(`(await window.sandbot.getEntries("${owner}",0)).filter(e=>e.meta?.turnEnd).length >= 2`, 'turn end')
  fakeModel.script.push(follow, { text: 'Ripristinato.' })
  await s.rpc(`sendMessage("${owner}", "Riporta Lea al modello principale")`)
  await wait("document.querySelector('[data-approval-id]')?.innerText.includes('Come gli altri')", 'fresh approval')
  assert.equal((await route(member)).model, 'advanced:cloud')
  await s.clic('approval-allow-once')
  await wait(`(await window.sandbot.listAgents()).some(a=>a.id==="${member}" && a.model===null && a.providerId===null)`, 'follows main')
  console.log('Restored shared model with a new approval')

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
