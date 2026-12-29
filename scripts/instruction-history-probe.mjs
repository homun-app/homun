// Instruction history with a disposable profile and a loopback model.
import { modelloFinto } from './lib/modello-finto.mjs'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'

import { avviaSonda } from './lib/sonda.mjs'
import { findProbeDaemons } from './lib/probe-daemons.mjs'

const prefix = 'sandbot-instruction-history'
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
    await s.attendiStabile('#permanent-instructions', { entro: 4000 })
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
  const bot = await s.rpc("createAgent('Lea', 'Controlla ogni preventivo.')")
  await wait("document.querySelector('aside').innerText.includes('Lea')", 'bot visible')
  for (const type of ['rawKeyDown', 'keyUp']) {
    await s.tasto({ type, key: ',', code: 'Comma', windowsVirtualKeyCode: 188, nativeVirtualKeyCode: 188, modifiers: 4 })
  }
  await wait("!!document.querySelector('[role=dialog] nav button')", 'settings')
  await s.eval("document.querySelectorAll('#sandbot-settings-nav [aria-expanded=\"false\"]').forEach((b) => b.click());return true")
  await s.attendi(`!!document.querySelector('[aria-label="Impostazioni del bot · Lea"]')`)
  await s.eval("document.querySelector('[aria-label=\"Impostazioni del bot · Lea\"]').click();return true")
  const field = '#permanent-instructions'
  const value = "document.querySelector('#permanent-instructions')?.value"
  const preview = "document.querySelector('[data-testid=instruction-preview]')?.textContent"
  await wait(`${value}==='Controlla ogni preventivo.'`, 'initial')
  await s.clic('instruction-history')
  await wait("document.body.innerText.includes('Nessuna versione precedente')", 'empty')
  await s.scrivi(field,'Confronta anche i tempi di consegna.')
  await s.clic('save-instructions')
  await wait("!!document.querySelector('[data-testid=instruction-history]')", 'saved')
  await s.clic('instruction-history')
  await wait(`${preview}==='Controlla ogni preventivo.'`, 'previous')
  await shot('versions')
  await s.clic('restore-instructions')
  await wait(`${value}==='Controlla ogni preventivo.'`, 'restore')
  await s.clic('instruction-history')
  await wait(`${preview}==='Confronta anche i tempi di consegna.'`, 'undo available')
  await s.eval('location.reload();return true')
  await wait("document.querySelector('aside')?.innerText.includes('Lea')", 'reopen')
  for (const type of ['rawKeyDown', 'keyUp']) {
    await s.tasto({ type, key: ',', code: 'Comma', windowsVirtualKeyCode: 188, nativeVirtualKeyCode: 188, modifiers: 4 })
  }
  await wait("!!document.querySelector('[role=dialog] nav button')", 'settings')
  await s.eval("document.querySelectorAll('#sandbot-settings-nav [aria-expanded=\"false\"]').forEach((b) => b.click());return true")
  await s.attendi(`!!document.querySelector('[aria-label="Impostazioni del bot · Lea"]')`)
  await s.eval("document.querySelector('[aria-label=\"Impostazioni del bot · Lea\"]').click();return true")
  await wait(`${value}==='Controlla ogni preventivo.'`, 'restored after reload')
  await s.clic('instruction-history')
  await wait(`${preview}==='Confronta anche i tempi di consegna.'`, 'previous after reload')
  await s.clic('restore-instructions')
  await wait(`${value}==='Confronta anche i tempi di consegna.'`, 'undo restore')
  await s.scrivi(field,'Bozza locale')
  await s.rpc(`updateAgent("${bot.id}",{description:'Modifica del bot'})`)
  await wait("document.body.innerText.includes('Le istruzioni sono cambiate')", 'conflict')
  assert.equal(await s.eval(`return ${value}`),'Bozza locale')
  assert.equal(await s.eval("return !!document.querySelector('[data-testid=save-instructions]')"),false)
  await shot('conflict')
  await s.eval("Array.from(document.querySelectorAll('[role=dialog] button')).find(e=>e.textContent.trim()==='Scarta').click();return true")
  await wait(`${value}==='Modifica del bot'`, 'discard')
  console.log('History, restore, undo preview, conflicting change and discard verified')
} catch(error) {
  console.error(error)
  await s.cattura(join(process.env.HOMUN_BUILD_ROOT,'versions-failure.png'))
  process.exitCode = 1
} finally {
  fakeModel.chiudi()
  const end = await s.fine({porta})
  assert.equal(end.conteggio + end.cartelleRimaste.length + end.tentativiLocali.length + end.llamaDellaCorsa.length + findProbeDaemons(prefix).length,0)
}
