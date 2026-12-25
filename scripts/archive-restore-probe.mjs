import { modelloFinto } from './lib/modello-finto.mjs'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFileSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { avviaSonda, ROOT } from './lib/sonda.mjs'
import { findProbeDaemons } from './lib/probe-daemons.mjs'

const root = process.env.HOMUN_BUILD_ROOT
assert.ok(root)
const appDir = mkdtempSync(join(root, 'archive-'))
writeFileSync(join(appDir, 'package.json'), JSON.stringify({ main: 'entry.mjs', type: 'module', name: 'sandbot' }))
symlinkSync(join(ROOT, 'out'), join(appDir, 'out'))
writeFileSync(join(appDir, 'entry.mjs'), `
import { ipcMain } from 'electron'
let fail = true
const handle = ipcMain.handle.bind(ipcMain)
ipcMain.handle = (channel, handler) => handle(channel, (event,...args) => {
  if (channel === 'agents:unarchive' && fail) { fail=false; throw Error('fixture unavailable') }
  return handler(event,...args)
})
await import(${JSON.stringify(pathToFileURL(join(ROOT, 'out/main/index.js')).href)})
`)
const prefix = 'sandbot-archive-restore'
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
    await s.attendiStabile('[data-testid=archived-section]', { entro: 4000 })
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
  const bot = await s.rpc("createAgent('Lea', 'Preventivi')")
  const teamBots = [await s.rpc("createAgent('Ada','')"),await s.rpc("createAgent('Ugo','')")]
  const group = await s.rpc(`groupCreate('Acquisti',${JSON.stringify(teamBots.map(b=>b.id))},"${teamBots[0].id}",'')`)
  await s.rpc(`createRoutine("${bot.id}", "Preventivi", "Elenca le offerte.", "0 9 * * 1")`)
  await s.rpc(`sendMessage("${bot.id}", "Scadenza venerdì")`)
  await s.rpc(`groupSendUser(${group.id},"Preventivo Alfa")`)
  await wait(`(await window.sandbot.getEntries("${bot.id}",0)).some(e=>e.content.includes("Scadenza venerdì"))`, 'private history')
  await wait(`(await window.sandbot.groupMessages(${group.id})).some(e=>JSON.stringify(e).includes("Preventivo Alfa"))`, 'team history')
  const archive = async (kind,id) => {
    const selector = `[data-testid="row-more"][data-${kind}="${id}"]`
    await wait(`!!document.querySelector('${selector}')`, 'menu for '+kind)
    await s.eval(`const el=document.querySelector('${selector}'); el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2}));return true`)
    await s.clicTesto('Archivia')
    await wait(`!document.querySelector('${selector}')`, 'removed '+kind)
  }
  await archive('agent',bot.id)
  await archive('group',group.id)
  await s.clic('archived-section')
  const button = 'archived-restore-agent-'+bot.id
  await s.clic(button)
  await wait("!!document.querySelector('[data-testid=archive-error]')", 'failed restore')
  await shot('archive')
  await s.eval(`document.querySelector('[data-testid="${button}"]').focus();return true`)
  assert.equal(await s.eval("return document.activeElement?.dataset.testid"),button)
  const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }
  await s.tasto({ ...enter, type: 'keyDown', text: '\r' })
  await s.tasto({ ...enter, type: 'keyUp' })
  await wait("!document.querySelector('[data-testid=archive-error]')", 'retry')
  await s.clic('archived-restore-group-'+group.id)
  await wait("!document.querySelector('[data-testid=archived-section]')", 'all restored')
  assert.equal((await s.rpc(`listRoutines("${bot.id}")`))[0].enabled,0)
  await s.clicRigaBarra('Lea')
  await wait("document.querySelector('main')?.innerText.includes('Scadenza venerdì')", 'private message restored')
  await s.clicRigaBarra('Acquisti',{team:true})
  await wait("document.querySelector('main')?.innerText.includes('Preventivo Alfa')", 'team message restored')
  console.log('Bot and team restored with history, keyboard retry, routine paused')
} catch(error) {
  console.error(error)
  await s.cattura(join(root,'archive-failure.png'))
  process.exitCode = 1
} finally {
  fakeModel.chiudi()
  const end = await s.fine({porta})
  rmSync(appDir,{recursive:true,force:true})
  assert.equal(end.conteggio + end.cartelleRimaste.length + end.tentativiLocali.length + end.llamaDellaCorsa.length + findProbeDaemons(prefix).length,0)
}
