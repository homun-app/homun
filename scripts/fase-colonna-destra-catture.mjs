#!/usr/bin/env node
// Catture della fase colonna-destra (chiaro e scuro, 1440x900, guardia tema BC7)
// in docs/catture/colonna-destra/. Nessuna rete fuori da 127.0.0.1.
//
//   node scripts/fase-colonna-destra-catture.mjs --prima
//   node scripts/fase-colonna-destra-catture.mjs --dopo
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { avviaSonda, ROOT, messaggioTentativiLocali, messaggioLlamaServer } from './lib/sonda.mjs'
import { preparaDeterministica, withDb, aggiungiScheda } from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'

const PREFIX = 'sandbot-colonna-destra-catture'
const MAGICK = '/opt/homebrew/bin/magick'
const DEST = join(ROOT, 'docs', 'catture', 'colonna-destra')
const MODE_PRIMA = process.argv.includes('--prima')
const T0 = Date.now()
const log = (...a) => console.log('[colonna-destra-catture]', `+${((Date.now() - T0) / 1000).toFixed(1)}s`, ...a)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

mkdirSync(DEST, { recursive: true })

const modello = modelloFinto()
const servizio = ollamaFinto()
const providerPort = await modello.avvia()
const urlOllama = await servizio.avvia()

const s = await avviaSonda({
  prefix: PREFIX,
  log,
  envExtra: { SANDBOT_TEST_LOCAL_LLM_URLS: `ollama=${urlOllama}` }
})

const seminaDatiColonnaDestra = async (ctx) => {
  const now = Date.now()
  const batchId = 'batch-cd-1'
  withDb(s, (db) => {
    // 2 aiutanti di oggi: uno finito, uno che lavora
    const insAgent = db.prepare(`
      INSERT OR REPLACE INTO agents (id, name, description, provider_id, model, status, unread, created_at, created_by, section, parent_id, avatar)
      VALUES (?, ?, '', NULL, NULL, ?, 0, ?, 'agent', '', ?, ?)
    `)
    const insSub = db.prepare(`
      INSERT OR REPLACE INTO subagents (id, parent_id, parent_task_id, batch_id, title, brief, status, summary, report_path, contaminated, untrusted, automatic, woken, sealed, created_at, started_at, finished_at, deadline_at)
      VALUES (?, ?, NULL, ?, ?, ?, ?, ?, NULL, 0, 0, 0, 0, 1, ?, ?, ?, ?)
    `)
    insAgent.run('sub_cd000001', 'Confronto tariffe treni', 'idle', now - 600_000, ctx.mainBot.id, JSON.stringify({ family: 'h-creature', color: 'c2' }))
    insSub.run('sub_cd000001', ctx.mainBot.id, batchId, 'Confronto tariffe treni', 'Confronta i prezzi Frecciarossa e Italo', 'done', 'Trovate 3 opzioni convenienti.', now - 600_000, now - 590_000, now - 120_000, now + 3_600_000)

    insAgent.run('sub_cd000002', 'Controllo orari musei', 'running', now - 90_000, ctx.mainBot.id, JSON.stringify({ family: 'h-robo', color: 'c4' }))
    insSub.run('sub_cd000002', ctx.mainBot.id, batchId, 'Controllo orari musei', 'Verifica gli orari del Museo Egizio', 'running', null, now - 90_000, now - 85_000, null, now + 3_600_000)

    // 6 comandi in shell_jobs (4 ok, 1 fallito, 1 in corso)
    const insJob = db.prepare(`
      INSERT OR REPLACE INTO shell_jobs (id, agent_id, command, secret_names, mode, pid, log_path, started_at, status, exit_code, finished_at, awaited, notified)
      VALUES (?, ?, ?, '[]', 'host', NULL, '', ?, ?, ?, ?, 0, 0)
    `)
    const jobs = [
      ['sh-cd-1', 'git status --short', now - 900_000, 'done', 0, now - 898_000],
      ['sh-cd-2', 'ls -la workspace/', now - 720_000, 'done', 0, now - 719_000],
      ['sh-cd-3', 'rg -n "Museo Egizio" docs/', now - 540_000, 'done', 0, now - 538_000],
      ['sh-cd-4', 'python3 scripts/estrai_prezzi.py', now - 360_000, 'done', 0, now - 350_000],
      ['sh-cd-5', 'curl -sf https://esempio.invalid/orari', now - 180_000, 'done', 1, now - 175_000],
      ['sh-cd-6', 'npm run build -- --watch', now - 30_000, 'running', null, null]
    ]
    for (const [id, cmd, st, status, code, fin] of jobs) {
      insJob.run(id, ctx.mainBot.id, cmd, st, status, code, fin)
    }

    // 1 routine attiva (prossima entro 24h)
    db.prepare(`
      INSERT INTO routines (agent_id, title, prompt, schedule, enabled, last_run, created_at, description, timezone, provenance)
      VALUES (?, 'Rassegna mattutina', 'Riepiloga le novità di oggi', '0 9 * * *', 1, NULL, ?, '', '', 'user')
    `).run(ctx.mainBot.id, now - 86_400_000)

    // 2 lavori di oggi
    const insTask = db.prepare(`
      INSERT INTO tasks (agent_id, title, status, created_at, updated_at, summary, untrusted, automatic)
      VALUES (?, ?, 'done', ?, ?, '', 0, 0)
    `)
    insTask.run(ctx.mainBot.id, 'Preventivo weekend Torino', now - 1_800_000, now - 900_000)
    insTask.run(ctx.mainBot.id, 'Controllo meteo sabato', now - 3_600_000, now - 3_000_000)
  })
}

