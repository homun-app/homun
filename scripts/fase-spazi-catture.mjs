#!/usr/bin/env node
// Catture della fase spazi (chiaro e scuro, 1440×900, guardia tema BC7)
// in docs/catture/spazi/. Dati temporanei, due provider finti con 2 modelli
// ciascuno, nessuna rete fuori da 127.0.0.1, CLI container finta.
//
//   node scripts/fase-spazi-catture.mjs --prima   prima-modello · prima-menu · prima-dialogo · prima-impostazioni
//   node scripts/fase-spazi-catture.mjs           dopo-… (le stesse quattro scene)
//
// Le scene: il menu «⋯» del pannello del bot · il selettore del modello aperto
// nel foglio «Modello del bot» · il dialogo «Nuovo bot» · il foglio
// «Impostazioni del bot» (le sezioni di tono caption).
import { spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { avviaSonda, ROOT, messaggioTentativiLocali, messaggioLlamaServer } from './lib/sonda.mjs'
import { preparaDeterministica, withDb, closeOverlays, OVERLAYS, ISTANTE_FERMO } from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'

const PREFIX = 'sandbot-spazi-catture'
const MAGICK = '/opt/homebrew/bin/magick'
const DEST = join(ROOT, 'docs', 'catture', 'spazi')
const TAG = process.argv.includes('--prima') ? 'prima' : 'dopo'
const T0 = Date.now()
const log = (...a) => console.log('[spazi-catture]', `+${((Date.now() - T0) / 1000).toFixed(1)}s`, ...a)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

mkdirSync(DEST, { recursive: true })

// Due provider finti, 2 modelli ciascuno, su 127.0.0.1 (il selettore ha due gruppi)
const serverModelli = createServer((req, res) => {
  const percorso = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
  const dati = percorso.startsWith('/p1/')
    ? [{ id: 'deepseek-chat' }, { id: 'deepseek-reasoner' }]
    : percorso.startsWith('/p2/')
      ? [{ id: 'glm-5.3' }, { id: 'glm-5.3-flash' }]
      : []
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: dati }))
})
await new Promise((r) => serverModelli.listen(0, '127.0.0.1', r))
const portaModelli = serverModelli.address().port

const modello = modelloFinto()
const servizio = ollamaFinto()
const providerPort = await modello.avvia()
const urlOllama = await servizio.avvia()

const s = await avviaSonda({
  prefix: PREFIX,
  log,
  orologioFermo: new Date(ISTANTE_FERMO).toISOString(),
  envExtra: { SANDBOT_TEST_LOCAL_LLM_URLS: `ollama=${urlOllama}` }
})

// CLI container finta dentro s.tmp (ripulita da s.fine()): nessun container vero
const fakeCliSrc = join(ROOT, 'scripts', 'fake-container.mjs')
const fakeCli = join(s.tmp, 'container')
const fakeCliLog = join(s.tmp, 'container.log')
writeFileSync(fakeCli, `#!/bin/sh\nexec "${process.execPath}" "${fakeCliSrc}" "$@"\n`)
chmodSync(fakeCli, 0o755)
s.env.SANDBOT_TEST_CONTAINER_CLI = fakeCli
s.env.SANDBOT_TEST_CONTAINER_MODE = 'ready'
s.env.SANDBOT_TEST_CONTAINER_LOG = fakeCliLog
s.env.SANDBOT_TEST_CONTAINER_APP_ROOT = `${fakeCliLog}-app-root`

/** Il clic VERO del mouse (i menu a discesa di Radix si aprono alla pressione, non al click). */
const clicVero = async (selettore) => {
  const c = await s.centro(`document.querySelector(${JSON.stringify(selettore)})`)
  if (!c) throw new Error(`clicVero: ${selettore} non trovato`)
  await s.mouse({ type: 'mouseMoved', x: c.x, y: c.y, button: 'none', buttons: 0 })
  await s.mouse({ type: 'mousePressed', x: c.x, y: c.y, button: 'left', buttons: 1, clickCount: 1 })
  await s.mouse({ type: 'mouseReleased', x: c.x, y: c.y, button: 'left', buttons: 0, clickCount: 1 })
}

const verificaTemaPrimaDiScrivere = async (fileNome, tema, pngBuf) => {
  const info = await s.eval(`
    const bg = getComputedStyle(document.body).backgroundColor
    const c = document.createElement('canvas')
    c.width = 1; c.height = 1
    const ctx = c.getContext('2d')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, 1, 1)
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
    // se c'è un dialogo aperto, il velo bg-black/50 scurisce (5,5): campiona dentro il dialogo
    const dlg = [...document.querySelectorAll('[data-slot="dialog-content"]')].find((el) => el.getClientRects().length > 0)
    const pt = dlg ? (() => { const rect = dlg.getBoundingClientRect(); return { x: Math.round(rect.left + 8), y: Math.round(rect.top + 8) } })() : { x: 5, y: 5 }
    return { bg, lum: (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255, pt }
  `)
  const tmpPng = join(s.tmp, 'guardia-tema.png')
  writeFileSync(tmpPng, pngBuf)
  const px = spawnSync(MAGICK, [tmpPng, '-crop', `1x1+${info.pt.x}+${info.pt.y}`, '+repage', '-format', '%[fx:luminance]', 'info:'], { encoding: 'utf8' })
  if (px.status !== 0) throw new Error(`BC7 guardia magick fallita su ${fileNome}: ${px.stderr}`)
  const pxLum = Number.parseFloat((px.stdout ?? '').trim())
  const ok = tema === 'scuro'
    ? (info.lum < 0.25 && pxLum < 0.25)
    : (info.lum > 0.75 && pxLum > 0.75)
  if (!ok) {
    throw new Error(`BC7 guardia tema FALLITA su ${fileNome} (atteso ${tema}): bodyLum=${info.lum.toFixed(3)} (${info.bg}), pxLum=${pxLum.toFixed(3)} @(${info.pt.x},${info.pt.y})`)
  }
  return { bodyLum: info.lum, pxLum }
}

