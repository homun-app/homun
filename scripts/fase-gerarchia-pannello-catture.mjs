#!/usr/bin/env node
// Catture della fase gerarchia-pannello (chiaro e scuro, 1280×800, guardia tema BC7)
// in docs/catture/gerarchia/. Dati temporanei, CLI container finta, nessuna rete
// fuori da 127.0.0.1.
//
//   node scripts/fase-gerarchia-pannello-catture.mjs --prima   prima-*-{chiaro,scuro}.png
//   node scripts/fase-gerarchia-pannello-catture.mjs           dopo-*-{chiaro,scuro}.png + dopo-*-{chiaro,scuro}-linee.png
//   … --solo=menu-modello,computer-terminale                    solo quelle scene (G7: menu-modello, computer-*, chat-avvii, terminale, schermo)
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { avviaSonda, ROOT, messaggioTentativiLocali, messaggioLlamaServer } from './lib/sonda.mjs'
import {
  preparaDeterministica,
  closeOverlays,
  OVERLAYS,
  aggiungiScheda,
  ISTANTE_FERMO,
  GERARCHIA_FAKE_FILES,
  GERARCHIA_FAKE_LOG,
  seminaGerarchiaPannello
} from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'

const PREFIX = 'sandbot-gerarchia-catture'
const MAGICK = '/opt/homebrew/bin/magick'
const DEST = join(ROOT, 'docs', 'catture', 'gerarchia')
const PRIMA = process.argv.includes('--prima')
/** tappa 2 (G7): `--solo=a,b` rifà solo le scene nominate; le altre si preparano ma non si salvano */
const SOLO = (process.argv.find((a) => a.startsWith('--solo='))?.slice(7) ?? '').split(',').filter(Boolean)
const TAG = PRIMA ? 'prima' : 'dopo'
const T0 = Date.now()
const log = (...a) => console.log('[gerarchia-catture]', `+${((Date.now() - T0) / 1000).toFixed(1)}s`, ...a)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

mkdirSync(DEST, { recursive: true })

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

const fakeCliSrc = join(ROOT, 'scripts', 'fake-container.mjs')
const fakeWrapperJs = join(s.tmp, 'fake-container-gerarchia.mjs')
writeFileSync(
  fakeWrapperJs,
  `import { spawnSync } from 'node:child_process'
const argv = process.argv.slice(2)
if (argv[0] === 'exec') {
  if (argv.includes('realpath')) {
    process.stdout.write((argv[argv.length - 1] ?? '/box') + '\\n')
    process.exit(0)
  }
  if (argv.includes('find') && argv.includes('-printf')) {
    process.stdout.write(${JSON.stringify(GERARCHIA_FAKE_FILES + '\n')})
    process.exit(0)
  }
  if (argv.some((a) => typeof a === 'string' && a.includes('/tmp/gp-out.log'))) {
    process.stdout.write(${JSON.stringify(GERARCHIA_FAKE_LOG + '\n')})
    process.exit(0)
  }
}
const r = spawnSync(process.execPath, [${JSON.stringify(fakeCliSrc)}, ...argv], { stdio: 'inherit' })
process.exit(r.status ?? 1)
`
)
const fakeCli = join(s.tmp, 'container')
const fakeCliLog = join(s.tmp, 'container.log')
writeFileSync(fakeCli, `#!/bin/sh\nexec "${process.execPath}" "${fakeWrapperJs}" "$@"\n`)
chmodSync(fakeCli, 0o755)
s.env.SANDBOT_TEST_CONTAINER_CLI = fakeCli
s.env.SANDBOT_TEST_CONTAINER_MODE = 'ready'
s.env.SANDBOT_TEST_CONTAINER_LOG = fakeCliLog
s.env.SANDBOT_TEST_CONTAINER_APP_ROOT = `${fakeCliLog}-app-root`

