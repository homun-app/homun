#!/usr/bin/env node
// Catture della fase aspetto (chiaro e scuro, 1440×900, guardia tema BC7)
// in docs/catture/aspetto/: prima-finestra (tappa 1) e le cinque «dopo» della
// spec (tappa 2). Nessuna rete fuori da 127.0.0.1, CLI container finta.
//
//   node scripts/fase-aspetto-catture.mjs --prima      (tappa 1: prima-finestra)
//   node scripts/fase-aspetto-catture.mjs              (tappa 2: le cinque «dopo»)
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { avviaSonda, ROOT, messaggioTentativiLocali, messaggioLlamaServer } from './lib/sonda.mjs'
import { preparaDeterministica, withDb, ISTANTE_FERMO } from './lib/scene.mjs'
import { findProbeDaemons } from './lib/probe-daemons.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'

const PREFIX = 'sandbot-aspetto-catture'
const MAGICK = '/opt/homebrew/bin/magick'
const DEST = join(ROOT, 'docs', 'catture', 'aspetto')
const MODE_PRIMA = process.argv.includes('--prima')
const T0 = Date.now()
const log = (...a) => console.log('[aspetto-catture]', `+${((Date.now() - T0) / 1000).toFixed(1)}s`, ...a)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const MIN = 60_000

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

const seminaDatiAspetto = async (ctx) => {
  const now = ISTANTE_FERMO
  withDb(s, (db) => {
    db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run(
      'models.main',
      JSON.stringify({ providerId: 'finto', model: 'glm-5.3-flash', thinking: null })
    )
    db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run(
      'sandbox.mode',
      JSON.stringify('box')
    )
    db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run(
      'box.setup',
      JSON.stringify({
        phase: 'ready',
        bytes: null,
        total: null,
        buildPhase: null,
        error: null,
        startedAt: now - 30 * MIN,
        neededBytes: null,
        skipped: [],
        phaseStartedAt: null
      })
    )
    // principale fermo, segue il modello principale (glm-5.3-flash), senza comandi/routine/lavori
    db.prepare('UPDATE agents SET provider_id = NULL, model = NULL, status = ?, unread = 0, created_at = ? WHERE id = ?')
      .run('idle', now - 3 * 86_400_000, ctx.mainBot.id)
    db.prepare('DELETE FROM shell_jobs WHERE agent_id = ?').run(ctx.mainBot.id)
    db.prepare('DELETE FROM routines WHERE agent_id = ?').run(ctx.mainBot.id)
    db.prepare('DELETE FROM tasks WHERE agent_id = ?').run(ctx.mainBot.id)
    db.prepare('DELETE FROM subagents WHERE parent_id = ?').run(ctx.mainBot.id)

    const ins = db.prepare(`
      INSERT OR REPLACE INTO agents (id, name, description, provider_id, model, status, unread, created_at, section, avatar)
      VALUES (?, ?, ?, 'finto', 'glm-5.3-flash', ?, ?, ?, ?, ?)
    `)
    // 3 bot fissati: lavora, aspetta te, finito con risposta da leggere
    ins.run('agent_asp_lavora', 'Analisi', 'bot che lavora', 'thinking', 0, now - 5 * MIN, '', JSON.stringify({ family: 'h-creature', color: 'c4' }))
    ins.run('agent_asp_aspetta', 'Fatture', 'bot che aspetta te', 'paused-for-approval', 0, now - 12 * MIN, '', JSON.stringify({ family: 'h-creature', color: 'c1' }))
    ins.run('agent_asp_finito', 'Rassegna', 'bot finito con risposta da leggere', 'idle', 1, now - 25 * MIN, '', JSON.stringify({ family: 'h-creature', color: 'c3' }))
    // sezione con nome aperta con 2 bot fermi
    ins.run('agent_asp_sec1', 'Concorrenti', 'bot in sezione Ricerche', 'idle', 0, now - 40 * MIN, 'Ricerche', JSON.stringify({ family: 'h-creature', color: 'c2' }))
    ins.run('agent_asp_sec2', 'Mercato', 'bot in sezione Ricerche', 'idle', 0, now - 55 * MIN, 'Ricerche', JSON.stringify({ family: 'h-creature', color: 'c6' }))

    db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run(
      'sidebar.pins',
      JSON.stringify([`a:${ctx.mainBot.id}`, 'a:agent_asp_lavora', 'a:agent_asp_aspetta', 'a:agent_asp_finito'])
    )
    db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run(
      'sidebar.sectionOrder',
      JSON.stringify(['s:Ricerche', 'teams', 'bots'])
    )
  })
}