const scatto = async (nome, tema) => {
  await s.eval(`await document.fonts.ready; return true`)
  await s.eval(`document.activeElement?.blur?.(); return true`)
  await s.puntatoreNeutro()
  await sleep(250)
  const fileNome = `${TAG}-${nome}-${tema}.png`
  const percorso = join(DEST, fileNome)
  const buf = await s.screenshotRaw()
  const g = await verificaTemaPrimaDiScrivere(fileNome, tema, buf)
  writeFileSync(percorso, buf)
  const r = spawnSync(MAGICK, [percorso, '-strip', percorso])
  if (r.status !== 0) throw new Error('magick -strip fallito su ' + percorso)
  log('OK', fileNome, `guardia[${tema}]: bodyLum=${g.bodyLum.toFixed(3)} pxLum=${g.pxLum.toFixed(3)}`)
}

let porta = null
try {
  porta = (await s.avvia()).porta
  await s.viewport(1440, 900)
  const { ctx } = await preparaDeterministica(s, { providerPort })

  await s.rpc(`saveProvider(${JSON.stringify({ id: 'spazi-p1', name: 'DeepSeek', kind: 'openai-compatible', baseUrl: `http://127.0.0.1:${portaModelli}/p1/v1`, apiKey: 'chiave-finta-1', enabled: true })})`)
  await s.rpc(`saveProvider(${JSON.stringify({ id: 'spazi-p2', name: 'Z.ai', kind: 'openai-compatible', baseUrl: `http://127.0.0.1:${portaModelli}/p2/v1`, apiKey: 'chiave-finta-2', enabled: true })})`)
  await s.rpc(`saveProvider(${JSON.stringify({ id: 'finto', name: 'Finto (locale)', kind: 'openai-compatible', baseUrl: `http://127.0.0.1:${providerPort}/v1`, apiKey: 'chiave-finta-di-prova', enabled: false })})`)
  await s.rpc(`settingsSet('models.main', ${JSON.stringify({ providerId: 'spazi-p2', model: 'glm-5.3-flash', thinking: null })})`)
  withDb(s, (db) => {
    db.prepare('UPDATE agents SET provider_id = NULL, model = NULL, status = ?, unread = 0 WHERE id = ?').run('idle', ctx.mainBot.id)
  })
  await s.eval(`location.reload(); return true`)
  await s.attendi(`!!document.querySelector('aside nav')`, { entro: 12_000, motivo: 'app ricaricata' })
  await sleep(600)

  for (const tema of ['chiaro', 'scuro']) {
    await closeOverlays(s)
    await s.tema(tema)

    // il menu «⋯» del pannello del bot
    await OVERLAYS['pannello'](s)
    await clicVero('[data-testid="bot-panel-menu"]')
    await s.attendi(`!!document.querySelector('[data-slot="dropdown-menu-content"]')`, { entro: 5_000, motivo: 'il menu «⋯» del pannello si apra' })
    await sleep(500)
    await scatto('menu', tema)

    // il selettore del modello nel foglio «Modello del bot» (si apre da solo: defaultOpen)
    await closeOverlays(s)
    await OVERLAYS['pannello'](s)
    await s.clic('bot-model-pill')
    await s.attendi(`(() => { const b = document.querySelector('[data-testid="bot-model-sheet"] [role="listbox"]'); return !!b && b.querySelectorAll('[role="group"]').length >= 2 && b.querySelectorAll('[role="option"]').length >= 4 })()`, { entro: 10_000, motivo: 'il foglio «Modello del bot» con il selettore aperto e due gruppi caricati' })
    await sleep(500)
    await scatto('modello', tema)

    // il dialogo «Nuovo bot»
    await closeOverlays(s)
    await OVERLAYS['dialogo-nuovo'](s)
    await sleep(500)
    await scatto('dialogo', tema)

    // il foglio «Impostazioni del bot» (le sezioni di tono caption)
    await closeOverlays(s)
    await OVERLAYS['pannello'](s)
    await s.clic('bot-settings-trigger')
    await s.attendi(`!!document.querySelector('[data-testid="bot-sheet"] section > div > h2')`, { entro: 8_000, motivo: 'il foglio «Impostazioni del bot» con le sue sezioni' })
    await sleep(500)
    await scatto('impostazioni', tema)
    await closeOverlays(s)
  }

  log('fine catture')
} finally {
  const esito = await s.fine({ porta }).catch((e) => ({ errore: e.message }))
  modello.chiudi()
  await servizio.chiudi().catch(() => undefined)
  try { serverModelli.close() } catch { /* già chiuso */ }
  if (esito?.errore) log('KO pulizia:', esito.errore)
  if (esito?.tentativiLocali?.length) log('KO I1 (servizi locali veri toccati):', messaggioTentativiLocali(esito.tentativiLocali))
  if (esito?.llamaDellaCorsa?.length) log('KO I2 (llama-server rimasti vivi):', messaggioLlamaServer(esito.llamaDellaCorsa))
}