const verificaTemaPrimaDiScrivere = async (fileNome, tema, pngBuf) => {
  const bodyLum = await s.eval(`
    const bg = getComputedStyle(document.body).backgroundColor
    const c = document.createElement('canvas')
    c.width = 1; c.height = 1
    const ctx = c.getContext('2d')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, 1, 1)
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
    return { bg, lum: (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 }
  `)
  const tmpPng = join(s.tmp, 'guardia-tema.png')
  writeFileSync(tmpPng, pngBuf)
  const px = spawnSync(MAGICK, [tmpPng, '-crop', '1x1+5+5', '+repage', '-format', '%[fx:luminance]', 'info:'], { encoding: 'utf8' })
  if (px.status !== 0) throw new Error(`BC7 guardia magick fallita su ${fileNome}: ${px.stderr}`)
  const pxLum = Number.parseFloat((px.stdout ?? '').trim())
  const ok = tema === 'scuro'
    ? (bodyLum.lum < 0.25 && pxLum < 0.25)
    : (bodyLum.lum > 0.75 && pxLum > 0.75)
  if (!ok) {
    throw new Error(`BC7 guardia tema FALLITA su ${fileNome} (atteso ${tema}): bodyLum=${bodyLum.lum.toFixed(3)} (${bodyLum.bg}), pxLum=${pxLum.toFixed(3)}`)
  }
  return { bodyLum: bodyLum.lum, pxLum }
}

const scatto = async (nome, tema) => {
  await s.tema(tema)
  await sleep(350)
  await s.eval(`await document.fonts.ready; return true`)
  await s.eval(`document.activeElement?.blur?.(); return true`)
  await sleep(150)
  const fileNome = `${nome}-${tema}.png`
  const percorso = join(DEST, fileNome)
  const buf = await s.screenshotRaw()
  const g = await verificaTemaPrimaDiScrivere(fileNome, tema, buf)
  writeFileSync(percorso, buf)
  const r = spawnSync(MAGICK, [percorso, '-strip', percorso])
  if (r.status !== 0) throw new Error('magick -strip fallito su ' + percorso)
  log('OK', fileNome, `guardia[${tema}]: bodyLum=${g.bodyLum.toFixed(3)} pxLum=${g.pxLum.toFixed(3)}`)
}

const apriPannelloBot = async () => {
  const aperto = await s.eval(`return !!document.querySelector('[data-testid="bot-panel"]')`)
  if (!aperto) {
    await s.eval(`
      const btn = [...document.querySelectorAll('button')].find((b) =>
        (b.getAttribute('aria-label') ?? '').includes('pannello del bot') ||
        (b.getAttribute('title') ?? '').includes('pannello del bot')
      )
      btn?.click()
      return !!btn
    `)
    await s.attendi(`!!document.querySelector('[data-testid="bot-panel"]')`, { entro: 6_000, motivo: 'pannello bot aperto' })
  }
  await sleep(250)
}

const ricarica = async () => {
  await s.eval(`location.reload(); return true`)
  await s.attendi(`!!document.querySelector('aside nav')`, { entro: 12_000, motivo: 'app ricaricata' })
  await sleep(400)
}