/**
 * Il daemon legge box.setup UNA volta sola, al suo avvio (createBoxSetup):
 * perché il computer risulti «pronto» (fase ready) deve ripartire DOPO la
 * semina. Si chiude solo il daemon di QUESTA corsa (prefisso della sua
 * cartella dati, letto dall'ambiente): il client dell'app lo riavvia da
 * solo alla riconnessione. Poi gli stati dei bot si riaffermano nel DB.
 */
const riavviaDaemon = async () => {
  const trovati = findProbeDaemons(`${PREFIX}-`)
  for (const d of trovati) { try { process.kill(d.pid, 'SIGTERM') } catch { /* già via */ } }
  await s.attendi(
    `await window.sandbot.listAgents().then((a) => Array.isArray(a) && a.length > 0).catch(() => false)`,
    { entro: 45_000, motivo: 'il daemon è ripartito e l\'app è riconnessa' }
  )
  const fase = await s.rpc(`boxSetupState()`).then((r) => r?.phase ?? null).catch(() => null)
  if (fase !== 'ready') throw new Error(`box.setup dopo il riavvio del daemon: ${fase} (atteso «ready»)`)
  log(`daemon riavviato (${trovati.length} chiusi): box.setup = ${fase}`)
}

/** Gli stati dei bot (lavora, aspetta te, finito): riaffermati DOPO il riavvio del daemon, che li può riportare a idle. */
const statiDeiBot = (ctx) => withDb(s, (db) => {
  db.prepare('UPDATE agents SET status = ? WHERE id = ?').run('idle', ctx.mainBot.id)
  db.prepare('UPDATE agents SET status = ? WHERE id = ?').run('thinking', 'agent_asp_lavora')
  db.prepare('UPDATE agents SET status = ? WHERE id = ?').run('paused-for-approval', 'agent_asp_aspetta')
  db.prepare('UPDATE agents SET status = ?, unread = ? WHERE id = ?').run('idle', 1, 'agent_asp_finito')
})

/** Le sezioni della scena: «Ricerche» APERTA (con le sue 2 righe), «Team» e «Bot» CHIUSE una sotto l'altra. */
const statoSezioni = () => s.eval(`
  localStorage.setItem('sandbot:sidebar.sectionOpen.group.section.Ricerche', '1')
  localStorage.setItem('sandbot:sidebar.sectionOpen.group.teams', '0')
  localStorage.setItem('sandbot:sidebar.sectionOpen.group.bots', '0')
  return true
`)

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

/** `puntatore`: il punto su cui il mouse sta PASSANDO nella cattura (dopo-hover) — riportato lì dopo lo spot neutro. */
const scatto = async (nome, tema, puntatore = null) => {
  await s.tema(tema)
  await sleep(350)
  await s.eval(`await document.fonts.ready; return true`)
  await s.eval(`document.activeElement?.blur?.(); return true`)
  await s.puntatoreNeutro()
  if (puntatore) await s.mouse({ type: 'mouseMoved', x: puntatore.x, y: puntatore.y, button: 'none', buttons: 0 })
  await sleep(puntatore ? 400 : 150)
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
  await sleep(300)
}

const ricarica = async () => {
  await s.eval(`location.reload(); return true`)
  await s.attendi(`!!document.querySelector('aside nav')`, { entro: 12_000, motivo: 'app ricaricata' })
  await sleep(450)
}

