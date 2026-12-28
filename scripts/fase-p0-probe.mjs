import assert from 'node:assert/strict'
import { join } from 'node:path'
import { avviaSonda } from './lib/sonda.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { impostazioni, preparaDeterministica } from './lib/scene.mjs'

const s = await avviaSonda({ prefix: 'sandbot-fase-p0', foglioGalleria: true })
const toggle = '[data-testid="routine-recover"]'
const checked = () => s.eval(`return document.querySelector('${toggle}').getAttribute('aria-checked')`)
/** «Modifica» is behind the three dots of the row, a menu that opens on pointer down. */
const modifica = async () => {
  await s.attendi(`!!document.querySelector('[data-testid="routine-row"] [aria-haspopup="menu"]')`)
  await s.eval(`document.querySelector('[data-testid="routine-row"] [aria-haspopup="menu"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' })); return true`)
  await s.clicTesto('Modifica')
}
const modello = modelloFinto()
let porta
try {
  ;({ porta } = await s.avvia())
  await preparaDeterministica(s, { providerPort: await modello.avvia() })
  await s.viewport(900, 760)
  await impostazioni('Routine')(s)
  await s.clicTesto('Nuova routine')
  await s.clicTesto('Avanzate')
  await s.attendiTestid('routine-recover')
  // On for a new routine: the switch is there to turn the recovery off.
  assert.equal(await checked(), 'true')
  await s.scrivi('#routine-title', 'Riepilogo')
  await s.scrivi('#routine-prompt', 'Prepara una bozza')
  await s.eval(`const el = document.querySelector('${toggle}'); el.scrollIntoView({block:'center'}); el.focus(); return true`)
  for (const type of ['keyDown', 'keyUp']) {
    await s.tasto({ type, key: ' ', code: 'Space', windowsVirtualKeyCode: 32 })
  }
  await s.attendi(`document.querySelector('${toggle}').getAttribute('aria-checked') === 'false'`)
  for (const theme of ['chiaro', 'scuro']) {
    await s.tema(theme)
    await s.assesta()
    // the drawn switch and its text stay inside the row; the wider click area around the switch does not count
    assert.ok(await s.eval(`const row = document.querySelector('${toggle}').parentElement; const box = row.getBoundingClientRect(); return [...row.children].every(e => { const r = e.getBoundingClientRect(); return r.left >= box.left - 1 && r.right <= box.right + 1 && (e.matches('button') || e.scrollWidth <= e.clientWidth + 1) })`))
    if (process.env.P0_SHOTS) await s.cattura(join(process.env.P0_SHOTS, theme + '.png'))
  }
  await s.clicTesto('Crea routine')
  await modifica()
  await s.attendiTestid('routine-recover')
  assert.equal(await checked(), 'false')
  await s.eval(`document.querySelector('${toggle}').click(); return true`)
  await s.clicTesto('Salva')
  await s.attendi(`!document.querySelector('${toggle}')`)
  await modifica()
  // the recovery is on again, the usual choice: it is behind «Avanzate»
  await s.clicTesto('Avanzate')
  await s.attendiTestid('routine-recover')
  assert.equal(await checked(), 'true')
  console.log('P0 OK')
} finally {
  modello.chiudi()
  const clean = await s.fine({ porta })
  assert.deepEqual(clean.cartelleRimaste, [])
  assert.deepEqual(clean.tentativiLocali, [])
  assert.deepEqual(clean.llamaDellaCorsa, [])
}
