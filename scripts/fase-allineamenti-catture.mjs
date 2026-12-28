#!/usr/bin/env node
// Catture della fase allineamenti (chiaro e scuro, 1440×900, guardia tema BC7)
// in docs/catture/allineamenti/. Dati temporanei, CLI container finta, nessuna
// rete fuori da 127.0.0.1.
//
//   node scripts/fase-allineamenti-catture.mjs --prima   prima-barra-squadra · prima-computer-schede · prima-libreria-hover · prima-barra-utente
//   node scripts/fase-allineamenti-catture.mjs           dopo-… (le stesse quattro scene)
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { avviaSonda, ROOT, messaggioTentativiLocali, messaggioLlamaServer } from './lib/sonda.mjs'
import { preparaDeterministica, withDb, closeOverlays, OVERLAYS, ISTANTE_FERMO, aggiungiScheda } from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'

const PREFIX = 'sandbot-allineamenti-catture'
const MAGICK = '/opt/homebrew/bin/magick'
const DEST = join(ROOT, 'docs', 'catture', 'allineamenti')
const TAG = process.argv.includes('--prima') ? 'prima' : 'dopo'
const T0 = Date.now()
const log = (...a) => console.log('[allineamenti-catture]', `+${((Date.now() - T0) / 1000).toFixed(1)}s`, ...a)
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

const scatto = async (nome, tema, { mantieniPuntatore = false } = {}) => {
  await s.eval(`await document.fonts.ready; return true`)
  await s.eval(`document.activeElement?.blur?.(); return true`)
  if (!mantieniPuntatore) await s.puntatoreNeutro()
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
  await s.rpc(`settingsSet('sandbox.mode', 'box')`)
  await s.rpc(`settingsSet('sandbox.network', 'bridge')`)
  withDb(s, (db) => {
    const insJob = db.prepare(`
      INSERT OR REPLACE INTO shell_jobs (id, agent_id, command, secret_names, mode, pid, log_path, started_at, status, exit_code, finished_at, awaited, notified)
      VALUES (?, ?, ?, '[]', 'box', NULL, '', ?, ?, ?, ?, 0, 0)
    `)
    const jobs = [
      ['sh-all-1', 'git status --short', ISTANTE_FERMO - 900_000, 'done', 0, ISTANTE_FERMO - 898_000],
      ['sh-all-2', 'ls -la workspace/', ISTANTE_FERMO - 600_000, 'done', 0, ISTANTE_FERMO - 599_000],
      ['sh-all-3', 'rg -n "Museo Egizio" docs/', ISTANTE_FERMO - 300_000, 'done', 0, ISTANTE_FERMO - 298_000],
      ['sh-all-4', 'python3 scripts/estrai_prezzi.py', ISTANTE_FERMO - 60_000, 'done', 0, ISTANTE_FERMO - 55_000]
    ]
    for (const [id, cmd, st, status, code, fin] of jobs) {
      insJob.run(id, ctx.mainBot.id, cmd, st, status, code, fin)
    }
  })
  await s.eval(`location.reload(); return true`)
  await s.attendi(`!!document.querySelector('aside nav')`, { entro: 12_000, motivo: 'app ricaricata' })
  await sleep(600)

  for (const tema of ['chiaro', 'scuro']) {
    await closeOverlays(s)
    await s.tema(tema)

    // 1. barra-squadra (la squadra aperta)
    await s.eval(`
      const b = document.querySelector('[data-group="${ctx.group.id}"] button[aria-expanded]')
      if (b && b.getAttribute('aria-expanded') !== 'true') b.click()
      return !!b
    `)
    await sleep(350)
    await scatto('barra-squadra', tema)

    // 2. computer-schede (scheda Computer → Comandi)
    await OVERLAYS['pannello-computer'](s)
    await s.eval(`
      const b = [...document.querySelectorAll('[data-testid="computer-panel"] header button')].find((x) => (x.textContent ?? '').trim() === 'Comandi')
      b?.click()
      return !!b
    `)
    await s.attendi(`document.querySelectorAll('[data-testid="computer-panel"] [data-testid="activity-row"]').length >= 1`, { entro: 6_000, motivo: 'righe Comandi' })
    await sleep(300)
    await scatto('computer-schede', tema)

    // 3. libreria-hover (una riga in hover; la scheda Artefatti si aggiunge da «+» — il nome del file resta quello delle catture di docs)
    await OVERLAYS['pannello-libreria'](s)
    await s.attendi(`document.querySelectorAll('[data-testid="bot-library"] button').length >= 4`, { entro: 6_000, motivo: 'righe Artefatti' })
    await sleep(250)
    const pt = await s.eval(`
      const lib = document.querySelector('[data-testid="bot-library"]')
      const rowBtn = [...(lib?.querySelectorAll('button') ?? [])].find((b) => b.textContent.trim().length > 0)
      if (!rowBtn) return null
      const r = rowBtn.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    `)
    if (!pt) throw new Error('riga Libreria non trovata per libreria-hover')
    await s.mouse({ type: 'mouseMoved', x: Math.round(pt.x), y: Math.round(pt.y), button: 'none', buttons: 0 })
    await sleep(300)
    await scatto('libreria-hover', tema, { mantieniPuntatore: true })

    // 4. barra-utente (il fondo della barra)
    await closeOverlays(s)
    await sleep(250)
    await scatto('barra-utente', tema)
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
