#!/usr/bin/env node
// Sonda della fase barra-ordine — i 23 controlli della spec, sull'app VERA
// da out/ con SANDBOT_TEST_USER_DATA, modello finto e Ollama finto su 127.0.0.1.
// Ogni controllo legge il DOM e le impostazioni salvate (o il DB di prova con
// sqlite3 -readonly). Il trascinamento HTML5 nativo si guida con dispatchEvent
// di DragEvent e un DataTransfer condiviso; clic, doppio clic e tasto destro
// (controllo 11) usano eventi mouse CDP veri.
//
//   node scripts/fase-barra-ordine-probe.mjs
import { spawn, spawnSync, execFileSync } from 'node:child_process'
import { createServer, request as httpRequest } from 'node:http'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ROOT, TMP_BASE, portaLibera, argvDellApp, apriCdp,
  leggiTentativiLocali, messaggioTentativiLocali,
  fotografaLlamaServerDellaCorsa, llamaServerDellaCorsa, messaggioLlamaServer
} from './lib/sonda.mjs'
import { withDb, ISTANTE_FERMO } from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'
import { stopProbeDaemons } from './lib/probe-daemons.mjs'
import { cleanupProbeRun } from './lib/probe-rm.mjs'

const PREFIX = 'sandbot-barra-ordine-probe'
const ELECTRON = join(ROOT, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron')
const MAGICK = '/opt/homebrew/bin/magick'
const T0 = Date.now()
const log = (...a) => console.log('[fase-barra-ordine]', `+${((Date.now() - T0) / 1000).toFixed(1)}s`, ...a)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const pidAlive = (pid) => { if (!Number.isInteger(pid) || pid <= 1) return false; try { process.kill(pid, 0); return true } catch { return false } }
const waitPidGone = async (pid, capMs = 10_000) => {
  const end = Date.now() + capMs
  while (pidAlive(pid)) {
    if (Date.now() > end) return false
    await sleep(150)
  }
  return true
}

let failed = 0
const check = (name, ok, detail = '') => {
  if (!ok) failed++
  log(`${ok ? 'OK ' : 'KO '} ${name}${detail ? ` — ${detail}` : ''}`)
}

const tmp = mkdtempSync(`${TMP_BASE}/${PREFIX}-`)
const data = join(tmp, 'data')
const home = join(tmp, 'home')
const dbPath = join(data, 'data', 'sandbot.db')
const fileScena = join(tmp, 'scena-corrente.txt')
mkdirSync(data, { recursive: true })
mkdirSync(home, { recursive: true })

const modello = modelloFinto()
modello.mode = 'md'
modello.mdText = 'Aggiornamento ricevuto.'
const servizio = ollamaFinto()

let app = null
let cdp = null
let appLog = ''
let env = null

const httpJson = async (port, path) => (await fetch(`http://127.0.0.1:${port}${path}`).then((r) => r.json()))

const sqliteRead = (sql) =>
  execFileSync('sqlite3', ['-readonly', dbPath, sql], { encoding: 'utf8' }).trim()

/** Avvia Electron su SANDBOT_TEST_USER_DATA e restituisce un handle CDP compatibile con scene.mjs. */
const avviaApp = async () => {
  const debugPort = await portaLibera()
  log('avvio app (CDP', debugPort + ')')
  app = spawn(ELECTRON, argvDellApp(debugPort), { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] })
  app.stdout.on('data', (d) => { appLog += d.toString() })
  app.stderr.on('data', (d) => { appLog += d.toString() })
  const deadline = Date.now() + 30_000
  for (;;) {
    try {
      const list = await httpJson(debugPort, '/json/list')
      const target = list.find((t) => t.type === 'page' && !(t.url ?? '').includes('/pip/'))
      if (target) {
        cdp = await apriCdp(target.webSocketDebuggerUrl)
        await cdp.send('Page.enable').catch(() => undefined)
        break
      }
    } catch { /* CDP non ancora pronto */ }
    if (Date.now() > deadline) throw new Error('timeout CDP; log:\n' + appLog.slice(-1500))
    await sleep(200)
  }
  const s = {
    tmp, data, home, db: dbPath, log,
    scena: (nome) => { writeFileSync(fileScena, String(nome)); return String(nome) },
    eval: async (expr, capMs = 25_000) => {
      const r = await cdp.send('Runtime.evaluate', {
        expression: `((async () => { ${expr} })())`,
        awaitPromise: true,
        returnByValue: true
      }, capMs)
      if (r.exceptionDetails) {
        const msg = r.exceptionDetails.exception?.description ?? r.exceptionDetails.text ?? 'eccezione nel renderer'
        throw new Error(`eval: ${msg}`)
      }
      return r.result?.value
    },
    rpc: async (callExpr) => s.eval(`return await window.sandbot.${callExpr}`),
    attendi: async (espr, { entro = 10_000, motivo = 'condizione', passo = 60 } = {}) => {
      const fine = Date.now() + entro
      let ultimo = null
      while (Date.now() < fine) {
        try {
          ultimo = await s.eval(`return (${espr})`)
          if (ultimo) return ultimo
        } catch { /* transitorio */ }
        await sleep(passo)
      }
      throw new Error(`timeout (${entro} ms): ${motivo} — ultimo=${JSON.stringify(ultimo)}`)
    },
    viewport: async (w, h) => {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
    },
    tema: async (t) => {
      await s.eval(`document.documentElement.classList.${t === 'scuro' ? 'add' : 'remove'}('dark'); return true`)
      await sleep(350)
    },
    captureClip: async ({ x, y, width, height }) => {
      await s.eval(`await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return true`)
      const r = await cdp.send('Page.captureScreenshot', { format: 'png', clip: { x, y, width, height, scale: 1 } })
      return Buffer.from(r.data, 'base64')
    },
    mouse: async (desc) => cdp.send('Input.dispatchMouseEvent', desc),
    tasto: async (desc) => cdp.send('Input.dispatchKeyEvent', desc),
    scriviTesto: async (text) => cdp.send('Input.insertText', { text })
  }
  await s.viewport(1280, 800)
  return s
}

/** Spegne Electron e il daemon della sonda, lasciando intatta la cartella data per il riavvio (controllo 12). */
const fermaAppEDaemon = async () => {
  try { cdp?.close?.() } catch { /* già chiuso */ }
  cdp = null
  const pid = app?.pid
  try { app?.kill('SIGTERM') } catch { /* già via */ }
  if (Number.isInteger(pid)) await waitPidGone(pid, 8_000)
  app = null
  await stopProbeDaemons(PREFIX, { log: () => undefined }).catch(() => undefined)
}

/** Stato strutturato della barra letto dal DOM (righe fissate, ordine sezioni, bot per sezione). */
const leggiBarra = (s) => s.eval(`return (() => {
  const nav = document.querySelector('aside nav')
  if (!nav) return null
  const pinsHead = nav.querySelector('[data-testid="sidebar-section-pins"]')
  const pinsSep = nav.querySelector('[data-testid="sidebar-pins-separator"]')
  const allRows = [...nav.querySelectorAll('div[data-agent], div[data-group]')].map((el) => ({
    kind: el.hasAttribute('data-agent') ? 'agent' : 'group',
    id: el.getAttribute('data-agent') ?? el.getAttribute('data-group'),
    pinned: el.getAttribute('data-pinned') === 'true',
    draggable: el.getAttribute('draggable'),
    section: el.closest('[data-section]')?.getAttribute('data-section') ?? null,
    name: (el.querySelector('button')?.textContent ?? '').trim()
  }))
  const sections = [...nav.querySelectorAll('div[data-section]')].map((sec) => ({
    key: sec.getAttribute('data-section'),
    headDraggable: sec.querySelector('[data-section-head]')?.getAttribute('draggable') ?? null,
    agents: [...sec.querySelectorAll('div[data-agent]')].map((r) => r.getAttribute('data-agent')),
    groups: [...sec.querySelectorAll('div[data-group]')].map((r) => r.getAttribute('data-group'))
  }))
  return {
    pinsHeadText: pinsHead ? pinsHead.getAttribute('aria-label') : null,
    pinsHasSep: !!pinsSep,
    pinned: allRows.filter((r) => r.pinned),
    allRows,
    sections
  }
})()`)

/**
 * Guida il trascinamento HTML5 nativo con dispatchEvent di DragEvent + DataTransfer:
 * 1) dragstart sulla sorgente; 2) dragenter + dragover sul bersaglio (a `side` = 'before'|'after');
 * 3) legge gli indicatori visivi dopo un frame React; 4) drop sul bersaglio + dragend sulla sorgente.
 */
const trascina = (s, srcSel, dstSel, side = 'before') => s.eval(`return await (async () => {
  const src = document.querySelector(${JSON.stringify(srcSel)})
  const dst = document.querySelector(${JSON.stringify(dstSel)})
  if (!src || !dst) return { ok: false, why: 'elemento mancante', hasSrc: !!src, hasDst: !!dst }
  dst.scrollIntoView({ block: 'nearest' })
  const rect = dst.getBoundingClientRect()
  const clientX = rect.left + rect.width / 2
  const clientY = ${JSON.stringify(side)} === 'before' ? rect.top + Math.max(2, rect.height * 0.2) : rect.bottom - Math.max(2, rect.height * 0.2)
  const dt = new DataTransfer()
  src.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt, clientX, clientY }))
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  dst.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: dt, clientX, clientY }))
  const overEv = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientX, clientY })
  dst.dispatchEvent(overEv)
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  const dropLine = document.querySelector('[data-testid="sidebar-drop-line"]')
  const visual = {
    overPrevented: overEv.defaultPrevented,
    dropLineSide: dropLine?.getAttribute('data-drop-side') ?? null,
    dropHead: dst.getAttribute('data-drop-head') === 'true',
    dropDenied: dst.getAttribute('data-drop-denied') === 'true'
  }
  dst.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX, clientY }))
  src.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt, clientX, clientY }))
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  return { ok: true, visual }
})()`)

/** Apre il menu contestuale di un selettore col tasto destro (evento MouseEvent/CDP vero) e clicca una voce. */
const apriMenuSu = async (s, sel) => {
  const pt = await s.eval(`return (() => {
    const el = document.querySelector(${JSON.stringify(sel)})
    if (!el) return null
    el.scrollIntoView({ block: 'nearest' })
    const r = el.getBoundingClientRect()
    return { x: Math.round(r.left + Math.min(80, r.width / 2)), y: Math.round(r.top + r.height / 2) }
  })()`)
  if (!pt) throw new Error(`selettore non trovato: ${sel}`)
  await s.mouse({ type: 'mouseMoved', x: pt.x, y: pt.y })
  await s.mouse({ type: 'mousePressed', x: pt.x, y: pt.y, button: 'right', buttons: 2, clickCount: 1 })
  await s.mouse({ type: 'mouseReleased', x: pt.x, y: pt.y, button: 'right', buttons: 0, clickCount: 1 })
  await s.attendi(`!!document.querySelector('[role="menu"]')`, { entro: 5_000, motivo: `si apra il menu su ${sel}` })
}

