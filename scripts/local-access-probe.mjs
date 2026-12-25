// Isolated UI and daemon. Simulate a cancelled picker and one failed grants read.
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { modelloFinto } from './lib/modello-finto.mjs'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFileSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { avviaSonda, ROOT } from './lib/sonda.mjs'
import { findProbeDaemons } from './lib/probe-daemons.mjs'

const root = process.env.HOMUN_BUILD_ROOT
assert.ok(root)
const appDir = mkdtempSync(join(root, 'access-'))
const folder = join(appDir, 'Progetti')
mkdirSync(folder)
writeFileSync(join(appDir, 'package.json'), JSON.stringify({ main: 'entry.mjs', type: 'module', name: 'sandbot' }))
symlinkSync(join(ROOT, 'out'), join(appDir, 'out'))
writeFileSync(join(appDir, 'entry.mjs'), `
import { dialog, ipcMain } from 'electron'
let cancel = true, fail = true
dialog.showOpenDialog = async () => {
  if (cancel) { cancel = false; return { canceled: true, filePaths: [] } }
  return { canceled: false, filePaths: [${JSON.stringify(folder)}] }
}
const handle = ipcMain.handle.bind(ipcMain)
ipcMain.handle = (channel, handler) => handle(channel, (event,...args) => {
  if (channel === 'grants:list' && fail) { fail=false; throw Error('fixture unavailable') }
  return handler(event,...args)
})
await import(${JSON.stringify(pathToFileURL(join(ROOT, 'out/main/index.js')).href)})
`)
const prefix = 'sandbot-local-access'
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
    await s.attendiStabile('[data-testid=grants-state]', { entro: 4000 })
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
  const bot = (await s.rpc('listAgents()'))[0]
  assert.ok(bot)
  const db = new DatabaseSync(s.db)
  db.prepare("INSERT INTO grants(tool,target,agent_id,created_at,expires_at) VALUES('use-app','app:Fixture',?,?,?)")
    .run(bot.id, Date.now(), Date.now()+600000)
  db.exec('CREATE TRIGGER ignore_delete BEFORE DELETE ON grants BEGIN SELECT RAISE(IGNORE); END')
  const settings = async () => {
    for (const type of ['rawKeyDown', 'keyUp']) {
      await s.tasto({ type, key: ',', code: 'Comma', windowsVirtualKeyCode: 188, nativeVirtualKeyCode: 188, modifiers: 4 })
    }
    await wait("!!document.querySelector('[role=dialog] nav button')", 'settings')
    await s.clicTesto('Approvazioni',"document.querySelector('[role=dialog] nav')")
  }
  await settings()
  await wait("document.body.innerText.includes('nessun consenso salvato') || !!document.querySelector('[data-testid=grant-retry]')", 'read outcome')
  assert.equal(await s.eval("return document.body.innerText.includes('nessun consenso salvato')"),false)
  await s.clic('grant-retry')
  await s.clic('settings-revoke')
  await wait("!!document.querySelector('[data-testid=revoke-error]')", 'failed deletion')
  assert.equal((await s.rpc('grantsList()')).length,1)
  await s.eval("document.querySelector('[data-testid=revoke-error]').scrollIntoView({block:'center'});return true")
  await shot('revoke')
  db.exec('DROP TRIGGER ignore_delete')
  db.close()
  await s.clic('settings-revoke')
  await wait("document.body.innerText.includes('nessun consenso salvato')", 'revoked')
  assert.equal((await s.rpc('grantsList()')).length,0)
  const escape = async () => {
    for (const type of ['rawKeyDown','keyUp']) await s.tasto({ type, key:'Escape',code:'Escape',windowsVirtualKeyCode:27 })
    await wait("!document.querySelector('[role=dialog]')", 'close')
  }
  await escape()
  await settings()
  await wait("document.body.innerText.includes('nessun consenso salvato')", 'empty after reopen')
  await escape()
  const folders = async () => {
    await s.eval("const b=document.querySelector('main button[aria-label=\"Aggiungi file o immagini\"]');b.dispatchEvent(new PointerEvent('pointerdown',{button:0,bubbles:true,pointerType:'mouse'}));return true")
    await s.clicTesto('Collega una cartella')
    await wait("document.querySelector('[data-testid=bot-folder-add]')?.disabled===false", 'folder sheet')
  }
  await folders()
  await s.clic('bot-folder-add')
  await wait("document.querySelector('[data-testid=bot-folder-add]')?.disabled===false", 'cancelled')
  assert.deepEqual(await s.rpc(`listAgentFolders("${bot.id}")`),[])
  await s.clic('bot-folder-add')
  await wait("document.querySelector('[data-testid=bot-folder-mode]')?.value==='read'",'read only')
  await s.clic('bot-folder-remove')
  await wait("!!document.querySelector('[data-testid=bot-folders-empty]')",'removed')
  await escape()
  await folders()
  await wait("!!document.querySelector('[data-testid=bot-folders-empty]')",'empty after reopen')
  assert.deepEqual(await s.rpc(`listAgentFolders("${bot.id}")`),[])
  console.log('Read error and retry, refused revoke, success, cancelled picker, read-only, removal and reopen')
} catch(error) {
  console.error(error)
  await s.cattura(join(root,'access-failure.png'))
  process.exitCode = 1
} finally {
  fakeModel.chiudi()
  const end = await s.fine({porta})
  rmSync(appDir,{recursive:true,force:true})
  assert.equal(end.conteggio + end.cartelleRimaste.length + end.tentativiLocali.length + end.llamaDellaCorsa.length + findProbeDaemons(prefix).length,0)
}
