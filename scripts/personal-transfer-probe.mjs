// Two disposable profiles. Only the native save dialog and the file picker are simulated.
import { modelloFinto } from './lib/modello-finto.mjs'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFileSync, mkdtempSync, readFileSync, existsSync, rmSync, symlinkSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { avviaSonda, ROOT } from './lib/sonda.mjs'
import { findProbeDaemons } from './lib/probe-daemons.mjs'

const root = process.env.HOMUN_BUILD_ROOT
assert.ok(root)
const appDir = mkdtempSync(join(root, 'role-'))
const file = join(appDir, 'preventivi.homun.json')
writeFileSync(join(appDir, 'package.json'), JSON.stringify({ main: 'entry.mjs', type: 'module', name: 'sandbot' }))
symlinkSync(join(ROOT, 'out'), join(appDir, 'out'))
writeFileSync(join(appDir, 'entry.mjs'), `
import { dialog } from 'electron'
let first = true
dialog.showSaveDialog = async () => {
  if (first) { first = false; return { canceled: true } }
  return { canceled: false, filePath: ${JSON.stringify(file)} }
}
await import(${JSON.stringify(pathToFileURL(join(ROOT, 'out/main/index.js')).href)})
`)
async function run(mode) {
const prefix = 'sandbot-personal-' + mode
const s = await avviaSonda({ prefix, appDir, chiudiPerSegnale: false })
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
    await s.attendiStabile('[data-testid=personal-review]', { entro: 4000 })
    await s.eval('await Promise.all(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished.catch(() => {}))); return true')
    await s.cattura(join(process.env.HOMUN_BUILD_ROOT, name + (dark ? '-dark' : '') + '.png'))
  }
  await s.eval("document.documentElement.classList.remove('dark'); return true")
}
try {
  await wait('!!window.sandbot', 'preload')
  await s.viewport(1280, 860, { scala: 1 })
  await wait("!!document.querySelector('[data-testid=guide-rail],aside')", 'profile ready')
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
  const prior = mode === 'target' ? await s.rpc("createAgent('Lea', 'Ruolo preesistente.')") : null
  if (prior) {
    await s.rpc(`memorySave("${prior.id}",{body:"Solo originale",scope:"agent",tier:"log"})`)
    await s.rpc(`createRoutine("${prior.id}", "Origine", "Avvisa.", "0 9 * * 1")`)
  }
  const before = (await s.rpc('listAgents()')).length
  let bot
  if (mode === 'source') {
    bot = await s.rpc("createAgent('Lea', 'Controlla ogni preventivo.')")
    for (const title of ['Lunedi','Venerdi']) {
      await s.rpc(`createRoutine("${bot.id}", "${title}", "Elenca le offerte.", "0 9 * * ${title === 'Lunedi' ? 1 : 5}")`)
    }
    for (const [body, scope] of [['Nota omessa','agent'],['Ginestra 800 euro','agent'],['Comune','user']]) {
      await s.rpc(`memorySave("${bot.id}",{body:"${body}",scope:"${scope}",tier:"log"})`)
    }
  }
  for (const type of ['rawKeyDown', 'keyUp']) {
    await s.tasto({ type, key: ',', code: 'Comma', windowsVirtualKeyCode: 188, nativeVirtualKeyCode: 188, modifiers: 4 })
  }
  await wait("!!document.querySelector('#personal-file')", 'settings')
  const review = "document.querySelector('[data-testid=personal-review]')"
  async function click(id) {
    await s.eval(`document.querySelector('[data-testid='+ '${id}' +']').scrollIntoView({block:'center',behavior:'instant'});return true`)
    await s.attendiStabile('[data-testid='+id+']', { entro: 3000 })
    await s.clic(id)
  }
  async function pick() {
    if (mode === 'source') {
      await wait(`Array.from(document.querySelector('[data-testid=personal-bot]').options).some(o=>o.value==='${bot.id}')`, 'bot option')
      await s.attendiStabile('[data-testid=personal-bot]', { entro: 3000 })
      await s.eval(`const el=document.querySelector('[data-testid=personal-bot]');el.value='${bot.id}';el.dispatchEvent(new Event('change',{bubbles:true}));return true`)
      await wait("document.querySelector('[data-testid=personal-out]')?.disabled===false",'enabled')
      await click('personal-out')
    } else {
      await s.eval(`const input=document.querySelector('#personal-file'), dt=new DataTransfer()
        dt.items.add(new File([${JSON.stringify(readFileSync(file,'utf8'))}],'preventivi.homun.json'))
        input.files=dt.files; input.dispatchEvent(new Event('change',{bubbles:true}));return true`)
    }
    await wait('!!'+review, 'review')
    assert.deepEqual(await s.eval(`const dialog=${review}
      const inputs=[...dialog.querySelectorAll('input')]
      const result=[inputs.length,inputs.filter(i=>i.checked).length,dialog.innerText.includes('Comune')]
      for(const i of inputs) if(!i.parentElement.innerText.includes('Nota omessa')) i.click()
      return result`),[mode==='source'?4:3,0,false])
  }
  await pick()
  await shot('personal-'+mode)
  if (mode === 'source') {
    await click('personal-confirm')
    await wait("document.querySelector('[data-testid=personal-confirm]')?.disabled===false", 'cancel')
    assert.equal(existsSync(file),false)
    await click('personal-confirm')
    await wait("document.body.innerText.includes('Copia personale salvata')",'saved')
    const data=JSON.parse(readFileSync(file,'utf8'))
    assert.deepEqual(data.notes,['Ginestra 800 euro'])
    assert.equal(data.routines.length,2)
    assert.equal((await s.rpc(`memoryList("${bot.id}",{owner:"bot"})`)).notes.length,2)
    console.log('Export cancelled then saved, scope private, source intact')
    // A dozen compatible schedules can exceed the file limit without
    // reaching the selection limit. Keep the existing file intact.
    const original = readFileSync(file, 'utf8')
    for (let i=0;i<12;i++) {
      const prompt = '資料確認'.repeat(930)
      await s.rpc(`createRoutine("${bot.id}","Report ${i}","${prompt}","0 9 * * 1")`)
    }
    await s.viewport(920, 740, { scala: 1 })
    await click('personal-out')
    await wait('!!'+review,'large review')
    await s.eval(`const boxes=[...${review}.querySelectorAll('input')].filter(el=>el.parentElement.innerText.includes('Report '))
      if(boxes.length!==12) throw Error('missing schedules')
      for(const input of boxes) input.click()
      return true`)
    const confirm = "document.querySelector('[data-testid=personal-confirm]')"
    await wait(confirm+'.disabled','too large before save')
    await s.eval(`${confirm}.scrollIntoView({block:'end'});return true`)
    await shot('personal-limit')
    await s.eval(`${review}.querySelector('input:checked').click();return true`)
    await wait('!'+confirm+'.disabled','selection fits again')
    for (const type of ['rawKeyDown','keyUp']) await s.tasto({ type, key:'Escape',code:'Escape',windowsVirtualKeyCode:27 })
    await wait("document.activeElement?.dataset.testid==='personal-out'",'focus after cancelling review')
    assert.equal(readFileSync(file,'utf8'),original)
    console.log('Oversize blocked, selection recovered, Escape restored focus')
  } else {
    for (const type of ['rawKeyDown','keyUp']) await s.tasto({ type, key:'Escape',code:'Escape',windowsVirtualKeyCode:27 })
    await wait("document.activeElement?.dataset.testid==='personal-pick'",'focus after cancelling import')
    assert.equal((await s.rpc('listAgents()')).length,before)
    await pick()
    await click('personal-confirm')
    await wait("document.body.innerText.includes('Bot creato')",'created')
    await pick()
    await click('personal-confirm')
    await wait("document.body.innerText.includes('Copia già importata')",'repeat')
    const agents=await s.rpc('listAgents()')
    assert.equal(agents.length,before+1)
    bot=agents.find(a=>a.name==='Lea' && a.id!==prior.id)
    assert.equal(agents.find(a=>a.id===prior.id).name,'Lea')
    assert.deepEqual((await s.rpc(`memoryList("${prior.id}",{owner:"bot"})`)).notes.map(n=>n.body),['Solo originale'])
    assert.deepEqual((await s.rpc(`listRoutines("${prior.id}")`)).map(r=>[r.title,r.enabled]),[['Origine',1]])
    assert.equal(bot.approvalMode,'ask')
    assert.deepEqual((await s.rpc(`listRoutines("${bot.id}")`)).map(r=>r.enabled),[0,0])
    assert.deepEqual((await s.rpc(`memoryList("${bot.id}",{owner:"bot"})`)).notes.map(n=>n.body),['Ginestra 800 euro'])
    assert.equal((await s.rpc(`getEntries("${bot.id}",0)`)).length,0)
    await wait("!!document.querySelector('[data-testid=personal-open]')",'open copy')
    await s.eval("document.querySelector('[data-testid=personal-open]').scrollIntoView({block:'center',behavior:'instant'});return true")
    await s.attendiStabile('[data-testid=personal-open]', { entro: 3000 })
    await s.cattura(join(root,'personal-open.png'))
    assert.deepEqual(await s.eval("return Array.from(document.querySelector('[data-testid=personal-bot]').options,o=>o.text).filter(t=>t.startsWith('Lea'))"),['Lea (1)','Lea (2)'])
    await click('personal-open')
    await wait(`document.querySelector('[data-agent="${bot.id}"]')?.classList.contains('bg-muted') && !document.querySelector('[data-agent="${prior.id}"]')?.classList.contains('bg-muted') && !document.querySelector('#personal-file')`,'opened imported Lea')
    console.log('Correct namesake opened, original private note and enabled routine intact')
    console.log('Private note, two paused routines, no turn, repeat without duplicate')
  }
} catch (error) {
  console.error(error)
  console.log(await s.eval(`return [document.querySelector('[data-testid=personal-bot]')?.outerHTML,document.querySelector('[data-testid=personal-out]')?.disabled,document.body.innerText.slice(-350)]`))
  await s.cattura(join(root,'personal-failure.png'))
  throw error
} finally {
  fakeModel.chiudi()
  const end = await s.fine({porta})
  assert.equal(end.conteggio + end.cartelleRimaste.length + end.tentativiLocali.length + end.llamaDellaCorsa.length + findProbeDaemons(prefix).length,0)
}
}
try { await run('source'); await run('target') }
finally { rmSync(appDir,{recursive:true,force:true}) }