const clicVoceMenu = async (s, testo) => {
  const clicked = await s.eval(`return (() => {
    const it = [...document.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent.trim() === ${JSON.stringify(testo)})
    if (!it) return false
    it.click()
    return true
  })()`)
  if (!clicked) throw new Error(`voce di menu non trovata: ${testo}`)
}

const premiInvio = async (s) => {
  await s.tasto({ type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  await s.tasto({ type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
}

const premiEsc = async (s) => {
  await s.tasto({ type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await s.tasto({ type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
}

const premiTab = async (s) => {
  await s.tasto({ type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
  await s.tasto({ type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
}

const premiFrecciaGiu = async (s) => {
  await s.tasto({ type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 })
  await s.tasto({ type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 })
}

const clicReale = async (s, selector, index = 0) => {
  const pt = await s.eval(`
    const els = document.querySelectorAll(${JSON.stringify(selector)})
    const el = els[${index}]
    if (!el) return null
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0 ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null
  `)
  if (!pt) throw new Error(`clicReale: elemento non visibile ${selector}[${index}]`)
  await s.mouse({ type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', clickCount: 1 })
  await s.mouse({ type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', clickCount: 1 })
}

const premiCmdBackslash = async (s) => {
  await s.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '\\\\', code: 'Backslash', metaKey: true, bubbles: true, cancelable: true })); return true`)
}

let holdWaiters = []
let holdEnabled = false
let proxyServer = null
const startModelProxy = async (targetPort) => {
  proxyServer = createServer((req, res) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', async () => {
      if (holdEnabled && req.method === 'POST' && (req.url ?? '').includes('/chat/completions')) {
        await new Promise((r) => holdWaiters.push(r))
      }
      const upstream = httpRequest({ hostname: '127.0.0.1', port: targetPort, path: req.url, method: req.method, headers: req.headers }, (upRes) => {
        res.writeHead(upRes.statusCode ?? 200, upRes.headers)
        upRes.pipe(res)
      })
      upstream.on('error', () => { try { res.end() } catch { /* ignore */ } })
      upstream.end(Buffer.concat(chunks))
    })
  })
  await new Promise((r) => proxyServer.listen(0, '127.0.0.1', r))
  return proxyServer.address().port
}
const releaseModelHold = () => {
  holdEnabled = false
  const ws = holdWaiters.splice(0)
  for (const r of ws) r()
}

let fotografiaLlama = new Map()
try {
  const portaModello = await modello.avvia()
  const porta = await startModelProxy(portaModello)
  const urlOllama = await servizio.avvia()
  env = {
    HOME: home,
    ...(process.env.SANDBOT_TEST_TMP_BASE ? { TMPDIR: process.env.SANDBOT_TEST_TMP_BASE } : {}),
    PATH: process.env.PATH,
    SQLITE_TMPDIR: tmp,
    SANDBOT_TEST_USER_DATA: data,
    SANDBOT_TEST_FAKE_KEYCHAIN: join(data, 'keychain-finta.json'),
    SANDBOT_TEST_FAKE_SAFESTORAGE: join(data, 'safestorage-finta.json'),
    SANDBOT_TEST_LOCAL_LLM_URLS: `ollama=${urlOllama}`,
    SANDBOT_TEST_LOCAL_LLM_SCENE: fileScena
  }
  log('modello finto su 127.0.0.1:' + porta, '· Ollama finto su', urlOllama)

  let s = await avviaApp()
  s.scena('setup')
  // Setup minimo deterministico (niente server MCP superflui): bot membri, provider finto su 127.0.0.1, onboarding saltato, 6 bot e 2 squadre
  const ricerche = await s.rpc(`createAgent('Ricerche', 'membro di prova')`)
  const scrittura = await s.rpc(`createAgent('Scrittura', 'membro di prova')`)
  await s.rpc(`saveProvider(${JSON.stringify({ id: 'finto', name: 'Finto locale', kind: 'openai-compatible', baseUrl: `http://127.0.0.1:${porta}/v1`, apiKey: 'chiave-finta', enabled: true })})`)
  await s.rpc(`settingsSet('models.main', ${JSON.stringify({ providerId: 'finto', model: 'finto', thinking: null })})`)
  await s.rpc(`settingsSet('sandbox.mode', 'host')`).catch(() => undefined)
  for (let round = 0; round < 5; round++) {
    for (const step of ['welcome', 'model', 'computer', 'approvals']) {
      await s.rpc(`onboardingAdvance(${JSON.stringify(step)}, 'skipped')`).catch(() => undefined)
      await sleep(120)
    }
    if (await s.eval(`return !!document.querySelector('aside')`).catch(() => false)) break
  }
  await s.attendi(`!!document.querySelector('form textarea')`, { entro: 15_000, motivo: 'chat pronta dopo onboarding' })
  const initialBots = await s.rpc(`listAgents()`)
  const mainId = initialBots[0].id
  await s.rpc(`updateAgent(${JSON.stringify(mainId)}, ${JSON.stringify({ name: 'Bot', providerId: 'finto', model: 'finto' })})`)
  for (const m of [ricerche, scrittura]) {
    await s.rpc(`updateAgent(${JSON.stringify(m.id)}, ${JSON.stringify({ providerId: 'finto', model: 'finto' })})`)
  }
  const team1 = await s.rpc(`groupCreate('Weekend Torino', ${JSON.stringify([mainId, ricerche.id, scrittura.id])}, ${JSON.stringify(mainId)}, 'Piano del weekend')`)
  const team1Id = team1.id

  // Semina i 6 bot singoli: 2 senza sezione, 2 in «Casa», 2 in «Lavoro» + seconda squadra
  const MIN = 60_000
  const extraBots = [
    { id: 'agent_bo_contabile', name: 'Contabile', section: '', color: 'c8', at: ISTANTE_FERMO - 30 * MIN },
    { id: 'agent_bo_appunti', name: 'Appunti', section: '', color: 'c3', at: ISTANTE_FERMO - 18 * MIN },
    { id: 'agent_bo_bollette', name: 'Bollette', section: 'Casa', color: 'c4', at: ISTANTE_FERMO - 42 * MIN },
    { id: 'agent_bo_spesa', name: 'Spesa', section: 'Casa', color: 'c5', at: ISTANTE_FERMO - 55 * MIN },
    { id: 'agent_bo_ordini', name: 'Ordini', section: 'Lavoro', color: 'c6', at: ISTANTE_FERMO - 25 * MIN },
    { id: 'agent_bo_newsletter', name: 'Newsletter', section: 'Lavoro', color: 'c1', at: ISTANTE_FERMO - 12 * MIN }
  ]
  withDb(s, (db) => {
    db.prepare('UPDATE agents SET created_at = ? WHERE id = ?').run(ISTANTE_FERMO - 3 * 86_400_000, mainId)
    const ins = db.prepare(
      'INSERT INTO agents(id, name, description, provider_id, model, status, unread, created_at, section, avatar) VALUES(?,?,?,?,?,?,?,?,?,?)'
    )
    for (const b of extraBots) {
      ins.run(b.id, b.name, 'bot di prova', 'finto', 'finto', 'idle', 0, b.at, b.section, JSON.stringify({ family: 'h-creature', color: b.color }))
    }
  })
  await s.rpc(`groupCreate(${JSON.stringify('Fatture marzo')}, ${JSON.stringify([mainId, ricerche.id])}, ${JSON.stringify(mainId)}, ${JSON.stringify('Fatture del mese')})`)
  await s.eval(`location.reload(); return true`)
  await s.attendi(`!!document.querySelector('aside nav [data-agent="agent_bo_bollette"]')`, { entro: 20_000, motivo: 'barra seminata visibile dopo il reload' })

  // ---- 1. senza sidebar.pins: il principale in cima, nessuna intestazione «Fissati» ----
  s.scena('1-default')
  {
    const dom = await leggiBarra(s)
    const saved = await s.rpc(`settingsGet('sidebar.pins', null)`)
    const ok = saved === null
      && dom.pinsHeadText === null
      && dom.allRows[0]?.id === mainId
      && dom.allRows[0]?.pinned === true
    check('1. senza sidebar.pins: il principale in cima, nessuna intestazione «Fissati»', ok, JSON.stringify({ saved, pinsHeadText: dom.pinsHeadText, first: dom.allRows[0]?.id, pinned: dom.allRows[0]?.pinned }))
  }

  // ---- 2. «Fissa in alto» su un bot: compare l'intestazione, il bot sta nei Fissati e non più nella sua sezione; sidebar.pins = [a:main, a:bot] ----
  s.scena('2-fissa')
  {
    await apriMenuSu(s, '[data-agent="agent_bo_bollette"]')
    await clicVoceMenu(s, 'Fissa in alto')
    await s.attendi(`!!document.querySelector('[data-testid="sidebar-section-pins"]') && document.querySelector('[data-agent="agent_bo_bollette"]')?.getAttribute('data-pinned') === 'true'`, { entro: 6_000, motivo: 'Bollette fissato' })
    const dom = await leggiBarra(s)
    const saved = await s.rpc(`settingsGet('sidebar.pins', null)`)
    const casa = dom.sections.find((sec) => sec.key === 's:Casa')
    // fase aspetto A2.1: la linea sotto l'ultimo fissato è TOLTA (lo separa lo spazio) — il controllo chiede che NON ci sia
    const ok = dom.pinsHeadText === 'Fissati'
      && dom.pinsHasSep === false
      && JSON.stringify(dom.pinned.map((r) => r.id)) === JSON.stringify([mainId, 'agent_bo_bollette'])
      && casa !== undefined && !casa.agents.includes('agent_bo_bollette')
      && JSON.stringify(saved) === JSON.stringify([`a:${mainId}`, 'a:agent_bo_bollette'])
    check('2. «Fissa in alto» su un bot: intestazione, nei Fissati e fuori dalla sua sezione, sidebar.pins', ok, JSON.stringify({ head: dom.pinsHeadText, pinned: dom.pinned.map((r) => r.id), casa: casa?.agents, saved }))
  }

  // ---- 3. trascina un fissato sopra un altro: l'ordine cambia nel DOM e in sidebar.pins ----
  s.scena('3-trascina-fissato')
  {
    const dragRes = await trascina(s, '[data-agent="agent_bo_bollette"][data-pinned="true"]', `[data-agent="${mainId}"][data-pinned="true"]`, 'before')
    await s.attendi(`[...document.querySelectorAll('aside nav div[data-pinned="true"]')].map((e) => e.getAttribute('data-agent'))[0] === 'agent_bo_bollette'`, { entro: 6_000, motivo: 'ordine fissati aggiornato' })
    const dom = await leggiBarra(s)
    const saved = await s.rpc(`settingsGet('sidebar.pins', null)`)
    const ok = dragRes.ok
      && dragRes.visual.dropLineSide === 'before'
      && JSON.stringify(dom.pinned.map((r) => r.id)) === JSON.stringify(['agent_bo_bollette', mainId])
      && JSON.stringify(saved) === JSON.stringify(['a:agent_bo_bollette', `a:${mainId}`])
    check('3. trascina un fissato sopra un altro: ordine nel DOM e in sidebar.pins', ok, JSON.stringify({ visual: dragRes.visual, pinned: dom.pinned.map((r) => r.id), saved }))
  }

  // ---- 4. «Togli dai fissati» sul principale: scende fra i bot; mainAgentId non cambia ----
  s.scena('4-togli-principale')
  {
    const mainBefore = await s.rpc(`settingsGet('mainAgentId', null)`)
    await apriMenuSu(s, `[data-agent="${mainId}"]`)
    await clicVoceMenu(s, 'Togli dai fissati')
    await s.attendi(`document.querySelector('[data-agent="${mainId}"]')?.getAttribute('data-pinned') === 'false'`, { entro: 6_000, motivo: 'principale tolto dai fissati' })
    // espande «Altri N» in Bot se il principale è oltre la soglia di 5 righe (è il più vecchio)
    await s.eval(`(() => { const b = document.querySelector('[data-section="bots"] > [data-testid="sidebar-more"][aria-expanded="false"]'); b?.click(); return !!b })()`)
    await s.attendi(`!!document.querySelector('[data-section="bots"] [data-agent="${mainId}"]')`, { entro: 6_000, motivo: 'principale visibile in Bot' })
    const dom = await leggiBarra(s)
    const saved = await s.rpc(`settingsGet('sidebar.pins', null)`)
    const mainAfter = await s.rpc(`settingsGet('mainAgentId', null)`)
    const botsSec = dom.sections.find((sec) => sec.key === 'bots')
    const ok = botsSec?.agents.includes(mainId)
      && JSON.stringify(saved) === JSON.stringify(['a:agent_bo_bollette'])
      && mainAfter === mainBefore
      && dom.pinsHeadText === 'Fissati'
    check('4. «Togli dai fissati» sul principale: scende fra i bot, mainAgentId invariato', ok, JSON.stringify({ inBots: botsSec?.agents.includes(mainId), saved, mainBefore, mainAfter }))
  }

  // ---- 5. trascina l'intestazione di una sezione sopra «Team»: l'ordine cambia; poi un bot scrive un messaggio e l'ordine NON cambia ----
  s.scena('5-trascina-sezione-e-attivita')
  {
    const dragRes = await trascina(s, '[data-section-head="s:Lavoro"]', '[data-section-head="teams"]', 'before')
    // fase aspetto A2.1: le sezioni stanno dentro [data-side-sections] (non più figlie dirette di nav)
    await s.attendi(`[...document.querySelectorAll('aside nav div[data-section]')].map((e) => e.getAttribute('data-section'))[0] === 's:Lavoro'`, { entro: 6_000, motivo: 'sezione Lavoro sopra Team' })
    const orderBefore = (await leggiBarra(s)).sections.map((x) => x.key)
    const savedBefore = await s.rpc(`settingsGet('sidebar.sectionOrder', null)`)
    // Attività nuova su un bot dell'ultima sezione («Spesa» in «Casa»): messaggio vero al modello finto
    await s.eval(`document.querySelector('[data-agent="agent_bo_spesa"] button')?.click(); return true`)
    await s.attendi(`document.querySelector('[data-agent="agent_bo_spesa"]')?.className.includes('bg-sidebar-accent')`, { entro: 5_000, motivo: 'chat di Spesa aperta' })
    const reqPrima = modello.requests.length
    await s.eval(`(() => {
      const ta = document.querySelector('form textarea')
      if (!ta) return false
      ta.focus()
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
      set.call(ta, 'Nuova attività in Casa')
      ta.dispatchEvent(new Event('input', { bubbles: true }))
      return true
    })()`)
    await premiInvio(s)
    await s.attendi(`document.querySelector('main')?.textContent.includes('Aggiornamento ricevuto.')`, { entro: 15_000, motivo: 'risposta del bot Spesa' })
    const orderAfter = (await leggiBarra(s)).sections.map((x) => x.key)
    const savedAfter = await s.rpc(`settingsGet('sidebar.sectionOrder', null)`)
    const ok = dragRes.ok
      && dragRes.visual.dropLineSide === 'before'
      && JSON.stringify(orderBefore) === JSON.stringify(['s:Lavoro', 'teams', 'bots', 's:Casa'])
      && JSON.stringify(orderAfter) === JSON.stringify(orderBefore)
      && JSON.stringify(savedBefore) === JSON.stringify(orderBefore)
      && JSON.stringify(savedAfter) === JSON.stringify(orderBefore)
      && modello.requests.length > reqPrima
    check('5. trascina intestazione sopra «Team» e nuova attività: l\'ordine delle sezioni NON cambia', ok, JSON.stringify({ visual: dragRes.visual, orderBefore, orderAfter, requests: modello.requests.length }))
  }

  // ---- 6. «Sposta in › Nuova sezione…», nome «Clienti»: compare la sezione e agents.section = 'Clienti' nel DB (sqlite3 -readonly) ----
  s.scena('6-nuova-sezione')
  {
    await apriMenuSu(s, '[data-agent="agent_bo_contabile"]')
    // Apri il sottomenu «Sposta in» passando il puntatore sopra il sub-trigger
    const subPt = await s.eval(`return (() => {
      const el = [...document.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent.trim().startsWith('Sposta in'))
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
    })()`)
    if (!subPt) throw new Error('voce «Sposta in» non trovata')
    await s.mouse({ type: 'mouseMoved', x: subPt.x, y: subPt.y })
    await s.attendi(`[...document.querySelectorAll('[role="menuitem"]')].some((e) => e.textContent.trim() === 'Nuova sezione…')`, { entro: 5_000, motivo: 'sottomenu «Sposta in» aperto' })
    await clicVoceMenu(s, 'Nuova sezione…')
    await s.attendi(`!!document.querySelector('input[data-testid="bot-new-section"]')`, { entro: 5_000, motivo: 'campo «Nuova sezione…» aperto' })
    await s.scriviTesto('Clienti')
    await premiInvio(s)
    await s.attendi(`!!document.querySelector('[data-section="s:Clienti"] [data-agent="agent_bo_contabile"]')`, { entro: 6_000, motivo: 'sezione Clienti con Contabile' })
    // Attende che il daemon abbia committato sul DB prima di leggere con sqlite3 -readonly
    let dbVal = ''
    for (let i = 0; i < 40; i++) {
      dbVal = sqliteRead(`SELECT section FROM agents WHERE id = 'agent_bo_contabile';`)
      if (dbVal === 'Clienti') break
      await sleep(100)
    }
    const dom = await leggiBarra(s)
    const secClienti = dom.sections.find((sec) => sec.key === 's:Clienti')
    const ok = secClienti?.agents.includes('agent_bo_contabile') === true && dbVal === 'Clienti'
    check('6. «Sposta in › Nuova sezione…» («Clienti»): DOM e sqlite3 -readonly', ok, JSON.stringify({ domClienti: secClienti?.agents, dbVal }))
  }

  // ---- 7. trascina un bot sull'intestazione di un'altra sezione: si sposta ----
  s.scena('7-trascina-bot-sezione')
  {
    const dragRes = await trascina(s, '[data-agent="agent_bo_appunti"]', '[data-section-head="s:Lavoro"]', 'before')
    await s.attendi(`!!document.querySelector('[data-section="s:Lavoro"] [data-agent="agent_bo_appunti"]')`, { entro: 6_000, motivo: 'Appunti spostato in Lavoro' })
    let dbVal = ''
    for (let i = 0; i < 40; i++) {
      dbVal = sqliteRead(`SELECT section FROM agents WHERE id = 'agent_bo_appunti';`)
      if (dbVal === 'Lavoro') break
      await sleep(100)
    }
    const ok = dragRes.ok && dragRes.visual.dropHead === true && dbVal === 'Lavoro'
    check('7. trascina un bot sull\'intestazione di un\'altra sezione: si sposta', ok, JSON.stringify({ visual: dragRes.visual, dbVal }))
  }

  // ---- 8. trascina una squadra su una sezione dei bot: niente cambia ----
  s.scena('8-rifiuto-squadra-su-sezione')
  {
    const beforeDom = await leggiBarra(s)
    const beforePins = await s.rpc(`settingsGet('sidebar.pins', null)`)
    const beforeOrder = await s.rpc(`settingsGet('sidebar.sectionOrder', null)`)
    const dragRes = await trascina(s, `[data-group="${team1Id}"]`, '[data-section-head="s:Lavoro"]', 'before')
    const afterDom = await leggiBarra(s)
    const afterPins = await s.rpc(`settingsGet('sidebar.pins', null)`)
    const afterOrder = await s.rpc(`settingsGet('sidebar.sectionOrder', null)`)
    const teamsBefore = beforeDom.sections.find((x) => x.key === 'teams')?.groups
    const teamsAfter = afterDom.sections.find((x) => x.key === 'teams')?.groups
    const ok = dragRes.ok
      && dragRes.visual.overPrevented === false
      && dragRes.visual.dropDenied === true
      && dragRes.visual.dropHead === false
      && dragRes.visual.dropLineSide === null
      && JSON.stringify(teamsAfter) === JSON.stringify(teamsBefore)
      && JSON.stringify(afterPins) === JSON.stringify(beforePins)
      && JSON.stringify(afterOrder) === JSON.stringify(beforeOrder)
    check('8. trascina una squadra su una sezione dei bot: rifiutato, niente cambia', ok, JSON.stringify({ visual: dragRes.visual, teamsAfter }))
  }

  // ---- 9. «Rinomina» su una sezione verso un nome esistente: le due si uniscono ----
  s.scena('9-rinomina-unione')
  {
    await apriMenuSu(s, '[data-section-head="s:Casa"]')
    await clicVoceMenu(s, 'Rinomina')
    await s.attendi(`!!document.querySelector('input[data-testid="section-rename"]')`, { entro: 5_000, motivo: 'campo rinomina sezione aperto' })
    // Seleziona tutto e scrive «Clienti» (sezione già esistente)
    await s.eval(`(() => {
      const i = document.querySelector('input[data-testid="section-rename"]')
      i.focus()
      i.select()
      return true
    })()`)
    await s.scriviTesto('Clienti')
    const hintText = await s.attendi(`(() => {
      const i = document.querySelector('input[data-testid="section-rename"]')
      const t = i?.parentElement?.textContent ?? ''
      return t.includes('Si unirà alla sezione Clienti') ? t : null
    })()`, { entro: 4_000, motivo: 'avviso di unione visibile prima di confermare' })
    await premiInvio(s)
    await s.attendi(`!document.querySelector('[data-section="s:Casa"]') && !!document.querySelector('[data-section="s:Clienti"] [data-agent="agent_bo_spesa"]') && !!document.querySelector('[data-section="s:Clienti"] [data-agent="agent_bo_contabile"]')`, { entro: 6_000, motivo: 'Casa e Clienti unite' })
    let dbSpesa = ''
    for (let i = 0; i < 40; i++) {
      dbSpesa = sqliteRead(`SELECT section FROM agents WHERE id = 'agent_bo_spesa';`)
      if (dbSpesa === 'Clienti') break
      await sleep(100)
    }
    const dom = await leggiBarra(s)
    const clienti = dom.sections.find((sec) => sec.key === 's:Clienti')
    const ok = !!hintText
      && !dom.sections.some((sec) => sec.key === 's:Casa')
      && clienti?.agents.includes('agent_bo_spesa')
      && clienti?.agents.includes('agent_bo_contabile')
      && dbSpesa === 'Clienti'
    check('9. «Rinomina» sezione verso nome esistente: avviso e unione', ok, JSON.stringify({ hint: !!hintText, clienti: clienti?.agents, dbSpesa }))
  }

  // ---- 10. «Elimina sezione»: i bot sono in «Bot» e nessun bot è stato eliminato (contali) ----
  s.scena('10-elimina-sezione')
  {
    const countBefore = Number(sqliteRead(`SELECT COUNT(*) FROM agents;`))
    await apriMenuSu(s, '[data-section-head="s:Lavoro"]')
    await clicVoceMenu(s, 'Elimina sezione')
    await s.attendi(`!document.querySelector('[data-section="s:Lavoro"]')`, { entro: 6_000, motivo: 'sezione Lavoro eliminata' })
    // Espande «Bot» se troncato con «Altri N»
    await s.eval(`(() => { const b = document.querySelector('[data-section="bots"] > [data-testid="sidebar-more"][aria-expanded="false"]'); b?.click(); return !!b })()`)
    await s.attendi(`!!document.querySelector('[data-section="bots"] [data-agent="agent_bo_ordini"]') && !!document.querySelector('[data-section="bots"] [data-agent="agent_bo_newsletter"]') && !!document.querySelector('[data-section="bots"] [data-agent="agent_bo_appunti"]')`, { entro: 6_000, motivo: 'i 3 bot di Lavoro sono in Bot' })
    let dbSections = ''
    for (let i = 0; i < 40; i++) {
      dbSections = sqliteRead(`SELECT section FROM agents WHERE id IN ('agent_bo_ordini','agent_bo_newsletter','agent_bo_appunti') ORDER BY id;`)
      if (dbSections === '') break
      await sleep(100)
    }
    const countAfter = Number(sqliteRead(`SELECT COUNT(*) FROM agents;`))
    const ok = countAfter === countBefore && dbSections === ''
    check('10. «Elimina sezione»: i bot tornano in «Bot» e nessun bot è eliminato', ok, JSON.stringify({ countBefore, countAfter, dbSections }))
  }

  // ---- 11. clic su una riga trascinabile: apre la chat. Doppio clic: rinomina. Tasto destro: menu. Ricerca spegne draggable. ----
  s.scena('11-interazioni-non-rotte')
  {
    const targetSel = '[data-agent="agent_bo_ordini"]'
    const isDraggableBefore = await s.eval(`return document.querySelector(${JSON.stringify(targetSel)})?.getAttribute('draggable')`)
    // a) Clic singolo CDP vero sulla riga → apre la chat di Ordini
    const rowPt = await s.eval(`return (() => {
      const el = document.querySelector(${JSON.stringify(targetSel)} + ' button')
      el.scrollIntoView({ block: 'nearest' })
      const r = el.getBoundingClientRect()
      return { x: Math.round(r.left + 60), y: Math.round(r.top + r.height / 2) }
    })()`)
    await s.mouse({ type: 'mouseMoved', x: rowPt.x, y: rowPt.y })
    await s.mouse({ type: 'mousePressed', x: rowPt.x, y: rowPt.y, button: 'left', buttons: 1, clickCount: 1 })
    await s.mouse({ type: 'mouseReleased', x: rowPt.x, y: rowPt.y, button: 'left', buttons: 0, clickCount: 1 })
    const chatOpened = await s.attendi(`document.querySelector(${JSON.stringify(targetSel)})?.className.includes('bg-sidebar-accent')`, { entro: 5_000, motivo: 'clic apre chat di Ordini' }).catch(() => false)

    // b) Doppio clic CDP vero sul nome → apre input rinomina in linea
    const namePt = await s.eval(`return (() => {
      const el = document.querySelector(${JSON.stringify(targetSel)} + ' button span.flex-1')
      const r = el.getBoundingClientRect()
      return { x: Math.round(r.left + 20), y: Math.round(r.top + r.height / 2) }
    })()`)
    await s.mouse({ type: 'mousePressed', x: namePt.x, y: namePt.y, button: 'left', buttons: 1, clickCount: 1 })
    await s.mouse({ type: 'mouseReleased', x: namePt.x, y: namePt.y, button: 'left', buttons: 0, clickCount: 1 })
    await s.mouse({ type: 'mousePressed', x: namePt.x, y: namePt.y, button: 'left', buttons: 1, clickCount: 2 })
    await s.mouse({ type: 'mouseReleased', x: namePt.x, y: namePt.y, button: 'left', buttons: 0, clickCount: 2 })
    const renameOpened = await s.attendi(`!!document.querySelector('input[data-testid="bot-rename"]')`, { entro: 5_000, motivo: 'doppio clic apre rinomina' }).catch(() => false)
    await premiEsc(s)
    await s.attendi(`!document.querySelector('input[data-testid="bot-rename"]')`, { entro: 4_000, motivo: 'rinomina chiusa con Esc' }).catch(() => undefined)

    // c) Tasto destro CDP vero → apre il menu
    await apriMenuSu(s, targetSel)
    const menuOpened = await s.eval(`return [...document.querySelectorAll('[role="menuitem"]')].some((e) => e.textContent.trim() === 'Fissa in alto')`)
    await premiEsc(s)
    await s.attendi(`!document.querySelector('[role="menu"]')`, { entro: 4_000, motivo: 'menu chiuso con Esc' }).catch(() => undefined)

    // d) «Cerca» apre una finestra sopra la barra: mentre è aperta la riga sotto non si può prendere (al suo punto c'è la finestra o il velo)
    await s.eval(`[...document.querySelectorAll('[data-testid="sidebar-nav-fixed"] button')].find((x) => (x.textContent ?? '').trim() === 'Cerca')?.click(); return true`)
    await s.attendi(`document.activeElement?.getAttribute('data-testid') === 'search-input'`, { entro: 4_000, motivo: 'finestra Cerca aperta, col fuoco nel campo' })
    const rigaCoperta = await s.eval(`
      const riga = document.querySelector(${JSON.stringify(targetSel)})
      if (!riga) return false
      const r = riga.getBoundingClientRect()
      const sopra = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      return !!sopra && !riga.contains(sopra) && getComputedStyle(riga).pointerEvents === 'none'`)
    await premiEsc(s)
    await s.attendi(`!document.querySelector('[data-testid="search-dialog"]')`, { entro: 4_000, motivo: 'ricerca chiusa' })

    // e) Esc annulla un trascinamento in corso (linea sparisce e drop successivo non fa nulla)
    const escCancel = await s.eval(`return await (async () => {
      const src = document.querySelector('[data-agent="agent_bo_ordini"]')
      const dst = document.querySelector('[data-section-head="s:Clienti"]')
      if (!src || !dst) return { ok: false }
      const rect = dst.getBoundingClientRect()
      const dt = new DataTransfer()
      src.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }))
      dst.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientY: rect.top + 8 }))
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      const headBeforeEsc = dst.getAttribute('data-drop-head') === 'true'
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      const headAfterEsc = dst.getAttribute('data-drop-head') === 'true'
      dst.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientY: rect.top + 8 }))
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      const stillInBots = !!document.querySelector('[data-section="bots"] [data-agent="agent_bo_ordini"]')
      return { ok: headBeforeEsc && !headAfterEsc && stillInBots, headBeforeEsc, headAfterEsc, stillInBots }
    })()`)

    const ok = isDraggableBefore === 'true' && !!chatOpened && !!renameOpened && !!menuOpened && rigaCoperta && escCancel.ok
    check('11. clic apre chat, doppio clic rinomina, tasto destro menu, Cerca copre la barra, Esc annulla', ok, JSON.stringify({ isDraggableBefore, chatOpened: !!chatOpened, renameOpened: !!renameOpened, menuOpened, rigaCoperta, escCancel }))
  }

  // Prima del riavvio (12): fissa anche la squadra Weekend Torino e metti «Clienti» in cima alle sezioni così 12 e 13 provano fissati (bot+squadra), ordine sezioni non di default e sezioni dei bot
  await apriMenuSu(s, `[data-group="${team1Id}"]`)
  await clicVoceMenu(s, 'Fissa in alto')
  await s.attendi(`document.querySelector('[data-group="${team1Id}"]')?.getAttribute('data-pinned') === 'true'`, { entro: 5_000, motivo: 'squadra fissata prima del riavvio' })
  await trascina(s, '[data-section-head="s:Clienti"]', '[data-section-head="teams"]', 'before')
  await s.attendi(`[...document.querySelectorAll('aside nav div[data-section]')].map((e) => e.getAttribute('data-section'))[0] === 's:Clienti'`, { entro: 5_000, motivo: 'Clienti spostata prima di Team' })
  // Attende persistenza delle impostazioni prima di spegnere
  await s.attendi(`(async () => { const p = await window.sandbot.settingsGet('sidebar.pins', null); const o = await window.sandbot.settingsGet('sidebar.sectionOrder', null); return Array.isArray(p) && p.length === 2 && Array.isArray(o) && o[0] === 's:Clienti' })()`, { entro: 5_000, motivo: 'impostazioni salvate prima del riavvio' })

  const beforeRestart = {
    dom: await leggiBarra(s),
    pins: await s.rpc(`settingsGet('sidebar.pins', null)`),
    order: await s.rpc(`settingsGet('sidebar.sectionOrder', null)`)
  }

  // ---- 12. riavvio dell'app: fissati, ordine delle sezioni e sezioni dei bot sono come prima ----
  s.scena('12-riavvio')
  log('spengo app e daemon per il riavvio (controllo 12)…')
  await fermaAppEDaemon()
  s = await avviaApp()
  s.scena('12-dopo-riavvio')
  await s.attendi(`!!document.querySelector('aside nav [data-testid="sidebar-section-pins"]') && !!document.querySelector('[data-group="${team1Id}"][data-pinned="true"]') && !!document.querySelector('[data-section="teams"]') && !!document.querySelector('[data-section="s:Clienti"] [data-agent="agent_bo_spesa"]')`, { entro: 25_000, motivo: 'barra (bot e squadre) carica dopo il riavvio' })
  {
    const afterDom = await leggiBarra(s)
    const afterPins = await s.rpc(`settingsGet('sidebar.pins', null)`)
    const afterOrder = await s.rpc(`settingsGet('sidebar.sectionOrder', null)`)
    const pinsMatch = JSON.stringify(afterDom.pinned.map((r) => `${r.kind}:${r.id}`)) === JSON.stringify(beforeRestart.dom.pinned.map((r) => `${r.kind}:${r.id}`))
      && JSON.stringify(afterPins) === JSON.stringify(beforeRestart.pins)
    const orderMatch = JSON.stringify(afterDom.sections.map((x) => x.key)) === JSON.stringify(beforeRestart.dom.sections.map((x) => x.key))
      && JSON.stringify(afterOrder) === JSON.stringify(beforeRestart.order)
    const clientiBefore = beforeRestart.dom.sections.find((x) => x.key === 's:Clienti')?.agents.slice().sort()
    const clientiAfter = afterDom.sections.find((x) => x.key === 's:Clienti')?.agents.slice().sort()
    const ok = pinsMatch && orderMatch && JSON.stringify(clientiAfter) === JSON.stringify(clientiBefore)
    check('12. riavvio dell\'app: fissati, ordine delle sezioni e sezioni dei bot invariati', ok, JSON.stringify({
      pins: afterPins,
      sections: afterDom.sections.map((x) => x.key),
      clienti: clientiAfter
    }))
  }

  // ---- 13. (sostituito) ⌘\ a 1280: nessun aside visibile, nessun rail-*, chat a x = 0, fascia in alto ----
  const NO_VISIBLE_ASIDE = `![...document.querySelectorAll('aside')].some((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.x < 100 })`
  const HAS_VISIBLE_SIDEBAR = `(() => { const el = document.querySelector('aside nav')?.closest('aside'); if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 })()`
  s.scena('13-chiusa-1280')
  await s.viewport(1280, 800)
  await premiCmdBackslash(s)
  await s.attendi(`${NO_VISIBLE_ASIDE} && !!document.querySelector('[data-testid="top-new"]') && !!document.querySelector('[data-testid="top-search"]')`, { entro: 6_000, motivo: 'barra chiusa con ⌘\\' })
  const chatRect13 = await s.eval(`const main = document.querySelector('main'); const r = main?.getBoundingClientRect(); return r ? { x: Math.round(r.x), w: Math.round(r.width) } : null`)
  {
    const st = await s.eval(`
      const visibleAside = [...document.querySelectorAll('aside')].some((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.x < 100 })
      const rails = document.querySelectorAll('[data-testid^="rail-"]').length
      const vis = (sel) => {
        const el = document.querySelector(sel)
        if (!el) return null
        const r = el.getBoundingClientRect()
        return r.width > 0 && r.height > 0 ? { x: Math.round(r.x), y: Math.round(r.y) } : null
      }
      return {
        visibleAside,
        rails,
        toggle: vis('[data-testid="sidebar-toggle"]'),
        topNew: vis('[data-testid="top-new"]'),
        topSearch: vis('[data-testid="top-search"]')
      }
    `)
    const ok = !st.visibleAside && st.rails === 0 && chatRect13?.x === 0
      && !!st.toggle && !!st.topNew && !!st.topSearch
      && st.toggle.y < 50 && st.topNew.y < 50 && st.topSearch.y < 50
    check('13. ⌘\\ a 1280: nessun aside visibile/rail-*, chat a x=0, toggle/top-new/top-search visibili', ok, JSON.stringify({ ...st, chatRect13 }))
  }

  // ---- 14. Nessuno lavora e nessuna richiesta: nessun attention-* nel DOM ----
  s.scena('14-nessuna-attenzione')
  const chatRect14 = await s.eval(`const main = document.querySelector('main'); const r = main?.getBoundingClientRect(); return r ? { x: Math.round(r.x), w: Math.round(r.width) } : null`)
  {
    const attCount = await s.eval(`return document.querySelectorAll('[data-testid^="attention-"]').length`)
    check('14. nessuno lavora e nessuna richiesta: nessun attention-* nel DOM', attCount === 0, JSON.stringify({ attCount, chatRect14 }))
  }

  // ---- 15. Un bot in attesa (DB paused-for-approval) + turno vivo (modello finto): una sola attention-pill, chat ferma ----
  s.scena('15-attenzione-pillola')
  // Apriamo la chat di Appunti così né Bollette (aspetta-te) né Spesa (lavora) sono la chat aperta
  await premiCmdBackslash(s)
  await s.attendi(`!!document.querySelector('aside nav [data-agent="agent_bo_appunti"]')`, { entro: 6_000, motivo: 'barra riaperta per scegliere Appunti' })
  await s.eval(`document.querySelector('[data-agent="agent_bo_appunti"] button')?.click(); return true`)
  await s.attendi(`document.querySelector('[data-agent="agent_bo_appunti"]')?.className.includes('bg-sidebar-accent')`, { entro: 5_000, motivo: 'chat Appunti aperta' })
  // Semina paused-for-approval su Bollette nel DB e ricarica
  withDb(s, (db) => {
    db.prepare(`UPDATE agents SET status = 'paused-for-approval' WHERE id = 'agent_bo_bollette'`).run()
  })
  // Chiudi la barra, poi avvia un turno vivo su Spesa tenendo fermo il modello finto
  await premiCmdBackslash(s)
  await s.attendi(NO_VISIBLE_ASIDE, { entro: 5_000, motivo: 'barra richiusa' })
  await s.eval(`location.reload(); return true`)
  await s.attendi(`${NO_VISIBLE_ASIDE} && !!document.querySelector('[data-testid="top-search"]') && (document.querySelector('[data-testid="attention-pill-waiting"]')?.textContent ?? '').trim() === '1'`, { entro: 20_000, motivo: 'reload con Bollette in attesa' })
  holdEnabled = true
  await s.rpc(`sendMessage('agent_bo_spesa', 'Controlla le bollette in sospeso.')`)
  await s.attendi(`(document.querySelector('[data-testid="attention-pill-waiting"]')?.textContent ?? '').trim() === '1' && (document.querySelector('[data-testid="attention-pill-working"]')?.textContent ?? '').trim() === '1'`, { entro: 10_000, motivo: 'pillola con waiting=1 e working=1' })
  const chatRect15 = await s.eval(`const main = document.querySelector('main'); const r = main?.getBoundingClientRect(); return r ? { x: Math.round(r.x), w: Math.round(r.width) } : null`)
  const pillRect15 = await s.eval(`const r = document.querySelector('[data-testid="attention-pill"]')?.getBoundingClientRect(); return r ? { x: Math.round(r.x), w: Math.round(r.width) } : null`)
  {
    const info = await s.eval(`return {
      pills: document.querySelectorAll('[data-testid="attention-pill"]').length,
      waiting: (document.querySelector('[data-testid="attention-pill-waiting"]')?.textContent ?? '').trim(),
      working: (document.querySelector('[data-testid="attention-pill-working"]')?.textContent ?? '').trim(),
      oldItems: document.querySelectorAll('[data-testid="attention-item"], [data-testid="attention-more"], [data-testid="attention-approvals"]').length
    }`)
    const sameChat = chatRect15?.x === chatRect14?.x && chatRect15?.w === chatRect14?.w
    const ok = info.pills === 1 && info.waiting === '1' && info.working === '1' && info.oldItems === 0 && sameChat
    check('15. un bot in attesa + turno vivo: una sola attention-pill (1, 1), nessun attention-item/more e chat ferma', ok, JSON.stringify({ info, pillRect15, chatRect14, chatRect15 }))
  }

  // ---- 16. Clic sulla pillola apre attention-menu (2 voci: aspetta te, lavora); clic sulla prima apre la chat e toglie il contatore arancio ----
  s.scena('16-clic-pillola-e-voce')
  {
    await clicReale(s, '[data-testid="attention-pill"]')
    await s.attendi(`!!document.querySelector('[data-testid="attention-menu"]') && document.querySelectorAll('[data-testid="attention-menu-item"]').length === 2`, { entro: 6_000, motivo: 'attention-menu aperto con 2 voci' })
    const itemsBefore = await s.eval(`return [...document.querySelectorAll('[data-testid="attention-menu-item"]')].map((el) => ({
      voice: el.getAttribute('data-voice') ?? '',
      state: el.getAttribute('data-state') ?? '',
      text: (el.textContent ?? '').trim()
    }))`)
    await clicReale(s, '[data-testid="attention-menu-item"]', 0)
    await s.attendi(`!document.querySelector('[data-testid="attention-menu"]') && !document.querySelector('[data-testid="attention-pill-waiting"]') && (document.querySelector('[data-testid="attention-pill-working"]')?.textContent ?? '').trim() === '1'`, { entro: 6_000, motivo: 'riquadro chiuso e contatore arancio sparito' })
    const chatTitle = await s.eval(`return (document.querySelector('main')?.textContent ?? '').includes('Bollette')`)
    const waitingGone = await s.eval(`return !document.querySelector('[data-testid="attention-pill-waiting"]') && (document.querySelector('[data-testid="attention-pill-working"]')?.textContent ?? '').trim() === '1'`)
    const ok = itemsBefore.length === 2
      && itemsBefore[0].state === 'aspetta-te' && itemsBefore[0].voice === 'a:agent_bo_bollette'
      && itemsBefore[1].state === 'lavora' && itemsBefore[1].voice === 'a:agent_bo_spesa'
      && chatTitle && waitingGone
    check('16. clic sulla pillola apre attention-menu (aspetta te poi lavora); clic sulla prima apre chat, chiude menu e toglie contatore arancio', ok, JSON.stringify({ itemsBefore, chatTitle, waitingGone }))
  }
  releaseModelHold()
  await s.attendi(`!document.querySelector('[data-testid="attention-pill"]')`, { entro: 12_000, motivo: 'turno Spesa concluso e pillola sparita' })

  // Helper per seminare e ripulire 15 bot extra (totale 20 voci di attenzione con i 5 esistenti)
  const EXTRA_15_IDS = Array.from({ length: 15 }, (_, i) => `agent_bo_extra_${String(i + 1).padStart(2, '0')}`)
  const seminaExtra15 = (sCur, status = 'paused-for-approval') => {
    withDb(sCur, (db) => {
      const ins = db.prepare(
        'INSERT OR REPLACE INTO agents(id, name, description, provider_id, model, status, unread, created_at, section, avatar) VALUES(?,?,?,?,?,?,?,?,?,?)'
      )
      const colors = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7']
      EXTRA_15_IDS.forEach((id, i) => {
        ins.run(id, `Pratica ${String(i + 1).padStart(2, '0')}`, 'bot di prova 20 voci', 'finto', 'finto', status, 0, ISTANTE_FERMO - (100 + i) * 60_000, 'Pratiche', JSON.stringify({ family: 'h-creature', color: colors[i % colors.length] }))
      })
    })
  }
  const pulisciExtra15 = (sCur) => {
    withDb(sCur, (db) => {
      for (const id of EXTRA_15_IDS) db.prepare('DELETE FROM agents WHERE id = ?').run(id)
    })
  }

  // ---- 17. 20 voci (19 in attesa + 1 turno vivo sul modello finto): larghezza pillola ≤ +12px, 20 righe, scroll, Apri la barra ----
  s.scena('17-venti-voci')
  withDb(s, (db) => {
    for (const id of ['agent_bo_bollette', 'agent_bo_contabile', 'agent_bo_ordini', 'agent_bo_newsletter']) {
      db.prepare(`UPDATE agents SET status = 'paused-for-approval' WHERE id = ?`).run(id)
    }
    db.prepare(`UPDATE agents SET status = 'idle' WHERE id = 'agent_bo_spesa'`).run()
  })
  seminaExtra15(s, 'paused-for-approval')
  await s.eval(`location.reload(); return true`)
  await s.attendi(`${NO_VISIBLE_ASIDE} && !!document.querySelector('[data-testid="attention-pill"]')`, { entro: 20_000, motivo: 'reload con 19 voci in attesa' })
  {
    await premiCmdBackslash(s)
    await s.attendi(`!!document.querySelector('aside nav [data-agent="agent_bo_appunti"]')`, { entro: 6_000, motivo: 'barra aperta per Appunti (17)' })
    await s.eval(`document.querySelector('[data-agent="agent_bo_appunti"] button')?.click(); return true`)
    await s.attendi(`document.querySelector('[data-agent="agent_bo_appunti"]')?.className.includes('bg-sidebar-accent')`, { entro: 5_000, motivo: 'Appunti aperto (17)' })
    await premiCmdBackslash(s)
    await s.attendi(`${NO_VISIBLE_ASIDE} && (document.querySelector('[data-testid="attention-pill-waiting"]')?.textContent ?? '').trim() === '19'`, { entro: 6_000, motivo: '19 voci in attesa con Appunti aperto' })
    holdEnabled = true
    await s.rpc(`sendMessage('agent_bo_spesa', 'Verifica tutte le venti pratiche.')`)
    await s.attendi(`(document.querySelector('[data-testid="attention-pill-waiting"]')?.textContent ?? '').trim() === '19' && (document.querySelector('[data-testid="attention-pill-working"]')?.textContent ?? '').trim() === '1'`, { entro: 10_000, motivo: '20 voci (19 waiting + 1 working)' })

    const pillRect17 = await s.eval(`const r = document.querySelector('[data-testid="attention-pill"]')?.getBoundingClientRect(); return r ? { x: Math.round(r.x), w: Math.round(r.width) } : null`)
    const widthDiff = pillRect17 && pillRect15 ? Math.abs(pillRect17.w - pillRect15.w) : 999
    await clicReale(s, '[data-testid="attention-pill"]')
    await s.attendi(`!!document.querySelector('[data-testid="attention-menu"]') && document.querySelectorAll('[data-testid="attention-menu-item"]').length === 20`, { entro: 6_000, motivo: 'menu aperto con 20 voci' })
    const menuMetrics = await s.eval(`return (() => {
      const m = document.querySelector('[data-testid="attention-menu"]')
      if (!m) return null
      const items = m.querySelectorAll('[data-testid="attention-menu-item"]').length
      const sh = m.scrollHeight
      const ch = m.clientHeight
      m.scrollTop = sh
      const openBtn = m.querySelector('[data-testid="attention-menu-open-sidebar"]')
      const mr = m.getBoundingClientRect()
      const br = openBtn?.getBoundingClientRect()
      const reachable = !!br && br.height > 0 && br.top >= mr.top - 2 && br.bottom <= mr.bottom + 2
      return { items, sh, ch, scrolls: sh > ch, reachable }
    })()`)
    await clicReale(s, '[data-testid="attention-menu-open-sidebar"]')
    await s.attendi(HAS_VISIBLE_SIDEBAR, { entro: 6_000, motivo: 'barra riaperta da Apri la barra' })
    const sidebarReopened = await s.eval(`return ${HAS_VISIBLE_SIDEBAR}`)
    const ok = widthDiff <= 12 && menuMetrics?.items === 20 && menuMetrics?.scrolls === true && menuMetrics?.reachable === true && sidebarReopened
    check('17. 20 voci: larghezza pillola Δ ≤ 12px, 20 righe nel riquadro, scorre e «Apri la barra» riapre', ok, JSON.stringify({ pillRect15, pillRect17, widthDiff, menuMetrics, sidebarReopened }))
  }
  releaseModelHold()
  await sleep(300)
  pulisciExtra15(s)
  withDb(s, (db) => {
    db.prepare(`UPDATE agents SET status = 'idle' WHERE status = 'paused-for-approval'`).run()
  })

  // ---- 18. Due richieste in Da approvare + tastiera (Tab/Invio/Freccia giù/Esc) + top-search e top-new ----
  s.scena('18-approvazioni-tastiera-top')
  {
    withDb(s, (db) => {
      db.prepare(`UPDATE agents SET status = 'paused-for-approval' WHERE id = 'agent_bo_bollette'`).run()
      const insE = db.prepare(`INSERT INTO entries(agent_id, kind, role, content, meta, created_at) VALUES(?,?,?,?,?,?)`)
      const insA = db.prepare(`INSERT OR REPLACE INTO approvals(id, agent_id, tool, input, status, created_at, entry_id) VALUES(?,?,?,?,?,?,?)`)
      const e1 = insE.run('agent_bo_bollette', 'approval', 'system', 'Conferma pagamento bolletta', JSON.stringify({ approvalId: 'bo-probe-appr-1', tool: 'scrivi_file', input: {}, status: 'pending' }), ISTANTE_FERMO - 60_000)
      insA.run('bo-probe-appr-1', 'agent_bo_bollette', 'scrivi_file', '{}', 'pending', ISTANTE_FERMO - 60_000, Number(e1.lastInsertRowid))
      const e2 = insE.run('agent_bo_spesa', 'approval', 'system', 'Conferma ordine spesa', JSON.stringify({ approvalId: 'bo-probe-appr-2', tool: 'comando_mac', input: {}, status: 'pending' }), ISTANTE_FERMO - 30_000)
      insA.run('bo-probe-appr-2', 'agent_bo_spesa', 'comando_mac', '{}', 'pending', ISTANTE_FERMO - 30_000, Number(e2.lastInsertRowid))
    })
    await s.eval(`location.reload(); return true`)
    await s.attendi(`!!document.querySelector('[data-testid="sidebar-approvals"]')`, { entro: 20_000, motivo: 'reload con 2 richieste in Da approvare' })
    // Apri e chiudi Da approvare una volta così approvalsAll è caricato con certezza, poi torna su Appunti e chiudi barra
    await s.eval(`document.querySelector('[data-testid="sidebar-approvals"]')?.click(); return true`)
    await s.attendi(`!!document.querySelector('[data-testid="approvals-center"]')`, { entro: 8_000, motivo: 'centro approvazioni caricato' })
    await s.eval(`document.querySelector('[data-testid="sidebar-approvals"]')?.click(); return true`)
    await s.attendi(`!document.querySelector('[data-testid="approvals-center"]')`, { entro: 5_000, motivo: 'centro approvazioni chiuso' })
    await s.eval(`document.querySelector('[data-agent="agent_bo_appunti"] button')?.click(); return true`)
    await s.attendi(`document.querySelector('[data-agent="agent_bo_appunti"]')?.className.includes('bg-sidebar-accent')`, { entro: 5_000, motivo: 'Appunti selezionato (18)' })
    await premiCmdBackslash(s)
    await s.attendi(`${NO_VISIBLE_ASIDE} && !!document.querySelector('[data-testid="attention-pill"]')`, { entro: 6_000, motivo: 'barra chiusa con pillola (18)' })

    // Tastiera: Tab fino alla pillola, Invio apre, freccia giù, Esc chiude e il fuoco torna alla pillola
    await s.eval(`document.activeElement?.blur?.(); document.body.focus(); return true`)
    const tabLimit = await s.eval(`return (() => {
      const sel = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, iframe, [tabindex]:not([tabindex="-1"]), [contenteditable]:not([contenteditable="false"])'
      const focusable = [...document.querySelectorAll(sel)].filter((el) => {
        if (el.tabIndex < 0 || el.matches(':disabled') || el.closest('[inert]')) return false
        const st = getComputedStyle(el)
        if (st.display === 'none' || st.visibility === 'hidden') return false
        const r = el.getBoundingClientRect()
        return r.width > 0 && r.height > 0
      })
      return focusable.length + 2
    })()`)
    let reachedPill = false
    for (let i = 0; i < tabLimit; i++) {
      await premiTab(s)
      await sleep(40)
      const tid = await s.eval(`return document.activeElement?.getAttribute('data-testid') ?? null`)
      if (tid === 'attention-pill') { reachedPill = true; break }
    }
    await premiInvio(s)
    const openedByKey = await s.attendi(`!!document.querySelector('[data-testid="attention-menu"]')`, { entro: 4_000, motivo: 'menu aperto con Invio' }).then(() => true).catch(() => false)
    const activeBeforeArrow = await s.eval(`return document.activeElement?.getAttribute('data-testid') ?? null`)
    await premiFrecciaGiu(s)
    await sleep(60)
    const activeAfterArrow = await s.eval(`return document.activeElement?.getAttribute('data-testid') ?? null`)
    const arrowMoved = !!activeAfterArrow && activeAfterArrow.startsWith('attention-menu-') && activeAfterArrow !== activeBeforeArrow
    await premiEsc(s)
    const closedByEsc = await s.attendi(`!document.querySelector('[data-testid="attention-menu"]')`, { entro: 4_000, motivo: 'menu chiuso con Esc' }).then(() => true).catch(() => false)
    const focusBackOnPill = await s.attendi(`document.activeElement?.getAttribute('data-testid') === 'attention-pill'`, { entro: 2_000, motivo: 'fuoco tornato alla pillola' }).then(() => true).catch(() => false)

    // Prima riga: attention-menu-approvals «2 richieste», clic apre il centro
    await clicReale(s, '[data-testid="attention-pill"]')
    await s.attendi(`!!document.querySelector('[data-testid="attention-menu-approvals"]')`, { entro: 5_000, motivo: 'riga Da approvare nel riquadro' })
    const firstRowInfo = await s.eval(`return (() => {
      const m = document.querySelector('[data-testid="attention-menu"]')
      const first = m?.querySelector('[role="menuitem"]')
      return {
        testid: first?.getAttribute('data-testid') ?? null,
        text: (first?.textContent ?? '').trim()
      }
    })()`)
    await clicReale(s, '[data-testid="attention-menu-approvals"]')
    const centerOpened = await s.attendi(`!!document.querySelector('[data-testid="approvals-center"]')`, { entro: 6_000, motivo: 'centro Da approvare aperto dal riquadro' }).then(() => true).catch(() => false)
    if (centerOpened) {
      // la pagina non ha una freccia (mockup del 29 dicembre 2026): la si lascia dalla barra, che qui è chiusa e si riapre
      await premiCmdBackslash(s)
      await s.attendi(`!!document.querySelector('[data-testid="sidebar-approvals"]')`, { entro: 5_000, motivo: 'barra riaperta sopra Da approvare' })
      await s.eval(`document.querySelector('[data-testid="sidebar-approvals"]').click(); return true`)
      await s.attendi(`!document.querySelector('[data-testid="approvals-center"]')`, { entro: 5_000, motivo: 'centro Da approvare richiuso' })
      await premiCmdBackslash(s)
    }

    // Ripulisci le richieste e prova top-search e top-new
    withDb(s, (db) => {
      db.prepare(`UPDATE agents SET status = 'idle' WHERE id = 'agent_bo_bollette'`).run()
      db.prepare(`DELETE FROM approvals WHERE id LIKE 'bo-probe-appr-%'`).run()
      db.prepare(`DELETE FROM entries WHERE kind = 'approval' AND meta LIKE '%bo-probe-appr-%'`).run()
    })
    await s.attendi(`${NO_VISIBLE_ASIDE} && !!document.querySelector('[data-testid="top-search"]')`, { entro: 6_000, motivo: 'barra chiusa per top-search' })
    await s.eval(`document.querySelector('[data-testid="top-search"]')?.click(); return true`)
    // «Cerca» è una finestra al centro, come nei mockup approvati
    await s.attendi(`document.activeElement?.tagName === 'INPUT' && !!document.activeElement.closest('[role="dialog"]')`, { entro: 6_000, motivo: 'ricerca aperta e a fuoco' })
    const searchFocused = await s.eval(`return document.activeElement?.tagName === 'INPUT' && !!document.activeElement.closest('[role="dialog"]')`)
    await premiEsc(s)
    await s.attendi(`!document.querySelector('[role="dialog"]')`, { entro: 5_000, motivo: 'ricerca chiusa' })
    await s.attendi(`${NO_VISIBLE_ASIDE} && !!document.querySelector('[data-testid="top-new"]')`, { entro: 6_000, motivo: 'barra chiusa per top-new' })
    await s.eval(`document.querySelector('[data-testid="top-new"]')?.click(); return true`)
    await s.attendi(`!!document.querySelector('[role="dialog"]')`, { entro: 6_000, motivo: 'dialogo Nuovo aperto da top-new' })
    const newOpened = await s.eval(`return !!document.querySelector('[role="dialog"]')`)
    await premiEsc(s)
    await s.attendi(`!document.querySelector('[role="dialog"]')`, { entro: 5_000, motivo: 'dialogo Nuovo chiuso' })

    const ok = reachedPill && openedByKey && arrowMoved && closedByEsc && focusBackOnPill
      && firstRowInfo.testid === 'attention-menu-approvals' && firstRowInfo.text.includes('2 richieste')
      && centerOpened && searchFocused && newOpened
    check('18. Da approvare (2 richieste) apre il centro; tastiera Tab/Invio/↓/Esc+fuoco; top-search e top-new', ok, JSON.stringify({ reachedPill, openedByKey, activeBeforeArrow, activeAfterArrow, arrowMoved, closedByEsc, focusBackOnPill, firstRowInfo, centerOpened, searchFocused, newOpened }))
  }

  // ---- 19. Finestra 900x640: toggle abilitato, cassetto aria-modal con velo, chat invariata, Esc + focus, clic bot chiude ----
  s.scena('19-cassetto-900')
  {
    await s.viewport(900, 640)
    await s.eval(`window.dispatchEvent(new Event('resize')); return true`)
    await sleep(150)
    await s.attendi(`window.innerWidth === 900 && ${NO_VISIBLE_ASIDE} && !!document.querySelector('[data-testid="sidebar-toggle"]')`, { entro: 6_000, motivo: 'finestra 900 in modo cassetto' })
    const toggleEnabled = await s.eval(`const b = document.querySelector('[data-testid="sidebar-toggle"]'); return !!b && !b.disabled`)
    const chatBefore = await s.eval(`const r = document.querySelector('main')?.getBoundingClientRect(); return r ? Math.round(r.width) : 0`)
    await s.eval(`document.querySelector('[data-testid="sidebar-toggle"]')?.click(); return true`)
    await s.attendi(`!!document.querySelector('[data-testid="sidebar-drawer"]') && !!document.querySelector('[data-testid="sidebar-drawer-backdrop"]')`, { entro: 6_000, motivo: 'cassetto aperto' })
    const drawerInfo = await s.eval(`
      const d = document.querySelector('[data-testid="sidebar-drawer"]')
      const b = document.querySelector('[data-testid="sidebar-drawer-backdrop"]')
      const m = document.querySelector('main')?.getBoundingClientRect()
      return { modal: d?.getAttribute('aria-modal') === 'true', role: d?.getAttribute('role'), hasBackdrop: !!b, chatW: m ? Math.round(m.width) : 0 }
    `)
    await premiEsc(s)
    await s.attendi(`!document.querySelector('[data-testid="sidebar-drawer"]')`, { entro: 5_000, motivo: 'cassetto chiuso con Esc' })
    const focusBack = await s.attendi(`document.activeElement?.getAttribute('data-testid') === 'sidebar-toggle'`, { entro: 2_000, motivo: 'fuoco tornato a sidebar-toggle' }).then(() => true).catch(() => false)
    await s.eval(`document.querySelector('[data-testid="sidebar-toggle"]')?.click(); return true`)
    await s.attendi(`!!document.querySelector('[data-testid="sidebar-drawer"] [data-agent="agent_bo_ordini"]')`, { entro: 6_000, motivo: 'cassetto riaperto' })
    await s.eval(`document.querySelector('[data-testid="sidebar-drawer"] [data-agent="agent_bo_ordini"] button')?.click(); return true`)
    await s.attendi(`!document.querySelector('[data-testid="sidebar-drawer"]')`, { entro: 6_000, motivo: 'cassetto chiuso dopo scelta bot' })
    const ordiniOpened = await s.eval(`return (document.querySelector('main')?.textContent ?? '').includes('Ordini')`)
    const ok = toggleEnabled && drawerInfo.modal && drawerInfo.hasBackdrop && drawerInfo.chatW === chatBefore && focusBack && ordiniOpened
    check('19. 900x640: cassetto aria-modal con velo, chat invariata, Esc+focus, clic bot chiude', ok, JSON.stringify({ toggleEnabled, chatBefore, drawerInfo, focusBack, ordiniOpened }))
  }

  // ---- 20. Bordo trascinato sotto i 200 px → hidden; ⌘\ la riapre alla larghezza di prima ----
  s.scena('20-trascina-bordo')
  {
    await s.viewport(1280, 800)
    await s.eval(`window.dispatchEvent(new Event('resize')); return true`)
    await sleep(150)
    await s.attendi(`window.innerWidth === 1280`, { entro: 6_000, motivo: 'finestra tornata a 1280' })
    await premiCmdBackslash(s)
    await s.attendi(HAS_VISIBLE_SIDEBAR, { entro: 6_000, motivo: 'barra riaperta a 1280' })
    const widthBefore = await s.eval(`return Math.round(document.querySelector('aside nav').closest('aside').getBoundingClientRect().width)`)
    const handle = await s.eval(`const h = document.querySelector('aside .cursor-col-resize'); const r = h?.getBoundingClientRect(); return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null`)
    await s.mouse({ type: 'mousePressed', x: handle.x, y: handle.y, button: 'left', clickCount: 1 })
    await s.mouse({ type: 'mouseMoved', x: 120, y: handle.y, button: 'left' })
    await s.mouse({ type: 'mouseReleased', x: 120, y: handle.y, button: 'left', clickCount: 1 })
    await s.attendi(NO_VISIBLE_ASIDE, { entro: 6_000, motivo: 'barra chiusa trascinando sotto 200px' })
    const hiddenAfterDrag = await s.eval(`return ${NO_VISIBLE_ASIDE}`)
    await premiCmdBackslash(s)
    await s.attendi(HAS_VISIBLE_SIDEBAR, { entro: 6_000, motivo: 'barra riaperta con ⌘\\' })
    const widthAfter = await s.eval(`return Math.round(document.querySelector('aside nav').closest('aside').getBoundingClientRect().width)`)
    check('20. bordo trascinato sotto 200px → hidden; ⌘\\ riapre alla larghezza di prima', hiddenAfterDrag && widthAfter === widthBefore, JSON.stringify({ widthBefore, hiddenAfterDrag, widthAfter }))
  }

  // ---- 21. Riavvio vero: la barra chiusa resta chiusa ----
  s.scena('21-riavvio-chiusa')
  {
    await premiCmdBackslash(s)
    await s.attendi(NO_VISIBLE_ASIDE, { entro: 5_000, motivo: 'barra chiusa prima del riavvio' })
    log('spengo app e daemon per il riavvio con barra chiusa (controllo 21)…')
    await fermaAppEDaemon()
    s = await avviaApp()
    s.scena('21-dopo-riavvio-chiusa')
    await s.attendi(`!!document.querySelector('[data-testid="sidebar-toggle"]') && !!document.querySelector('[data-testid="top-search"]')`, { entro: 25_000, motivo: 'app riavviata con barra chiusa' })
    const stillClosed = await s.eval(`return (${NO_VISIBLE_ASIDE}) && !!document.querySelector('[data-testid="top-new"]')`)
    check('21. riavvio vero: la barra chiusa resta chiusa', stillClosed, JSON.stringify({ stillClosed }))
  }

  // ---- 22–23 (tappa 5, BC6): fascia dei semafori leggibile sopra il testo che scorre ----
  // Semina una conversazione lunga (tabella larga + paragrafi) su Appunti così
  // lo scorrimento porta una riga di testo nitido esattamente sotto la fascia.
  const LONG_MD_BC6 = [
    '# Riepilogo operativo fornitori e consegne',
    '',
    'Abbiamo confrontato i tempi medi di consegna e la regolarità di fatturazione dei fornitori principali nel trimestre corrente. I dati qui sotto riassumono le voci verificate dal reparto acquisti.',
    '',
    '| Fornitore | Consegna media | Qualità | Note operative dettagliate |',
    '| :--- | :--- | :--- | :--- |',
    '| Rossi & Fratelli SRL | 3 giorni lavorativi | buona | pagamenti puntuali a 30 giorni fine mese |',
    '| Bianchi & Compagni SPA | 5 giorni lavorativi | ottima | richiede anticipo del 20% alla conferma ordine |',
    '| Verdi Distribuzione SNC | 2 giorni lavorativi | buona | convenzione attiva dal primo del mese scorso |',
    '| Neri Logistica Industriale | 4 giorni lavorativi | ottima | spedizione diretta al magazzino centrale |',
    '',
    ...Array.from({ length: 14 }, (_, i) => `Paragrafo di verifica numero ${i + 1}: il testo continua lungo tutta la colonna di lettura da 720 pixel per garantire uno scorrimento ampio e portare la tabella esattamente dietro la fascia alta dei controlli.`)
  ].join('\n')

  const misuraFasciaSopraTesto = async (sCur) => {
    const geom = await sCur.eval(`return (() => {
      const sc = document.querySelector('main .overflow-y-auto')
      if (!sc) return { err: 'no-scroll-container' }
      const target = sc.querySelector('table tbody tr:nth-child(2)') ?? sc.querySelector('table tbody tr') ?? sc.querySelector('p')
      if (!target) return { err: 'no-target-text' }
      const sr = sc.getBoundingClientRect()
      const tr0 = target.getBoundingClientRect()
      sc.scrollTop = Math.max(0, sc.scrollTop + (tr0.top - sr.top) - 18)
      const tr = target.getBoundingClientRect()

      const unionIds = ['sidebar-toggle', 'top-new', 'top-search', 'attention-pill']
      const uRects = unionIds.map((id) => document.querySelector('[data-testid="' + id + '"]')?.getBoundingClientRect()).filter((r) => r && r.width > 0 && r.height > 0)
      if (!uRects.length) return { err: 'no-strip-rects' }
      const minL = Math.min(...uRects.map((r) => r.left))
      const minT = Math.min(...uRects.map((r) => r.top))
      const maxR = Math.max(...uRects.map((r) => r.right))
      const maxB = Math.max(...uRects.map((r) => r.bottom))
      const x = Math.max(0, Math.floor(minL) - 4)
      const y = Math.max(0, Math.floor(minT) - 4)
      const right = Math.min(window.innerWidth, Math.ceil(maxR) + 4)
      const bottom = Math.min(50, Math.ceil(maxB) + 4)

      const ctrlSel = '[data-testid="sidebar-toggle"], [data-testid="top-new"], [data-testid="top-search"], [data-testid="attention-pill"]'
      const ctrlRects = [...document.querySelectorAll(ctrlSel)]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0)
        .map((r) => ({ left: Math.floor(r.left), right: Math.ceil(r.right) }))

      const head = document.querySelector('[data-col-head="chat"]')
      const backdropFilter = head ? getComputedStyle(head).backdropFilter : null
      const dark = document.documentElement.classList.contains('dark')
      return {
        clip: { x, y, width: right - x, height: bottom - y },
        ctrlRects,
        textRect: { left: Math.round(tr.left), right: Math.round(tr.right), top: Math.round(tr.top), bottom: Math.round(tr.bottom), text: (target.textContent ?? '').trim().slice(0, 60) },
        backdropFilter,
        dark
      }
    })()`)
    if (geom.err) return geom
    const png = await sCur.captureClip(geom.clip)
    const clipPath = join(tmp, 'clip-bc6.png')
    writeFileSync(clipPath, png)
    const r = spawnSync(MAGICK, [clipPath, '-colorspace', 'Gray', '-depth', '8', 'gray:-'], { maxBuffer: 10 * 1024 * 1024 })
    if (r.status !== 0) throw new Error('magick gray fallito: ' + (r.stderr?.toString() ?? ''))
    const buf = r.stdout
    const { x, width, height } = geom.clip
    const isFreeCol = (col) => {
      const gx = x + col
      return geom.ctrlRects.every((cr) => gx < cr.left || gx >= cr.right)
    }
    let maxDiff = 0
    let freeCols = 0
    let freeColsOverText = 0
    for (let col = 0; col < width; col++) {
      if (isFreeCol(col)) {
        freeCols++
        const gx = x + col
        if (gx >= geom.textRect.left && gx < geom.textRect.right) freeColsOverText++
      }
    }
    for (let row = 0; row < height; row++) {
      const off = row * width
      for (let col = 1; col < width; col++) {
        if (!isFreeCol(col - 1) || !isFreeCol(col)) continue
        const d = Math.abs(buf[off + col] - buf[off + col - 1])
        if (d > maxDiff) maxDiff = d
      }
    }
    return { maxDiff, freeCols, freeColsOverText, clip: geom.clip, textRect: geom.textRect, backdropFilter: geom.backdropFilter, dark: geom.dark }
  }

  // Semina il messaggio lungo su Appunti, apri Appunti e imposta Bollette in attesa per il controllo 22
  withDb(s, (db) => {
    const ins = db.prepare(`INSERT INTO entries(agent_id, kind, role, content, meta, created_at) VALUES(?,?,?,?,?,?)`)
    ins.run('agent_bo_appunti', 'user-message', 'user', 'Fammi il riepilogo operativo dei fornitori.', null, ISTANTE_FERMO - 2 * 60_000)
    ins.run('agent_bo_appunti', 'send-message', 'assistant', LONG_MD_BC6, null, ISTANTE_FERMO - 60_000)
    db.prepare(`UPDATE agents SET status = 'paused-for-approval' WHERE id = 'agent_bo_bollette'`).run()
  })

  // ---- 22. Fascia leggibile sopra il testo che scorre, a 900x640 ----
  s.scena('22-fascia-900')
  {
    await s.viewport(1280, 800)
    await s.eval(`location.reload(); return true`)
    await s.attendi(`!!document.querySelector('[data-testid="sidebar-toggle"]')`, { entro: 20_000, motivo: 'reload per controllo 22' })
    await premiCmdBackslash(s)
    await s.attendi(`!!document.querySelector('aside nav [data-agent="agent_bo_appunti"]')`, { entro: 8_000, motivo: 'barra aperta per scegliere Appunti (22)' })
    await s.eval(`document.querySelector('[data-agent="agent_bo_appunti"] button')?.click(); return true`)
    await s.attendi(`!!document.querySelector('main table tbody tr')`, { entro: 8_000, motivo: 'tabella di Appunti visibile' })
    await s.eval(`document.querySelector('button[aria-label="Chiudi il pannello"]')?.click(); return true`)
    await s.viewport(900, 640)
    await s.eval(`window.dispatchEvent(new Event('resize')); return true`)
    await sleep(200)
    await s.attendi(`window.innerWidth === 900 && ${NO_VISIBLE_ASIDE} && (document.querySelector('[data-testid="attention-pill-waiting"]')?.textContent ?? '').trim() === '1'`, { entro: 8_000, motivo: '900 con pillola 1 voce di attenzione' })
    await s.tema('chiaro')
    const m22 = await misuraFasciaSopraTesto(s)
    const ok22 = !m22.err && m22.freeColsOverText >= 4 && m22.textRect.top <= 26 && m22.textRect.bottom >= 26 && m22.maxDiff <= 12
    check('22. fascia leggibile sopra testo scorso a 900x640 (maxDiff ≤ 12)', ok22, JSON.stringify(m22))
  }

  // ---- 23. Fascia leggibile sopra il testo che scorre a 1280x800 con 20 voci, chiaro e scuro ----
  s.scena('23-fascia-1280-venti')
  {
    withDb(s, (db) => {
      for (const id of ['agent_bo_bollette', 'agent_bo_spesa', 'agent_bo_contabile', 'agent_bo_ordini', 'agent_bo_newsletter']) {
        db.prepare(`UPDATE agents SET status = 'paused-for-approval' WHERE id = ?`).run(id)
      }
    })
    seminaExtra15(s, 'paused-for-approval')
    await s.viewport(1280, 800)
    await s.eval(`location.reload(); return true`)
    await s.attendi(`!!document.querySelector('[data-testid="sidebar-toggle"]')`, { entro: 20_000, motivo: 'reload per controllo 23' })
    const asideOpen = await s.eval(`return ${HAS_VISIBLE_SIDEBAR}`)
    if (!asideOpen) {
      await premiCmdBackslash(s)
      await s.attendi(HAS_VISIBLE_SIDEBAR, { entro: 6_000, motivo: 'barra aperta per scegliere Appunti (23)' })
    }
    await s.eval(`document.querySelector('[data-agent="agent_bo_appunti"] button')?.click(); return true`)
    await s.attendi(`!!document.querySelector('main table tbody tr')`, { entro: 8_000, motivo: 'tabella Appunti aperta (23)' })
    // Tieni il pannello destro aperto (o aprilo) così la colonna di lettura (720 px) inizia sotto la fascia anche a 1280 con la pillola compatta
    await s.eval(`if (!document.querySelector('button[aria-label="Chiudi il pannello"]')) document.querySelector('[data-testid="chat-panel-toggle"], button[aria-label*="pannello"], button[title*="pannello"]')?.click(); return true`)
    await premiCmdBackslash(s)
    await s.attendi(`${NO_VISIBLE_ASIDE} && (document.querySelector('[data-testid="attention-pill-waiting"]')?.textContent ?? '').trim() === '20'`, { entro: 8_000, motivo: 'barra chiusa a 1280 con pillola 20 voci' })
    await s.tema('chiaro')
    const m23Chiaro = await misuraFasciaSopraTesto(s)
    await s.tema('scuro')
    const m23Scuro = await misuraFasciaSopraTesto(s)
    await s.tema('chiaro')
    pulisciExtra15(s)
    const okChiaro = !m23Chiaro.err && m23Chiaro.dark === false && m23Chiaro.freeColsOverText >= 4 && m23Chiaro.textRect.top <= 26 && m23Chiaro.textRect.bottom >= 26 && m23Chiaro.maxDiff <= 12
    const okScuro = !m23Scuro.err && m23Scuro.dark === true && m23Scuro.freeColsOverText >= 4 && m23Scuro.textRect.top <= 26 && m23Scuro.textRect.bottom >= 26 && m23Scuro.maxDiff <= 12
    check('23. fascia leggibile sopra testo scorso a 1280x800 con 20 voci, chiaro e scuro (maxDiff ≤ 12)', okChiaro && okScuro, JSON.stringify({ chiaro: m23Chiaro, scuro: m23Scuro }))
  }

  fotografiaLlama = fotografaLlamaServerDellaCorsa({ prefix: PREFIX, radice: tmp, home, pidApp: app?.pid ?? null })
  log(`riepilogo: ${23 - failed}/23 verdi, ${failed} rossi`)
} catch (e) {
  console.error('[fase-barra-ordine] FATAL:', e?.stack ?? e)
  failed++
} finally {
  releaseModelHold()
  try { proxyServer?.close() } catch { /* già chiuso */ }
  modello.chiudi()
  await servizio.chiudi().catch(() => undefined)
  await fermaAppEDaemon()
  const tentativi = leggiTentativiLocali(data)
  if (tentativi.length > 0) {
    console.error('[fase-barra-ordine] ✗ I1: servizi locali veri toccati —', messaggioTentativiLocali(tentativi))
    failed++
  }
  const clean = await cleanupProbeRun({ pids: [], prefix: PREFIX, dirs: [tmp], log: () => undefined, capMs: 20_000 }).catch(() => ({ left: ['?'] }))
  if (clean.left.length > 0) {
    console.error('[fase-barra-ordine] ERRORE DI PULIZIA:', clean.left.join(', '))
    failed++
  }
  const llama = llamaServerDellaCorsa({ prefix: PREFIX, radice: tmp, home, fotografia: fotografiaLlama })
  if (llama.length > 0) {
    console.error('[fase-barra-ordine] ✗ I2: llama-server rimasti vivi —', messaggioLlamaServer(llama))
    failed++
  }
  log('pulizia:', clean.left.length === 0 ? 'nessuna cartella rimasta' : clean.left.join(', '))
}

process.exit(failed === 0 ? 0 : 1)