let porta = null
try {
  const avvio = await s.avvia()
  porta = avvio.porta
  const { ctx } = await preparaDeterministica(s, { providerPort })
  await seminaDatiAspetto(ctx)
  await riavviaDaemon()
  await statiDeiBot(ctx)
  await statoSezioni()
  await ricarica()

  await s.viewport(1440, 900, { scala: 1 })
  await s.eval(`window.dispatchEvent(new Event('resize')); return true`)
  await sleep(300)

  // assicura selezione sul principale e pannello aperto sui lavori (Lavori)
  await s.eval(`
    document.querySelector('[data-agent="${ctx.mainBot.id}"] button')?.click()
    return true
  `)
  await sleep(250)
  await apriPannelloBot()
  await s.attendi(`!!document.querySelector('[data-testid="bot-panel"][aria-label="${ctx.mainName}"] [data-testid="bot-jobs"]')`, { entro: 6_000, motivo: 'la colonna dei lavori del principale' })
  await sleep(350)

  if (MODE_PRIMA) {
    await scatto('prima-finestra', 'chiaro')
    await scatto('prima-finestra', 'scuro')
  } else {
    // ---- tappa 2: le cinque catture «dopo» della spec, in chiaro e in scuro ----
    const seleziona = async (id) => {
      await s.eval(`document.querySelector('[data-agent="${id}"] button')?.click(); return true`)
      await sleep(350)
    }
    // 1. barra e pannello come nei dati della sonda: il principale selezionato, la colonna sui suoi lavori (bot fermo)
    await scatto('dopo-finestra', 'chiaro')
    await scatto('dopo-finestra', 'scuro')

    // 2. il mouse su una riga: «Rassegna» (finito, con risposta da leggere) — il tempo lascia il posto a «⋯»
    const suRiga = await s.eval(`
      const r = document.querySelector('aside nav [data-agent="agent_asp_finito"] button')?.getBoundingClientRect()
      return r ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } : null
    `)
    if (!suRiga) throw new Error('riga di «Rassegna» non trovata per dopo-hover')
    await scatto('dopo-hover', 'chiaro', suRiga)
    await scatto('dopo-hover', 'scuro', suRiga)

    // 3. la barra coi tre stati (Analisi lavora · Fatture aspetta te · Rassegna finito), a pannello chiuso
    await s.puntatoreNeutro()
    await s.clic('bot-panel-close')
    await s.attendi(`!document.querySelector('[data-testid="bot-panel"]')`, { entro: 5_000, motivo: 'pannello chiuso' })
    await sleep(300)
    await scatto('dopo-lavora-aspetta', 'chiaro')
    await scatto('dopo-lavora-aspetta', 'scuro')

    // 4. la colonna di un bot che ASPETTA TE («Fatture»): da fermo e senza lavori dice solo che i suoi lavori compaiono qui
    // (lo stato «aspetta te» lo dice il segno nella barra: nella colonna c'è un lavoro che aspetta solo se c'è un lavoro)
    await seleziona('agent_asp_aspetta')
    await apriPannelloBot()
    await s.attendi(`!!document.querySelector('[data-testid="bot-panel"][aria-label="Fatture"] [data-testid="bot-jobs"]')`, { entro: 6_000, motivo: 'la colonna dei lavori di «Fatture»' })
    await sleep(350)
    await scatto('dopo-pannello-aspetta', 'chiaro')
    await scatto('dopo-pannello-aspetta', 'scuro')

    // 5. una sezione aperta («Ricerche», 2 righe) e due chiuse di fila («Team», «Bot»): il principale selezionato
    await seleziona(ctx.mainBot.id)
    await s.attendi(`!!document.querySelector('[data-testid="bot-panel"][aria-label="${ctx.mainName}"] [data-testid="bot-jobs"]')`, { entro: 6_000, motivo: 'la colonna dei lavori del principale' })
    await sleep(350)
    await scatto('dopo-sezioni', 'chiaro')
    await scatto('dopo-sezioni', 'scuro')
  }
} finally {
  const esito = await s.fine({ porta }).catch((e) => ({ errore: e.message }))
  modello.chiudi()
  await servizio.chiudi().catch(() => undefined)
  if (esito?.tentativiLocali?.length) log('KO I1:', messaggioTentativiLocali(esito.tentativiLocali))
  if (esito?.llamaDellaCorsa?.length) log('KO I2:', messaggioLlamaServer(esito.llamaDellaCorsa))
}
log('fine catture')
