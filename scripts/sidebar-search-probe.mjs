// Sidebar search with a disposable profile and a loopback model.
import { modelloFinto } from './lib/modello-finto.mjs'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'

import { avviaSonda } from './lib/sonda.mjs'
import { findProbeDaemons } from './lib/probe-daemons.mjs'

const prefix = 'sandbot-sidebar-search'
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
    await s.attendiStabile('aside nav', { entro: 4000 })
    await s.eval('await Promise.all(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished.catch(() => {}))); return true')
    await s.cattura(join(process.env.HOMUN_BUILD_ROOT, name + (dark ? '-dark' : '') + '.png'))
  }
  await s.eval("document.documentElement.classList.remove('dark'); return true")
}
try {
  await wait('!!window.sandbot', 'preload')
  await s.viewport(1280, 860, { scala: 1 })
  const bots = []
  for (let i=1;i<=30;i++) {
    const name = i <= 6 ? 'Specialista ' + i : 'Listini fornitori Europa ' + String(i).padStart(2,'0')
    bots.push(await s.rpc(`createAgent("${name}", "Esempio")`))
  }
  const team = await s.rpc(`groupCreate("Acquisti",${JSON.stringify(bots.slice(0,6).map(b=>b.id))},"${bots[0].id}","Acquisti")`)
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
  const storage = 'sandbot:sidebar.sectionOpen.group.bots'
  await s.eval(`localStorage.setItem('${storage}','0');localStorage.setItem('sandbot:sidebar.teamOpen.${team.id}','0');location.reload();return true`)
  const field = 'aside input[aria-label="Cerca bot e team"]'
  const rows = "Array.from(document.querySelectorAll('aside [data-testid=row-name]'))"
  await wait(`${rows}.some(e=>e.textContent==='Acquisti')`, 'closed team')
  await s.eval("document.querySelector('aside button[aria-label=Cerca]').click();return true")
  await wait(`!!document.querySelector('${field}')`, 'search')
  const query = async value => {
    await s.scrivi(field,value)
    await wait(`document.querySelector('${field}').value===${JSON.stringify(value)}`, 'query')
    await s.attendiStabile('aside nav', { entro: 4000 })
    return s.eval(`return ${rows}.filter(e=>e.textContent.startsWith('${value}')).map(e=>({label:e.textContent, clipped:e.scrollWidth>e.clientWidth, height:e.closest('button').offsetHeight, title:e.closest('button').title}))`)
  }
  const many = await query('Listini')
  console.log('Matches',many.length,'truncated',many.filter(r=>r.clipped).length, 'first',many[0])
  await shot('many')
  const specialist = await query('Specialista 2')
  console.log('Member',specialist.length)
  await shot('specialist')
  assert.equal(many.length,24)
  assert.equal(specialist.length,1)
  assert.ok(many.every(r=>r.height===32 && r.title.includes(r.label)))
  const key = async (key,code,n) => {
    for (const type of ['rawKeyDown','keyUp']) await s.tasto({ type,key,code,windowsVirtualKeyCode:n })
  }
  await key('Enter','Enter',13)
  await wait("document.querySelector('main')?.innerText.includes('Specialista 2')", 'selected')
  await s.eval(`document.querySelector('${field}').focus();return true`)
  await key('Escape','Escape',27)
  await wait(`!document.querySelector('${field}') && !${rows}.some(e=>e.textContent.startsWith('Listini')||e.textContent.startsWith('Specialista'))`, 'restore')
  assert.equal(await s.eval(`return localStorage.getItem('${storage}')`),'0')
  assert.equal(await s.eval(`return localStorage.getItem('sandbot:sidebar.teamOpen.${team.id}')`),'0')
  await s.viewport(920,720,{scala:1})
  await wait("!!document.querySelector('[data-testid=top-search]')", 'search toggle')
  await s.clic('top-search')
  await wait(`!!document.querySelector('${field}')`, 'drawer field')
  const coordinator = await query('Specialista 1')
  assert.equal(coordinator.length,1)
  await key('Enter','Enter',13)
  await wait("document.querySelector('main')?.innerText.includes('Specialista 1') && !document.querySelector('[data-testid=sidebar-drawer]')", 'selected coordinator')
  console.log('Opened member with Enter, restored closed sections, reached coordinator in drawer')
} catch(error) {
  console.error(error)
  await s.cattura(join(process.env.HOMUN_BUILD_ROOT,'sidebar-failure.png'))
  process.exitCode = 1
} finally {
  fakeModel.chiudi()
  const end = await s.fine({porta})
  assert.equal(end.conteggio + end.cartelleRimaste.length + end.tentativiLocali.length + end.llamaDellaCorsa.length + findProbeDaemons(prefix).length,0)
}