const verificaTemaPrimaDiScrivere = async (fileNome, tema, pngBuf) => {
  const info = await s.eval(`
    const bg = getComputedStyle(document.body).backgroundColor
    const c = document.createElement('canvas')
    c.width = 1; c.height = 1
    const ctx = c.getContext('2d')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, 1, 1)
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
    // se c'è un dialogo aperto (prima di G4 il «menu» del modello è un foglio col velo), il velo scurisce (5,5): campiona dentro il dialogo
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

const salvaPng = async (fileNome, tema) => {
  const percorso = join(DEST, fileNome)
  const buf = await s.screenshotRaw()
  const g = await verificaTemaPrimaDiScrivere(fileNome, tema, buf)
  writeFileSync(percorso, buf)
  const r = spawnSync(MAGICK, [percorso, '-strip', percorso])
  if (r.status !== 0) throw new Error('magick -strip fallito su ' + percorso)
  log('OK', fileNome, `guardia[${tema}]: bodyLum=${g.bodyLum.toFixed(3)} pxLum=${g.pxLum.toFixed(3)}`)
}

/** Le linee L e R della colonna: 20 px per Computer (panel-edge), 24 per gli elenchi (12 del corpo + 12 della riga, DESIGN.md side-panel). */
const iniettaLineeLR = async (inset = 20) => {
  return s.eval(`
    const p = document.querySelector('[data-testid="bot-panel"]')
    if (!p) return false
    const r = p.getBoundingClientRect()
    const cs = getComputedStyle(p)
    const L = r.left + (parseFloat(cs.borderLeftWidth) || 0) + ${inset}
    const R = r.right - (parseFloat(cs.borderRightWidth) || 0) - ${inset}
    const mk = (id, x) => {
      const d = document.createElement('div')
      d.id = id
      d.style.cssText = 'position:fixed;top:0;bottom:0;left:' + x + 'px;width:1px;background:rgba(255,0,0,0.85);pointer-events:none;z-index:999999;'
      document.body.appendChild(d)
    }
    mk('gp-line-L', L)
    mk('gp-line-R', R)
    return true
  `)
}

const togliLineeLR = async () => {
  await s.eval(`document.getElementById('gp-line-L')?.remove(); document.getElementById('gp-line-R')?.remove(); return true`)
}

const scatto = async (nome, tema, { mantieniPuntatore = false, conLinee = false, inset = 20 } = {}) => {
  if (SOLO.length > 0 && !SOLO.includes(nome)) return
  await s.eval(`await document.fonts.ready; return true`)
  if (!mantieniPuntatore) {
    await s.eval(`document.activeElement?.blur?.(); return true`)
    await s.puntatoreNeutro()
  }
  await sleep(250)
  await salvaPng(`${TAG}-${nome}-${tema}.png`, tema)
  if (!PRIMA && conLinee) {
    if (await iniettaLineeLR(inset)) {
      await sleep(120)
      await salvaPng(`${TAG}-${nome}-${tema}-linee.png`, tema)
      await togliLineeLR()
    }
  }
}

let porta = null
try {
  porta = (await s.avvia()).porta
  await s.viewport(1280, 800)
  const { ctx } = await preparaDeterministica(s, { providerPort })
  await s.rpc(`settingsSet('sandbox.mode', 'box')`)
  await s.rpc(`settingsSet('sandbox.network', 'bridge')`)
  await seminaGerarchiaPannello(s, ctx, { urlOllama })
  await s.eval(`location.reload(); return true`)
  await s.attendi(`!!document.querySelector('aside nav')`, { entro: 12_000, motivo: 'app ricaricata' })
  await sleep(600)

  for (const tema of ['chiaro', 'scuro']) {
    await closeOverlays(s)
    await s.viewport(1280, 800)
    await s.tema(tema)

    // 1. riepilogo (i lavori del bot; il nome del file resta quello delle catture di docs)
    await OVERLAYS['pannello-attivita'](s)
    await s.attendi(`!!document.querySelector('[data-testid="bot-jobs"]')`, { entro: 6_000, motivo: 'i lavori del bot' })
    await s.attendiStabile('[data-testid="bot-jobs"]', { entro: 4_000 }).catch(() => undefined)
    await scatto('riepilogo', tema, { conLinee: true, inset: 16 })

    // 2. computer-comandi («Computer» è una scheda che si aggiunge da «+»)
    await aggiungiScheda(s, 'computer')
    await s.clic('bot-tab-computer')
    await s.attendi(`document.querySelectorAll('[data-testid="computer-panel"] header button').length >= 4`, { entro: 6_000, motivo: 'Computer' })
    await s.eval(`const b = [...document.querySelectorAll('[data-testid="computer-panel"] header button')].find((x) => (x.textContent ?? '').trim() === 'Comandi'); b?.click(); return !!b`)
    await s.attendi(`document.querySelectorAll('[data-testid="computer-panel"] [data-testid="activity-row"]').length >= 1`, { entro: 6_000, motivo: 'Comandi' })
    await scatto('computer-comandi', tema, { conLinee: true })

    // 3. voce-aperta (prima voce dei Comandi espansa)
    await s.eval(`document.querySelector('[data-testid="computer-panel"] [role="tabpanel"]:not([hidden]) [data-testid="activity-row"] button')?.click(); return true`)
    await s.attendi(`!!document.querySelector('[data-testid="computer-panel"] [role="tabpanel"]:not([hidden]) pre')`, { entro: 6_000, motivo: 'voce aperta' })
    await scatto('voce-aperta', tema, { conLinee: true })

    // 4. computer-file
    await s.eval(`const b = [...document.querySelectorAll('[data-testid="computer-panel"] header button')].find((x) => (x.textContent ?? '').trim() === 'File'); b?.click(); return !!b`)
    await s.attendi(`document.querySelectorAll('[data-testid="computer-panel"] [role="tabpanel"]:not([hidden]) [data-testid="computer-file"]').length >= 1`, { entro: 6_000, motivo: 'File' })
    await scatto('computer-file', tema, { conLinee: true })

    // 4b. computer-terminale (G7.2): il terminale (xterm) con i bordi su L e R
    await s.eval(`const b = [...document.querySelectorAll('[data-testid="computer-panel"] header button')].find((x) => (x.textContent ?? '').trim() === 'Terminale'); b?.click(); return !!b`)
    await s.attendi(`!!document.querySelector('[data-testid="computer-panel"] .xterm')`, { entro: 6_000, motivo: 'xterm montato' })
    await sleep(400)
    await scatto('computer-terminale', tema, { conLinee: true })

    // 4c. computer-schermo (G7.2): la testata da L a R e il posto dell'immagine fra L e R
    await s.eval(`const b = [...document.querySelectorAll('[data-testid="computer-panel"] header button')].find((x) => (x.textContent ?? '').trim() === 'Schermo'); b?.click(); return !!b`)
    await s.attendi(`!!document.querySelector('[data-testid="bot-screen-view"]')`, { entro: 6_000, motivo: 'schermo del bot montato' })
    await sleep(400)
    await scatto('computer-schermo', tema, { conLinee: true })

    // 5. libreria (la scheda Artefatti)
    await OVERLAYS['pannello-libreria'](s)
    await scatto('libreria', tema, { conLinee: true, inset: 24 })

    // 6. menu-altro (⋯ aperto)
    await closeOverlays(s)
    await OVERLAYS['pannello-menu-altro'](s)
    await scatto('menu-altro', tema, { mantieniPuntatore: true, conLinee: true })

    // 7. menu-modello (menu del modello aperto)
    await closeOverlays(s)
    await OVERLAYS['pannello-menu-modello'](s)
    await sleep(300)
    await scatto('menu-modello', tema, { mantieniPuntatore: true, conLinee: true })

    // 8. chat-avvii & 9. chat-avvii-hover (G6)
    await closeOverlays(s)
    await s.attendi(`!!document.querySelector('[data-testid="system-events-group"]')`, { entro: 6_000, motivo: 'gruppo avvii' })
    await s.eval(`document.querySelector('[data-testid="system-events-group"]')?.scrollIntoView({ block: 'center' }); return true`)
    await sleep(250)
    await scatto('chat-avvii', tema)

    const ptAvvii = await s.eval(`
      const t = document.querySelector('[data-testid="system-events-toggle"]')
      if (!t) return null
      const r = t.getBoundingClientRect()
      return { x: Math.round(r.left + Math.min(50, r.width / 2)), y: Math.round(r.top + r.height / 2) }
    `)
    if (!ptAvvii) throw new Error('system-events-toggle non trovato')
    await s.mouse({ type: 'mouseMoved', x: ptAvvii.x, y: ptAvvii.y, button: 'none', buttons: 0 })
    await sleep(300)
    await scatto('chat-avvii-hover', tema, { mantieniPuntatore: true })
  }

  log('fine catture')
} finally {
  const esito = await s.fine({ porta }).catch((e) => ({ errore: e.message }))
  modello.chiudi()
  await servizio.chiudi().catch(() => undefined)
  if (esito?.errore) log('KO pulizia:', esito.errore)
  if (esito?.tentativiLocali?.length) log('KO I1 (servizi locali veri toccati):', messaggioTentativiLocali(esito.tentativiLocali))
  if (esito?.llamaDellaCorsa?.length) log('KO I2 (llama-server rimasti vivi):', messaggioLlamaServer(esito.llamaDellaCorsa))
}