let porta = null
try {
  const avvio = await s.avvia()
  porta = avvio.porta
  const { ctx } = await preparaDeterministica(s, { providerPort })
  await seminaDatiColonnaDestra(ctx)
  await ricarica()

  await s.viewport(1440, 900, { scala: 1 })
  await s.eval(`window.dispatchEvent(new Event('resize')); return true`)
  await sleep(300)

  if (MODE_PRIMA) {
    await apriPannelloBot()
    await s.attendi(`!!document.querySelector('[data-testid="bot-jobs"] [data-testid="bot-group-working"]')`, { entro: 5_000, motivo: 'contenuto pannello' })
    await sleep(350)
    await scatto('prima-riepilogo', 'chiaro')
    await scatto('prima-riepilogo', 'scuro')
  } else {
    // 1. dopo-riepilogo (i lavori del bot: il nome del file resta quello delle catture di docs)
    await apriPannelloBot()
    // the column says what the bot does through its jobs: the helper at work is under «In corso»
    await s.attendi(`!!document.querySelector('[data-testid="bot-jobs"] [data-testid="bot-group-working"]')`, { entro: 6_000, motivo: 'i lavori del bot' })
    await sleep(350)
    await scatto('dopo-riepilogo', 'chiaro')
    await scatto('dopo-riepilogo', 'scuro')

    // 2. dopo-gruppi-chiusi (every group of the jobs folded: «In corso» and «Finiti»)
    await s.eval(`
      for (const b of document.querySelectorAll('[data-testid="bot-jobs"] [data-testid^="bot-group-"] button[aria-expanded]')) {
        if (b.getAttribute('aria-expanded') === 'true') b.click()
      }
      return true
    `)
    await sleep(250)
    await scatto('dopo-gruppi-chiusi', 'chiaro')
    await scatto('dopo-gruppi-chiusi', 'scuro')
    // riapriamo per il resto
    await s.eval(`
      for (const b of document.querySelectorAll('[data-testid="bot-jobs"] [data-testid^="bot-group-"] button[aria-expanded]')) {
        if (b.getAttribute('aria-expanded') === 'false') b.click()
      }
      return true
    `)
    await sleep(200)

    // 3. dopo-computer-comandi («Computer» è una scheda che si aggiunge da «+»)
    await aggiungiScheda(s, 'computer')
    await s.clic('bot-tab-computer')
    await s.attendi(`!!document.querySelector('[data-testid="computer-panel"]')`, { entro: 6_000, motivo: 'scheda Computer' })
    await s.eval(`
      const btn = [...document.querySelectorAll('[data-testid="computer-panel"] header button')].find((b) => (b.textContent ?? '').trim() === 'Comandi')
      btn?.click()
      return !!btn
    `)
    await sleep(350)
    await scatto('dopo-computer-comandi', 'chiaro')
    await scatto('dopo-computer-comandi', 'scuro')

    // 4. dopo-squadra
    await s.eval(`
      const btn = [...document.querySelectorAll('aside nav button')].find((b) => (b.textContent ?? '').includes(${JSON.stringify(ctx.teamName)}))
      btn?.click()
      return !!btn
    `)
    await s.attendi(`!!document.querySelector('form textarea')`, { entro: 6_000, motivo: 'chat squadra' })
    await sleep(250)
    const teamPanelOpen = await s.eval(`return !!document.querySelector('[data-testid="team-overview"]')`)
    if (!teamPanelOpen) {
      await s.eval(`
        const btn = [...document.querySelectorAll('button')].find((b) =>
          (b.getAttribute('aria-label') ?? '').toLowerCase().includes('membri') ||
          (b.getAttribute('title') ?? '').toLowerCase().includes('membri') ||
          (b.getAttribute('aria-label') ?? '').includes('pannello')
        )
        btn?.click()
        return !!btn
      `)
      await s.attendi(`!!document.querySelector('[data-testid="team-overview"]')`, { entro: 6_000, motivo: 'pannello membri' })
    }
    await sleep(350)
    await scatto('dopo-squadra', 'chiaro')
    await scatto('dopo-squadra', 'scuro')

    // 5. dopo-ti-aspetta (il bot che aspetta: il suo lavoro sotto «Aspetta te»)
    withDb(s, (db) => {
      db.prepare(`UPDATE agents SET status = 'paused-for-approval' WHERE id = ?`).run(ctx.mainBot.id)
    })
    await ricarica()
    await s.viewport(1440, 900, { scala: 1 })
    await s.eval(`window.dispatchEvent(new Event('resize')); return true`)
    await sleep(250)
    await apriPannelloBot()
    await s.eval(`
      const tab = document.querySelector('[data-testid="bot-tab-activity"]')
      tab?.closest('button')?.click() ?? tab?.click()
      return true
    `)
    await s.attendi(`!!document.querySelector('[data-testid="bot-group-waiting"]')`, { entro: 6_000, motivo: 'il lavoro che aspetta te' })
    await sleep(350)
    await scatto('dopo-ti-aspetta', 'chiaro')
    await scatto('dopo-ti-aspetta', 'scuro')
  }
} finally {
  const esito = await s.fine({ porta }).catch((e) => ({ errore: e.message }))
  modello.chiudi()
  await servizio.chiudi().catch(() => undefined)
  if (esito?.tentativiLocali?.length) log('ATTENZIONE I1:', messaggioTentativiLocali(esito.tentativiLocali))
  if (esito?.llamaDellaCorsa?.length) log('ATTENZIONE I2:', messaggioLlamaServer(esito.llamaDellaCorsa))
  if ((esito?.conteggio ?? 0) > 0) log('ATTENZIONE temporanee:', JSON.stringify(esito.cartelleRimaste))
}
