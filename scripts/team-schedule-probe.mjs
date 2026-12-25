// Team scheduling with a disposable profile and a loopback model.
import { modelloFinto } from './lib/modello-finto.mjs'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'

import { avviaSonda } from './lib/sonda.mjs'
import { findProbeDaemons } from './lib/probe-daemons.mjs'

const prefix = 'sandbot-team-schedule'
const s = await avviaSonda({ prefix })
const fake = join(s.data, 'container.sh')
writeFileSync(fake, '#!/bin/sh\necho "[]"\n', { mode: 0o755 })
s.env.HOMUN_CONTAINER_PATH = fake
const { porta } = await s.avvia()
const fakeModel = modelloFinto()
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
  const bot = async name => {
    const a = await s.rpc(`createAgent("${name}", "Acquisti")`)
    await s.rpc(`updateAgent("${a.id}", {providerId:"finto", model:"finto"})`)
    return a.id
  }
  fakeModel.mode = 'tools'
  const owner = await bot('Marco'), member = await bot('Lea')
  const team = await s.rpc(`groupCreate("Acquisti", ["${owner}","${member}"], "${owner}", "Listini")`)
  for (const id of [owner, member]) {
    await s.attendi(`(await window.sandbot.getEntries("${id}",0)).some(e=>e.meta?.turnEnd)`, { entro: 20000, motivo: 'intro' })
  }
  const args = { target: 'routine', action: 'delegate', recipient: 'Lea', name: 'Riepilogo listini',
    schedule: '* * * * *', timezone: 'Europe/Rome', prompt: 'Riassumi le variazioni di prezzo.' }
  const delegate = { toolCalls: [{ name: 'update_state', args }] }
  fakeModel.script.push(delegate, delegate, { text: 'Confermato.' }, { text: 'Listini invariati.' })
  if (process.env.HOMUN_TEAM_PROBE === '1') await s.rpc(`groupSendUser(${team.id}, "Chiedi a Lea di riepilogare i listini ogni minuto.")`)
  else await s.rpc(`sendMessage("${owner}", "Chiedi a Lea di riepilogare i listini ogni minuto.")`)
  await wait(`(await window.sandbot.getEntries("${owner}",0)).some(e=>e.kind==='approval' && e.meta.status==='pending')`, 'approval')
    .catch(async e=>{console.log((await s.rpc(`getEntries("${owner}",0)`)).map(r=>[r.kind,r.content.slice(0,120)]));throw e})
  await s.clic('sidebar-approvals')
  await wait("!!document.querySelector('[data-testid=approval-allow-once]')", 'confirmation')
  await shot('routine')
  const text = await s.eval("return document.querySelector('[data-approval-id]').innerText")
  console.log(text)
  for (const value of ['Lea', 'Acquisti', 'Crea e attiva', 'ogni minuto', args.name, args.prompt, args.timezone]) assert.ok(text.includes(value))
  for (const id of [owner, member]) assert.deepEqual(await s.rpc(`listRoutines("${id}")`), [])
  assert.ok(await s.eval("const b=document.querySelector('[data-testid=approval-allow-once]'); b.focus(); return document.activeElement===b && b.tabIndex===0"))
  for (const type of ['keyDown', 'keyUp']) {
    await s.tasto({ type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : '' })
  }
  await wait(`(await window.sandbot.listRoutines("${member}")).length === 1`, 'saved')
  const [routine] = await s.rpc(`listRoutines("${member}")`)
  assert.equal(routine.enabled, 1)
  assert.deepEqual(await s.rpc(`listRoutines("${owner}")`), [])
  await s.attendi(`(await window.sandbot.getEntries("${member}",0)).some(e=>e.meta?.initiator==='ROUTINE' && e.meta.routineTitle==='Riepilogo listini')`, { entro: 140000, motivo: 'recipient run', passo: 1000 })
  await s.rpc(`updateRoutine(${routine.id}, {enabled:0})`)
  assert.equal((await s.rpc(`listRoutines("${member}")`))[0].enabled, 0)
  console.log('Recipient run and pause verified')
} catch (error) {
  console.error(fakeModel.requests.map(r => r.lastUser.slice(-90)), s.appLog().slice(-500))
  await s.cattura(join(process.env.HOMUN_BUILD_ROOT, 'failure.png'))
  throw error
} finally {
  fakeModel.chiudi()
  const end = await s.fine({ porta })
  assert.equal(end.conteggio + end.cartelleRimaste.length + end.tentativiLocali.length + end.llamaDellaCorsa.length + findProbeDaemons(prefix).length, 0)
}
