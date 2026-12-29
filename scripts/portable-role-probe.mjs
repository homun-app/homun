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
const prefix = 'sandbot-role-' + mode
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
    await s.attendiStabile('[data-testid=role-review]', { entro: 4000 })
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
  if (mode === 'source') {
  const bot = await s.rpc("createAgent('Lea', 'Controlla ogni preventivo.')")
  await wait("document.querySelector('aside').innerText.includes('Lea')", 'bot visible')
  await s.rpc(`createRoutine("${bot.id}", "Preventivi", "Elenca le offerte.", "0 9 * * 1")`)
  for (const type of ['rawKeyDown', 'keyUp']) {
    await s.tasto({ type, key: ',', code: 'Comma', windowsVirtualKeyCode: 188, nativeVirtualKeyCode: 188, modifiers: 4 })
  }
  await wait("!!document.querySelector('[role=dialog] nav button')", 'settings')
  await s.eval("document.querySelectorAll('#sandbot-settings-nav [aria-expanded=\"false\"]').forEach((b) => b.click());return true")
  await s.attendi(`!!document.querySelector('[aria-label="Impostazioni del bot · Lea"]')`)
  await s.eval("document.querySelector('[aria-label=\"Impostazioni del bot · Lea\"]').click();return true")
  await s.clic('export-role')
  await wait("!!document.querySelector('[data-testid=role-routine]')", 'select routine')
  await s.eval("const el=document.querySelector('[data-testid=role-routine]');el.value='0';el.dispatchEvent(new Event('change',{bubbles:true}));return true")
  await s.scrivi('[data-testid=role-instructions]', 'Confronta anche i tempi di consegna.')
  await shot('role-export')
  await s.clic('confirm-role')
  await wait("document.querySelector('[data-testid=confirm-role]')?.disabled===false", 'cancel')
  assert.equal(existsSync(file), false)
  await s.clic('confirm-role')
  await wait("document.body.innerText.includes('Ruolo salvato')", 'saved')
  assert.equal((await s.rpc('listAgents()')).find(a=>a.id===bot.id).description,'Controlla ogni preventivo.')
  assert.deepEqual(JSON.parse(readFileSync(file,'utf8')), {format:'homun-role',version:1,name:'Lea',instructions:'Confronta anche i tempi di consegna.',routine:{title:'Preventivi',prompt:'Elenca le offerte.',schedule:'0 9 * * 1'}})
  console.log('Export cancelled then saved, source intact')
  } else {
    const before = (await s.rpc('listAgents()')).length
    const pick = async () => {
      await s.clicAria('Nuovo')
      await s.attendiTestid('import-role')
      await wait("!!document.querySelector('#role-file')", 'file input')
      await s.eval(`const input=document.querySelector('#role-file'), dt=new DataTransfer()
        dt.items.add(new File([${JSON.stringify(readFileSync(file,'utf8'))}],'preventivi.homun.json'))
        input.files=dt.files; input.dispatchEvent(new Event('change',{bubbles:true}));return true`)
      await wait("!!document.querySelector('[data-testid=role-review]')", 'review')
    }
    await pick()
    assert.equal((await s.rpc('listAgents()')).length, before)
    const name = "document.querySelector('[data-testid=role-review] input').value"
    assert.equal(await s.eval('return ' + name), 'Lea')
    await shot('role-import')
    assert.equal(await s.eval('return ' + name), 'Lea')
    await s.clic('confirm-role')
    await wait("document.querySelector('main')?.innerText.includes('Lea')", 'bot opened')
    const bot = (await s.rpc('listAgents()')).find(a=>a.name==='Lea')
    assert.ok(bot.importedRole)
    assert.equal(bot.approvalMode,'ask')
    const routines = await s.rpc(`listRoutines("${bot.id}")`)
    assert.equal(routines.length,1)
    assert.equal(routines[0].enabled,0)
    assert.equal(routines[0].provenance,'template')
    await pick()
    await s.clic('confirm-role')
    await wait("!!document.querySelector('[data-testid=open-role]')", 'duplicate')
    await s.clic('open-role')
    assert.equal((await s.rpc('listAgents()')).length,before+1)
    assert.equal((await s.rpc(`getEntries("${bot.id}",0)`)).length,0)
    console.log('Reviewed offline, paused, asks, no turn, repeat without duplicate')
  }
} catch (error) {
  console.error(error)
  await s.cattura(join(root,'role-failure.png'))
  throw error
} finally {
  fakeModel.chiudi()
  const end = await s.fine({porta})
  assert.equal(end.conteggio + end.cartelleRimaste.length + end.tentativiLocali.length + end.llamaDellaCorsa.length + findProbeDaemons(prefix).length,0)
}
}
try { await run('source'); await run('target') }
finally { rmSync(appDir,{recursive:true,force:true}) }
