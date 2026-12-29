#!/usr/bin/env node
// Catture della fase comandi leggibili (chiaro e scuro, 1440×900, guardia tema
// BC7) in docs/catture/comandi/. Dati temporanei da scene.mjs, CLI container
// finta, nessuna rete fuori da 127.0.0.1.
//
//   node scripts/fase-comandi-leggibili-catture.mjs --prima   prima-comandi · prima-comandi-aperto · prima-comandi-errori · prima-riepilogo
//   node scripts/fase-comandi-leggibili-catture.mjs           dopo-… (le stesse quattro scene)
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { avviaSonda, ROOT, messaggioTentativiLocali, messaggioLlamaServer } from './lib/sonda.mjs'
import {
  preparaDeterministica, closeOverlays, OVERLAYS, ISTANTE_FERMO, aggiungiScheda,
  COMANDI_LEGGIBILI_DATI, seminaComandiLeggibili
} from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'

const PREFIX = 'sandbot-comandi-leggibili-catture'
const MAGICK = '/opt/homebrew/bin/magick'
const DEST = join(ROOT, 'docs', 'catture', 'comandi')
const TAG = process.argv.includes('--prima') ? 'prima' : 'dopo'
const T0 = Date.now()
const log = (...a) => console.log('[comandi-catture]', `+${((Date.now() - T0) / 1000).toFixed(1)}s`, ...a)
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
const fakeCli = join(s.tmp, 'container')
const fakeCliLog = join(s.tmp, 'container.log')
writeFileSync(fakeCli, `#!/bin/sh\nexec "${process.execPath}" "${fakeCliSrc}" "$@"\n`)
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
    return { bg, lum: (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255, pt: { x: 5, y: 5 } }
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

const apriSchedaPannello = async (tabId) => {
  const aperto = await s.eval(`return !!document.querySelector('[data-testid="bot-panel"]')`)
  if (!aperto) {
    await s.clicAria('Mostra il pannello del bot')
    await s.attendi(`!!document.querySelector('[data-testid="bot-panel"]')`, { entro: 6_000, motivo: 'il pannello del bot si apra' })
  }
  // le schede oltre «Lavori» si aggiungono da «+» (e restano finché l'app non si ricarica)
  await aggiungiScheda(s, tabId.replace(/^bot-tab-/, ''))
  await s.clic(tabId)
  await s.attendiStabile('[data-testid="bot-panel"]', { entro: 4_000 }).catch(() => undefined)
}

const apriComandi = async () => {
  await apriSchedaPannello('bot-tab-computer')
  await s.attendi(`!!document.querySelector('[data-testid="computer-panel"]')`, { entro: 6_000, motivo: 'la scheda Computer si apra' })
  await s.eval(`
    const b = [...document.querySelectorAll('[data-testid="computer-panel"] header button')]
      .find((x) => (x.textContent ?? '').trim() === 'Comandi')
    b?.click()
    return !!b
  `)
  await s.attendi(`document.querySelectorAll('[data-testid="computer-panel"] [data-testid="activity-row"]').length >= 1`, { entro: 8_000, motivo: 'righe Comandi' })
  await sleep(300)
}

const D = COMANDI_LEGGIBILI_DATI

let porta = null
try {
  porta = (await s.avvia()).porta
  await s.viewport(1440, 900)
  const { ctx } = await preparaDeterministica(s, { providerPort })
  await s.rpc(`settingsSet('sandbox.mode', 'box')`)
  await s.rpc(`settingsSet('sandbox.network', 'bridge')`)
  seminaComandiLeggibili(s, ctx)
  await s.eval(`location.reload(); return true`)
  await s.attendi(`!!document.querySelector('aside nav')`, { entro: 12_000, motivo: 'app ricaricata' })
  await sleep(600)

  for (const tema of ['chiaro', 'scuro']) {
    await closeOverlays(s)
    await s.tema(tema)
    await s.clicRigaBarra(ctx.mainName)
    await sleep(250)

    // 1. comandi (scheda Comandi)
    await apriComandi()
    await scatto('comandi', tema)

    // 2. comandi-aperto (voce con comando lungo aperta)
    await s.eval(`
      const panel = document.querySelector('[data-testid="computer-panel"]')
      const rows = [...(panel?.querySelectorAll('[data-testid="activity-row"]') ?? [])]
      const target = rows.find((r) => {
        const t = r.textContent ?? ''
        return t.includes(${JSON.stringify(D.longDescription)}) || t.includes('ricerca-subito-v7-special.html')
      })
      target?.querySelector('button')?.click()
      return !!target
    `)
    await sleep(350)
    await scatto('comandi-aperto', tema)

    // 3. comandi-errori (l'interruttore «Solo errori» acceso — C8.3: è nella riga delle sotto-schede,
    //    l'header del Computer; prima della correzione era la pillola di una terza riga, nel corpo)
    await s.eval(`
      const panel = document.querySelector('[data-testid="computer-panel"]')
      const btn = [...(panel?.querySelectorAll('button') ?? [])]
        .find((b) => !b.closest('[data-testid="activity-row"]') && /^Solo errori\\b/i.test((b.textContent ?? '').trim()))
      btn?.click()
      return !!btn
    `)
    await sleep(300)
    await scatto('comandi-errori', tema)

    // Spegne l'interruttore (prima della correzione: la pillola «Tutto»)
    await s.eval(`
      const panel = document.querySelector('[data-testid="computer-panel"]')
      const btns = [...(panel?.querySelectorAll('button') ?? [])].filter((b) => !b.closest('[data-testid="activity-row"]'))
      const allBtn = btns.find((b) => /^Tutto\\b/i.test((b.textContent ?? '').trim()))
      const errBtn = btns.find((b) => /^Solo errori\\b/i.test((b.textContent ?? '').trim()))
      if (allBtn) allBtn.click()
      else if (errBtn?.getAttribute('aria-pressed') === 'true') errBtn.click()
      return Boolean(allBtn ?? errBtn)
    `)
    await sleep(150)

    // 4. riepilogo (i lavori del bot: la colonna non elenca più i comandi; il nome del file resta quello delle catture di docs)
    await apriSchedaPannello('bot-tab-activity')
    await s.attendi(`!!document.querySelector('[data-testid="bot-jobs"]')`, { entro: 6_000, motivo: 'la colonna dei lavori' })
    await s.attendiStabile('[data-testid="bot-jobs"]', { entro: 4_000 }).catch(() => undefined)
    await sleep(250)
    await scatto('riepilogo', tema)
  }

  log('OK tutte le catture', TAG)
} finally {
  const esito = await s.fine({ porta }).catch((e) => ({ errore: e.message }))
  modello.chiudi()
  await servizio.chiudi().catch(() => undefined)
  if (esito?.errore) log('KO pulizia:', esito.errore)
  if (esito?.tentativiLocali?.length) log('KO I1 (servizi locali veri toccati):', messaggioTentativiLocali(esito.tentativiLocali))
  if (esito?.llamaDellaCorsa?.length) log('KO I2 (llama-server rimasti vivi):', messaggioLlamaServer(esito.llamaDellaCorsa))
}
