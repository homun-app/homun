// Run after the desktop build. Synthetic chat, fake providers, no real profile.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { avviaSonda } from './lib/sonda.mjs'
import { preparaDeterministica, aggiungiScheda } from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'
import { waitPidGone } from './lib/primo-avvio.mjs'
import { stopProbeDaemons } from './lib/probe-daemons.mjs'

const model = modelloFinto()
const local = ollamaFinto()
const prefix = 'sandbot-chat-panel-' + process.pid
const original = 'Prima versione Alfa'
const recipient = 'demo@example.invalid'
const subject = 'Offerta'
const tool = 'mcp__ufficio__send_email'
const clean = async (probe, porta) => {
  const result = await probe.fine({ porta })
  assert.deepEqual(result.cartelleRimaste, [])
  assert.deepEqual(result.tentativiLocali, [])
  assert.deepEqual(result.llamaDellaCorsa, [])
  assert.doesNotMatch(probe.appLog(), /eccezione non catturata|uncaught exception/i)
}

let s, porta
try {
  const providerPort = await model.avvia()
  const url = await local.avvia()
  s = await avviaSonda({ prefix, envExtra: {
    SANDBOT_TEST_GALLERIA: '1', SANDBOT_TEST_LOCAL_LLM_URLS: 'ollama=' + url,
    ...(process.env.SANDBOT_ENGRAMMA_DIR && { SANDBOT_ENGRAMMA_DIR: process.env.SANDBOT_ENGRAMMA_DIR })
  } })
  ;({ porta } = await s.avvia())
  await s.viewport(1360, 840)
  await s.attendiTestid('guide-view', { entro: 25000 })
  const { ctx } = await preparaDeterministica(s, { providerPort })
  await s.clicRigaBarra(ctx.botName)
  await s.attendi('document.body.innerText.includes("Musei: alla GAM")')
  const key = async (key, modifiers = 0) => {
    for (const type of ['keyDown', 'keyUp']) {
      await s.tasto({ key, code: key, type, modifiers, windowsVirtualKeyCode: key === 'Tab' ? 9 : 27 })
    }
  }
  const sidebar = () => s.eval(`return document.querySelector('[data-testid="sidebar-nav-fixed"]')?.getBoundingClientRect().width`)
  const initialWidth = await sidebar()
  assert.ok(initialWidth > 0)
  await s.eval(`
    const t = document.querySelector('form textarea')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, 'Bozza intatta')
    t.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  `)
  const panel = 'document.querySelector("[data-testid=bot-panel]")'
  const trigger = 'Mostra il pannello del bot'
  const measure = async (label, width, expectedWidth = 0, modal = false) => {
    // Resize is debounced and the dock animates its width. Wait for the
    // requested layout before measuring the actual hit target in the chat.
    await s.attendi(`innerWidth === ${width} && Math.abs((${panel}?.getBoundingClientRect().width ?? 0) - ${expectedWidth}) < 0.1 &&
      !!${panel}?.closest('[aria-modal=true]') === ${modal}`, { motivo: label })
    await s.assesta()
    const result = await s.eval(`
      const b = [...document.querySelectorAll('.justify-end > div')].find(e => e.innerText === 'Cosa è successo oggi mentre ero via?')
      const r = b.getBoundingClientRect()
      const p = ${panel}
      const q = p?.getBoundingClientRect()
      const a = document.activeElement
      const hit = document.elementFromPoint(r.right - 6, r.top + r.height / 2)
      return {
        width: innerWidth, overflow: document.documentElement.scrollWidth > innerWidth,
        right: r.right, hit: b.contains(hit), left: q?.left, panelWidth: q?.width,
        inside: p?.contains(a), focus: a.getAttribute('aria-label') || a.tagName,
        draft: document.querySelector('form textarea')?.value
      }
    `)
    console.log(label, JSON.stringify(result))
    if (process.env.P1_SHOTS) writeFileSync(join(process.env.P1_SHOTS, label + '.png'), await s.screenshotRaw())
    assert.equal(result.overflow, false)
    assert.equal(result.draft, 'Bozza intatta')
    assert.equal(result.hit, !modal)
    if (modal) assert.equal(result.inside, true)
    else if (expectedWidth) assert.ok(result.right <= result.left && result.left >= 520)
    else assert.equal(result.focus, trigger)
  }
  const open = async () => {
    await s.clicAria(trigger)
    await s.attendiTestid('bot-panel')
  }
  await s.viewport(915, 800)
  await open()
  await measure('summary', 915, 380)
  // «Computer» is a tab added from «+» (it stays until the app reloads)
  await aggiungiScheda(s, 'computer')
  await s.clic('bot-tab-computer')
  await s.attendiTestid('computer-panel')
  // one width whatever the column shows; under 900 points it covers the chat
  await measure('computer', 915, 380)
  await s.viewport(880, 800)
  await measure('over-the-chat', 880, 380, true)
  for (const modifiers of [8, 0]) {
    await key('Tab', modifiers)
    assert.equal(await s.eval(`return ${panel}.contains(document.activeElement)`), true)
  }
  for (const [width, size, modal] of [[899, 380, true], [900, 380, false], [1000, 380, false],
    [1100, 396, false], [880, 380, true]]) {
    await s.viewport(width, 800)
    await measure('resize-' + width, width, size, modal)
  }
  await key('Escape')
  await measure('escape', 880)
  await open()
  if (!await s.eval('return !!document.querySelector("[data-testid=computer-panel]")')) {
    await aggiungiScheda(s, 'computer')
    await s.clic('bot-tab-computer')
  }
  await measure('veil', 880, 380, true)
  for (const type of ['mousePressed', 'mouseReleased']) {
    await s.mouse({ x: 99, y: 377, type, button: 'left', clickCount: 1 })
  }
  await measure('after-veil', 880)
  await s.viewport(1360, 840)
  await s.attendiTestid('sidebar-nav-fixed')
  await s.attendiStabile('[data-testid="sidebar-nav-fixed"]')
  assert.equal(await sidebar(), initialWidth)
} finally {
  model.chiudi()
  try { if (s) await clean(s, porta) } finally { await local.chiudi() }
}
