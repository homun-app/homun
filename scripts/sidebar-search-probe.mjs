// The «Cerca» window with a disposable profile and a loopback model.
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
    await s.attendiStabile('[data-testid=search-dialog]', { entro: 4000 })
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
  await s.eval(`localStorage.setItem('${storage}','0');location.reload();return true`)
  const dialog = '[data-testid=search-dialog]'
  const field = dialog + ' [data-testid=search-input]'
  const rows = "Array.from(document.querySelectorAll('aside [data-testid=row-name]')).map(e=>e.textContent)"
  const places = `Array.from(document.querySelectorAll('${dialog} [data-testid=search-place]'))`
  await wait(`${rows}.includes('Acquisti')`, 'closed team')
  const before = await s.eval(`return ${rows}`)
  assert.ok(!before.some(name => /^(Listini|Specialista)/.test(name)))
  const focused = "document.activeElement?.getAttribute('data-testid')==='search-input'"
  const openSearch = async () => {
    await s.eval("[...document.querySelectorAll('[data-testid=sidebar-nav-fixed] button')].find(b=>b.textContent.trim()==='Cerca').click();return true")
    await wait(focused, 'search field focused')
  }
  const query = async (value, count) => {
    await s.scrivi(field,value)
    await wait(`document.querySelector('${field}').value===${JSON.stringify(value)} && ${places}.length===${count}`, 'query ' + value)
    await s.attendiStabile(dialog, { entro: 4000 })
    return s.eval(`return ${places}.map(e=>({text:e.innerText, inside:e.getBoundingClientRect().right<=document.querySelector('${dialog}').getBoundingClientRect().right}))`)
  }
  const key = async (key,code,n) => {
    for (const type of ['rawKeyDown','keyUp']) await s.tasto({ type,key,code,windowsVirtualKeyCode:n })
  }
  await openSearch()
  const many = await query('Listini', 24)
  console.log('Matches',many.length,'first',many[0])
  await shot('many')
  assert.ok(many.every(r=>r.inside && r.text.includes('Listini fornitori Europa')))
  // Enter opens nothing while more than one name matches
  await key('Enter','Enter',13)
  assert.ok(await s.eval(`return !!document.querySelector('${dialog}')`))
  // arrows walk from the field to the results and back
  await key('ArrowDown','ArrowDown',40)
  await wait(`document.activeElement===${places}[0]`, 'first result focused')
  await key('ArrowUp','ArrowUp',38)
  await wait(focused, 'back to the field')
  const specialist = await query('Specialista 2', 1)
  await shot('specialist')
  assert.ok(specialist[0].text.includes('Specialista 2'))
  // the sidebar behind the window stays as it was
  assert.deepEqual(await s.eval(`return ${rows}`), before)
  await key('Enter','Enter',13)
  await wait(`!document.querySelector('${dialog}') && document.querySelector('main')?.innerText.includes('Specialista 2')`, 'selected')
  await openSearch()
  await query('Listini', 24)
  await key('Escape','Escape',27)
  await wait(`!document.querySelector('${dialog}')`, 'closed with Escape')
  assert.equal(await s.eval(`return localStorage.getItem('${storage}')`),'0')
  assert.notEqual(await s.eval(`return localStorage.getItem('sandbot:sidebar.membersOpen.${team.id}')`),'1')
  await s.viewport(920,720,{scala:1})
  await wait("!!document.querySelector('[data-testid=top-search]')", 'search toggle')
  await s.clic('top-search')
  await wait(`${focused} && !document.querySelector('[data-testid=sidebar-drawer]')`, 'window without the drawer')
  await query('Specialista 1', 1)
  await key('Enter','Enter',13)
  await wait(`document.querySelector('main')?.innerText.includes('Specialista 1') && !document.querySelector('${dialog}')`, 'selected coordinator')
  console.log('Opened a member with Enter, left the sidebar alone, reached the coordinator from the narrow window')
} catch(error) {
  console.error(error)
  await s.cattura(join(process.env.HOMUN_BUILD_ROOT,'sidebar-failure.png'))
  process.exitCode = 1
} finally {
  fakeModel.chiudi()
  const end = await s.fine({porta})
  assert.equal(end.conteggio + end.cartelleRimaste.length + end.tentativiLocali.length + end.llamaDellaCorsa.length + findProbeDaemons(prefix).length,0)
}
