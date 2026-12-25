import { avviaSonda } from './lib/sonda.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const root = process.env.HOMUN_BUILD_ROOT
assert.ok(root)
const s = await avviaSonda({ prefix: 'sandbot-aux-switch', envExtra: { SANDBOT_ENGRAMMA_DIR: process.env.SANDBOT_ENGRAMMA_DIR } })
const fake = join(s.data, 'container.sh')
writeFileSync(fake, '#!/bin/sh\necho "[]"\n', { mode: 0o755 })
s.env.HOMUN_CONTAINER_PATH = fake
let release
const waiting = new Promise(r => { release = r })
const model = modelloFinto({ inspectMessages: messages => {
  const request = messages.at(-1)?.content ?? ''
  console.log('Synthetic request', request.slice(0, 60), request.slice(-30))
  if (request.endsWith('Domanda privata Alfa')) model.script.push({ text: 'Risposta privata Alfa', wait: waiting })
  else if (request.endsWith('Domanda Beta')) model.script.push({ text: 'Risposta Beta' })
  else model.script.push({ text: 'NO_RESPONSE' })
} })
model.mode = 'tools'
const { porta } = await s.avvia()
const input = "input[placeholder*='senza inquinare']"
const key = async (key, code, n, modifiers = 0) => {
  for (const type of ['rawKeyDown', 'keyUp']) await s.tasto({ type, key, code, windowsVirtualKeyCode:n, nativeVirtualKeyCode:n, modifiers })
}
const wait = (expr, motivo) => s.attendi(expr, { entro: 10000, motivo })
try {
  await wait('!!window.sandbot', 'preload')
  await s.viewport(1280, 860, { scala: 1 })
  const port = await model.avvia()
  const provider = { id: 'finto', name: 'Finto locale', kind: 'openai-compatible', baseUrl: `http://127.0.0.1:${port}/v1`, enabled: true }
  await s.rpc(`saveProvider(${JSON.stringify(provider)})`)
  await s.rpc("settingsSet('models.main', {providerId: 'finto', model: 'finto', thinking: null})")
  for (const step of ['welcome', 'model', 'computer', 'approvals']) await s.rpc(`onboardingAdvance('${step}', 'skipped')`)
  await wait("!!document.querySelector('aside')", 'sidebar')
  await s.rpc("createAgent('Alfa', 'Alfa')")
  await s.rpc("createAgent('Beta', 'Beta')")
  await s.clicRigaBarra('Alfa')
  await wait("document.querySelector('main')?.innerText.includes('Alfa')", 'Alfa')
  await key('k','KeyK',75,4)
  await wait(`!!document.querySelector("${input}")`, 'quick')
  await s.scrivi(input, 'Domanda privata Alfa')
  await key('Enter','Enter',13)
  await wait("document.body.innerText.includes('pensando…')", 'waiting')
  await s.attendiRete({ quieta: 200, entro: 1000 }).catch(() => undefined)
  assert.ok(model.requests.some(r => r.lastUser.endsWith('Domanda privata Alfa')))
  await s.clicRigaBarra('Beta')
  await wait("document.querySelector('main')?.innerText.includes('Beta')", 'Beta')
  release()
  await s.attendiRete({ quieta: 400, entro: 5000 })
  assert.equal(await s.eval(`return !!document.querySelector("${input}")`),false)
  await key('k','KeyK',75,4)
  await wait(`!!document.querySelector("${input}")`, 'quick Beta')
  assert.equal(await s.eval(`return document.querySelector("${input}").value`),'')
  await s.scrivi(input, 'Domanda Beta')
  await key('Enter','Enter',13)
  await wait("document.body.innerText.includes('Risposta Beta')", 'reply')
  assert.equal(await s.eval("return document.body.innerText.includes('Risposta privata Alfa')"),false)
  const asks = model.requests.filter(r => r.lastUser.includes('single ephemeral question'))
  assert.equal(asks.length,2)
  assert.equal(asks[1].lastUser.includes('privata Alfa'),false)
  await s.cattura(join(root,'quick-beta.png'))
  console.log('PASS switch')
} catch (error) {
  await s.cattura(join(root,'quick-failure.png'))
  throw error
} finally {
  release()
  model.chiudi()
  const end = await s.fine({ porta })
  assert.equal(end.conteggio + end.cartelleRimaste.length + end.tentativiLocali.length + end.llamaDellaCorsa.length,0)
}
