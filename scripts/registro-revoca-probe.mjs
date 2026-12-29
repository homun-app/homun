// Exercise the real Center on a disposable profile. No model or real server.
import { createServer } from 'node:http'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { avviaSonda } from './lib/sonda.mjs'
import { findProbeDaemons } from './lib/probe-daemons.mjs'

const prefix = 'sandbot-registro-revoca'
const s = await avviaSonda({ prefix })
const fake = join(s.data, 'container.sh')
writeFileSync(fake, '#!/bin/sh\necho "[]"\n', { mode: 0o755 })
s.env.HOMUN_CONTAINER_PATH = fake
const { porta } = await s.avvia()
const fakeModel = createServer((_, res) => res.end('{"data":[]}'))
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
/** «Permessi» keeps what is always allowed; what was taken away is among «Già decise». */
const open = async tab => {
  if (!(await s.eval("return !!document.querySelector('[data-testid=approvals-center]')"))) await s.clic('sidebar-approvals')
  await s.clic('approvals-tab-' + tab)
}
try {
  await wait('!!window.sandbot', 'preload')
  await s.viewport(1280, 860, { scala: 1 })
  await new Promise(resolve => fakeModel.listen(0, '127.0.0.1', resolve))
  const provider = { id: 'finto', name: 'Finto locale', kind: 'openai-compatible', baseUrl: `http://127.0.0.1:${fakeModel.address().port}/v1`, enabled: true }
  await s.rpc(`saveProvider(${JSON.stringify(provider)})`)
  await s.rpc("settingsSet('models.main', {providerId: 'finto', model: 'finto', thinking: null})")
  for (let round = 0; round < 5; round++) {
    for (const step of ['welcome', 'model', 'computer', 'approvals']) {
      await s.rpc(`onboardingAdvance('${step}', 'skipped')`).catch(() => undefined)
      await s.attendiRete({ quieta: 250, entro: 3000 }).catch(() => undefined)
    }
    if (await s.eval("return !!document.querySelector('[data-testid=sidebar-approvals]')")) break
  }
  await wait("!!document.querySelector('[data-testid=sidebar-approvals]')", 'sidebar')
  await s.rpc("grantServerReads('esempio')")
  await open('permessi')
  await wait("!!document.querySelector('[data-testid=grant-revoke]')", 'active grant')
  const db = new DatabaseSync(join(s.data, 'data', 'sandbot.db'))
  db.exec('PRAGMA busy_timeout = 5000')
  try {
    db.exec("CREATE TRIGGER fail_delete BEFORE DELETE ON grants BEGIN SELECT RAISE(ABORT, 'synthetic'); END")
    await s.clic('grant-revoke')
    await wait("document.querySelector('[data-testid=approvals-center]')?.innerText.includes('Il permesso potrebbe essere ancora attivo. Riprova.')", 'visible error')
    assert.equal((await s.rpc('grantsList()')).length, 1)
    assert.equal((await s.rpc('approvalsLog(200)')).length, 0)
    await shot('revoca-errore')
    db.exec('DROP TRIGGER fail_delete')
    assert.equal(await s.eval("const b = document.querySelector('[data-testid=grant-revoke]'); b.focus(); return document.activeElement === b && b.tabIndex === 0"), true)
    for (const type of ['keyDown', 'keyUp']) {
      await s.tasto({ type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : '' })
    }
    await wait("!document.querySelector('[data-testid=grant-revoke]')", 'permission gone from the list')
    assert.equal((await s.rpc('grantsList()')).length, 0)
    // the list of the decisions is read before the tab opens: the page opens again to read it from nothing
    await s.clic('sidebar-approvals')
    await wait("!document.querySelector('[data-testid=approvals-center]')", 'page closed')
    db.exec('ALTER TABLE grant_revocations RENAME TO inaccessible')
    await open('registro')
    const visible = "document.querySelector('[data-testid=approvals-registro-row]')?.textContent.includes('Permesso tolto')"
    await wait("document.querySelector('[data-testid=approvals-failed]')?.innerText.includes('Non riesco a leggere le decisioni')", 'read failure')
    await shot('registro-errore')
    db.exec('ALTER TABLE inaccessible RENAME TO grant_revocations')
    await s.clicTesto('Riprova', 'document', { esatto: true, entro: 5000 })
    await wait(visible, 'restored history')
    const text = await s.eval("return document.querySelector('[data-testid=approvals-center]').innerText")
    assert.match(text, /Tutti i bot/)
    assert.match(text, /Permesso tolto per le letture di un’app/)
    assert.match(text, /La volta dopo torna a chiedere/)
    assert.doesNotMatch(text, /esempio/)
    await shot('revoca')
    console.log(text)
  } finally {
    db.close()
  }
} finally {
  fakeModel.close()
  const end = await s.fine({ porta })
  assert.equal(end.conteggio + end.cartelleRimaste.length + end.tentativiLocali.length + end.llamaDellaCorsa.length + findProbeDaemons(prefix).length, 0)
}
