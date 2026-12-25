// Model limits with a disposable profile and a loopback model.
import { modelloFinto } from './lib/modello-finto.mjs'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'

import { avviaSonda } from './lib/sonda.mjs'
import { findProbeDaemons } from './lib/probe-daemons.mjs'

const prefix = 'sandbot-model-limits'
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
    await s.attendiStabile('[data-testid=model-limits]', { entro: 4000 })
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
  const other = { ...provider, id: 'secondo', name: 'Secondo' }
  await s.rpc(`saveProvider(${JSON.stringify(other)})`)
  const key = provider => JSON.stringify('model.limits.' + JSON.stringify([provider, 'finto']))
  const read = provider => s.rpc(`settingsGet(${key(provider)}, null)`)
  for (const type of ['rawKeyDown', 'keyUp']) {
    await s.tasto({ type, key: ',', code: 'Comma', windowsVirtualKeyCode: 188, nativeVirtualKeyCode: 188, modifiers: 4 })
  }
  await wait("!!document.querySelector('[role=dialog] nav button')", 'settings')
  await s.eval("document.querySelectorAll('[role=dialog] nav button').forEach(b=>{if(b.textContent.trim()==='Modelli')b.click()});return true")
  await s.clic('limits-open')
  await s.scrivi('[data-testid=limits-context]', '8192')
  await s.scrivi('[data-testid=limits-output]', '8192')
  await wait("document.querySelector('[data-testid=limits-save]').disabled && !!document.querySelector('[data-testid=model-limits] [role=alert]')", 'invalid limits')
  assert.equal(await read('finto'), null)
  await assert.rejects(s.rpc(`settingsSet(${key('finto')},{maxTokens:8192,contextWindow:8192})`))
  await s.scrivi('[data-testid=limits-output]', '1024')
  await wait("!document.querySelector('[data-testid=limits-save]').disabled", 'valid limits')
  await s.eval("const b=document.querySelector('[data-testid=limits-save]');b.scrollIntoView({block:'center'});b.focus();return true")
  for (const type of ['keyDown', 'keyUp']) {
    await s.tasto({ type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : '' })
  }
  await wait("document.querySelector('[data-testid=model-limits] [role=status]')?.textContent.includes('Salvato')", 'saved')
  assert.deepEqual(await read('finto'), { contextWindow: 8192, maxTokens: 1024 })
  assert.equal(await read('secondo'), null)
  await shot('limits')
  await s.clic('limits-open')
  await wait("!document.querySelector('[data-testid=limits-output]')", 'collapsed')
  await s.clic('limits-open')
  await wait("document.querySelector('[data-testid=limits-output]')?.value==='1024'", 'reopened')
  await s.clic('limits-reset')
  await wait("document.querySelector('[data-testid=limits-context]')?.value===''", 'reset')
  assert.equal(await read('finto'), null)
  assert.equal((await s.rpc("settingsGet('models.main',null)")).providerId, 'finto')
  console.log('Invalid pair rejected in UI and daemon, saved via Enter, isolated, reopened, restored')
} catch (error) {
  console.error(s.appLog().slice(-400))
  await s.cattura(join(process.env.HOMUN_BUILD_ROOT, 'limits-failure.png'))
  throw error
} finally {
  fakeModel.chiudi()
  const end = await s.fine({ porta })
  assert.equal(end.conteggio + end.cartelleRimaste.length + end.tentativiLocali.length + end.llamaDellaCorsa.length + findProbeDaemons(prefix).length, 0)
}
