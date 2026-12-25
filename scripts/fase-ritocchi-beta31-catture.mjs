#!/usr/bin/env node
// Catture della fase ritocchi-beta31 (chiaro e scuro, 1280x800, guardia tema BC7)
// in docs/catture/ritocchi-beta31/. Nessuna rete fuori da 127.0.0.1.
//
//   node scripts/fase-ritocchi-beta31-catture.mjs
import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ROOT, TMP_BASE, portaLibera, argvDellApp, apriCdp,
  leggiTentativiLocali, messaggioTentativiLocali,
  fotografaLlamaServerDellaCorsa, llamaServerDellaCorsa, messaggioLlamaServer
} from './lib/sonda.mjs'
import { withDb, ISTANTE_FERMO, SETTINGS_ROOT } from './lib/scene.mjs'
import { INTERRUTTORI_GALLERIA } from './lib/galleria-interruttori.mjs'
import { stopProbeDaemons } from './lib/probe-daemons.mjs'
import { cleanupProbeRun } from './lib/probe-rm.mjs'

const PREFIX = 'sandbot-ritocchi-beta31-catture'
const ELECTRON = join(ROOT, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron')
const MAGICK = '/opt/homebrew/bin/magick'
const DEST = join(ROOT, 'docs', 'catture', 'ritocchi-beta31')
const T0 = Date.now()
const log = (...a) => console.log('[ritocchi-beta31-catture]', `+${((Date.now() - T0) / 1000).toFixed(1)}s`, ...a)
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

const SOLO_TAPPA2 = process.argv.includes('--tappa2')
mkdirSync(DEST, { recursive: true })
const tmp = mkdtempSync(`${TMP_BASE}/${PREFIX}-`)
const data = join(tmp, 'data')
const home = join(tmp, 'home')
const fakeScreenDir = mkdtempSync(`${TMP_BASE}/rb31c-`)
const dbPath = join(data, 'data', 'sandbot.db')
const fileScena = join(tmp, 'scena-corrente.txt')
mkdirSync(data, { recursive: true })
mkdirSync(home, { recursive: true })

const spawnFakeRfb = (sockPath) => {
  const child = spawn(process.execPath, [join(ROOT, 'scripts', 'fase-ritocchi-beta31-probe.mjs'), '--rfb-server', sockPath], {
    stdio: ['pipe', 'pipe', 'pipe']
  })
  let sawListening = false
  let buf = ''
  child.stdout.on('data', (d) => {
    buf += d.toString()
    let i
    while ((i = buf.indexOf('\n')) !== -1) {
      try { if (JSON.parse(buf.slice(0, i)).t === 'listening') sawListening = true } catch { /* ignore */ }
      buf = buf.slice(i + 1)
    }
  })
  return {
    pid: child.pid,
    ready: () => new Promise((resolve, reject) => {
      const t = setInterval(() => { if (sawListening) { clearInterval(t); resolve() } }, 40)
      setTimeout(() => { clearInterval(t); reject(new Error('rfb-server non parte su ' + sockPath)) }, 10_000).unref?.()
    }),
    close: () => { try { child.kill('SIGTERM') } catch { /* ignore */ } }
  }
}

const startFakeOllama = async () => {
  const models = [
    { name: 'prova:cloud', model: 'prova:cloud', size: 0, digest: 'rb-cloud-1', details: { family: 'prova', parameter_size: 'cloud' } },
    { name: 'prova:7b', model: 'prova:7b', size: 4_000_000_000, digest: 'rb-local-7b', details: { family: 'prova', parameter_size: '7B' } }
  ]
  const requests = []
  const chunk = (model, delta, finish = null, usage) =>
    `data: ${JSON.stringify({ id: 'chatcmpl-rb', object: 'chat.completion.chunk', created: 1, model, choices: [{ index: 0, delta, finish_reason: finish }], ...(usage ? { usage } : {}) })}\n\n`
  const srv = createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0]
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      if (req.method === 'GET' && path === '/api/tags') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ object: 'list', models }))
        return
      }
      if (req.method === 'POST' && path === '/api/show') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ details: { family: 'prova' }, model_info: { 'general.architecture': 'prova' }, capabilities: ['completion', 'tools'] }))
        return
      }
      if (req.method === 'POST' && path.endsWith('/chat/completions')) {
        let parsed = {}
        try { parsed = JSON.parse(body) } catch { /* ignore */ }
        const model = String(parsed.model ?? 'prova:7b')
        requests.push({ model, at: Date.now() })
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.write(chunk(model, { role: 'assistant', content: '' }))
        res.write(chunk(model, { content: `Risposta da ${model}.` }))
        res.write(chunk(model, {}, 'stop', { prompt_tokens: 1200, completion_tokens: 340, total_tokens: 1540 }))
        res.write('data: [DONE]\n\n')
        res.end()
        return
      }
      res.writeHead(404, { 'content-type': 'application/json' })
      res.end('{}')
    })
  })
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  return {
    url: `http://127.0.0.1:${srv.address().port}`,
    requests,
    close: () => new Promise((r) => { srv.closeAllConnections?.(); srv.close(() => r()) })
  }
}

const startFakeCompat = async (modelIds) => {
  const srv = createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0]
    req.resume()
    if (path.endsWith('/models')) {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ data: modelIds.map((id) => ({ id })) }))
      return
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end('{}')
  })
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  return {
    url: `http://127.0.0.1:${srv.address().port}/v1`,
    close: () => new Promise((r) => { srv.closeAllConnections?.(); srv.close(() => r()) })
  }
}

let app = null
let cdp = null
let appLog = ''
let env = null

const httpJson = async (port, path) => (await fetch(`http://127.0.0.1:${port}${path}`).then((r) => r.json()))

const avviaApp = async () => {
  const debugPort = await portaLibera()
  log('avvio app (CDP', debugPort + ')')
  app = spawn(ELECTRON, argvDellApp(debugPort, INTERRUTTORI_GALLERIA), { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] })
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
    db: dbPath,
    tmp,
    debugPort,
    scena: (nome) => { writeFileSync(fileScena, String(nome)); return String(nome) },
    eval: async (expr) => {
      const r = await cdp.send('Runtime.evaluate', { expression: `((async () => { ${expr} })())`, awaitPromise: true, returnByValue: true })
      if (r.exceptionDetails) throw new Error('renderer: ' + JSON.stringify(r.exceptionDetails.exception?.description ?? r.exceptionDetails).slice(0, 400))
      return r?.result?.value
    },
    rpc: async (callExpr) => {
      for (let i = 0; i < 10; i++) {
        try {
          return await s.eval(`if (!window.sandbot) throw new Error('preload non pronto'); return await window.sandbot.${callExpr}`)
        } catch (e) {
          if (i === 9) throw e
          await sleep(300)
        }
      }
    },
    attendi: async (espr, { entro = 12_000, motivo = 'condizione' } = {}) => {
      const end = Date.now() + entro
      let last = null
      for (;;) {
        try {
          last = await s.eval(`return (${espr})`)
          if (last !== null && last !== undefined && last !== false) return last
        } catch (e) { last = String(e.message) }
        if (Date.now() > end) throw new Error(`attesa scaduta (${entro}ms): ${motivo} — ${JSON.stringify(last)?.slice(0, 200)}`)
        await sleep(60)
      }
    },
    viewport: async (w, h) => {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, mobile: false, deviceScaleFactor: 1 })
      await sleep(200)
    },
    tema: async (t) => {
      await s.eval(`document.documentElement.classList.${t === 'scuro' ? 'add' : 'remove'}('dark'); return true`)
      await sleep(450)
    },
    mouse: async (desc) => cdp.send('Input.dispatchMouseEvent', desc),
    tasto: async (desc) => cdp.send('Input.dispatchKeyEvent', desc),
    screenshotRaw: async () => {
      const r = await cdp.send('Page.captureScreenshot', { format: 'png' })
      return Buffer.from(r.data, 'base64')
    }
  }
  await s.viewport(1280, 800)
  return s
}

const cdpLeftClick = async (s, x, y) => {
  await s.mouse({ type: 'mouseMoved', x, y, button: 'none', buttons: 0 })
  await sleep(40)
  await s.mouse({ type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 })
  await sleep(30)
  await s.mouse({ type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 })
}

const apriImpostazioni = async (s) => {
  if (await s.eval(`return !!(${SETTINGS_ROOT})`)) return
  await s.eval(`
    const trig = document.querySelector('[data-testid="account-menu-trigger"]')
    trig.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1 }))
    trig.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 1 }))
    trig.click()
    return true
  `)
  await s.attendi(`[...document.querySelectorAll('[role="menuitem"]')].some((m) => (m.textContent ?? '').trim() === 'Impostazioni')`, { entro: 5_000, motivo: 'menu account' })
  await s.eval(`[...document.querySelectorAll('[role="menuitem"]')].find((e) => (e.textContent ?? '').trim() === 'Impostazioni')?.click(); return true`)
  await s.attendi(`!!(${SETTINGS_ROOT})`, { entro: 8_000, motivo: 'Impostazioni aperte' })
}

const chiudiImpostazioni = async (s) => {
  await s.eval(`const d = ${SETTINGS_ROOT}; d?.querySelector('button[aria-label="Chiudi"]')?.click(); return true`)
  await s.attendi(`!(${SETTINGS_ROOT})`, { entro: 5_000, motivo: 'Impostazioni chiuse' }).catch(() => undefined)
}

const vaiScheda = async (s, nome) => {
  await apriImpostazioni(s)
  await s.eval(`
    const dlg = ${SETTINGS_ROOT}
    const btn = [...dlg.querySelectorAll('nav button')].find((b) => (b.textContent ?? '').trim() === ${JSON.stringify(nome)})
    if (!btn) throw new Error('scheda non trovata: ' + ${JSON.stringify(nome)})
    btn.click()
    return true
  `)
  await sleep(250)
}

const verificaTemaPrimaDiScrivere = async (s, fileNome, tema, pngBuf) => {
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
  // pixel (5,5) sta dentro la finestra; quando un dialogo modale copre con un velo scuro, controlliamo bodyLum e pixel (5,5)
  const px = spawnSync(MAGICK, [tmpPng, '-crop', '1x1+5+5', '+repage', '-format', '%[fx:luminance]', 'info:'], { encoding: 'utf8' })
  if (px.status !== 0) throw new Error(`BC7 guardia magick fallita su ${fileNome}: ${px.stderr}`)
  const pxLum = Number.parseFloat((px.stdout ?? '').trim())
  // In chiaro con dialogo modale (backdrop bg-black/50) il pixel (5,5) è sul velo grigio (~0.45): controlliamo un pixel dentro il dialogo se presente, altrimenti (5,5)
  let checkLum = pxLum
  const hasModal = await s.eval(`return !!(${SETTINGS_ROOT})`)
  if (hasModal) {
    const pxDlg = spawnSync(MAGICK, [tmpPng, '-crop', '1x1+640+120', '+repage', '-format', '%[fx:luminance]', 'info:'], { encoding: 'utf8' })
    const dlgLum = Number.parseFloat((pxDlg.stdout ?? '').trim())
    if (Number.isFinite(dlgLum)) checkLum = dlgLum
  }
  const ok = tema === 'scuro'
    ? (bodyLum.lum < 0.25 && checkLum < 0.25)
    : (bodyLum.lum > 0.75 && checkLum > 0.75)
  if (!ok) {
    throw new Error(`BC7 guardia tema FALLITA su ${fileNome} (atteso ${tema}): bodyLum=${bodyLum.lum.toFixed(3)} (${bodyLum.bg}), pxLum=${checkLum.toFixed(3)}`)
  }
  return { bodyLum: bodyLum.lum, pxLum: checkLum }
}

const scatto = async (s, nome, tema, { neutro = true } = {}) => {
  const fileNome = `${nome}-${tema}.png`
  const percorso = join(DEST, fileNome)
  await s.eval(`await document.fonts.ready; return true`)
  await cdp.send('Page.bringToFront').catch(() => undefined)
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  if (neutro) {
    await s.mouse({ type: 'mouseMoved', x: 1277, y: 3, button: 'none', buttons: 0 })
  }
  await sleep(200)
  const buf = await s.screenshotRaw()
  const g = await verificaTemaPrimaDiScrivere(s, fileNome, tema, buf)
  writeFileSync(percorso, buf)
  const r = spawnSync(MAGICK, [percorso, '-strip', percorso])
  if (r.status !== 0) throw new Error('magick -strip fallito su ' + percorso)
  log('OK', fileNome, `guardia[${tema}]: bodyLum=${g.bodyLum.toFixed(3)} pxLum=${g.pxLum.toFixed(3)}`)
}

let fotografiaLlama = new Map()
let fakeOllama = null
let fakeDeepseek = null
let fakeZai = null
let rfbView = null
let rfbControl = null
let pipCdp = null

try {
  fakeOllama = await startFakeOllama()
  fakeDeepseek = await startFakeCompat(['deepseek-chat', 'deepseek-reasoner'])
  fakeZai = await startFakeCompat(['glm-5.3', 'glm-5.3-flash'])
  rfbView = spawnFakeRfb(join(fakeScreenDir, 'vnc-view.sock'))
  rfbControl = spawnFakeRfb(join(fakeScreenDir, 'vnc-control.sock'))
  await rfbView.ready()
  await rfbControl.ready()
  env = {
    HOME: home,
    ...(process.env.SANDBOT_TEST_TMP_BASE ? { TMPDIR: process.env.SANDBOT_TEST_TMP_BASE } : {}),
    PATH: process.env.PATH,
    SQLITE_TMPDIR: tmp,
    SANDBOT_TEST_USER_DATA: data,
    SANDBOT_TEST_FAKE_KEYCHAIN: join(data, 'keychain-finta.json'),
    SANDBOT_TEST_FAKE_SAFESTORAGE: join(data, 'safestorage-finta.json'),
    SANDBOT_TEST_LOCAL_LLM_URLS: `ollama=${fakeOllama.url}`,
    SANDBOT_TEST_LOCAL_LLM_SCENE: fileScena,
    SANDBOT_TEST_FAKE_SCREEN_SOCKET: fakeScreenDir,
    SANDBOT_TEST_FAKE_BROWSER_MCP: join(ROOT, 'scripts', 'fake-browser-mcp.mjs')
  }

  const s = await avviaApp()
  s.scena('setup')

  await s.rpc(`saveProvider(${JSON.stringify({ id: 'ollama', name: 'Ollama', kind: 'ollama', baseUrl: fakeOllama.url, apiKey: '', enabled: true })})`)
  await s.rpc(`saveProvider(${JSON.stringify({ id: 'prov_deepseek', name: 'DeepSeek', kind: 'openai-compatible', baseUrl: fakeDeepseek.url, apiKey: 'sk-test-ds', enabled: true })})`)
  await s.rpc(`saveProvider(${JSON.stringify({ id: 'prov_zai', name: 'Z.ai', kind: 'openai-compatible', baseUrl: fakeZai.url, apiKey: 'sk-test-zai', enabled: true })})`)
  await s.rpc(`settingsSet('models.main', ${JSON.stringify({ providerId: 'ollama', model: 'prova:7b', thinking: null })})`)
  await s.rpc(`settingsSet('sandbox.mode', 'host')`).catch(() => undefined)

  for (let round = 0; round < 5; round++) {
    for (const step of ['welcome', 'model', 'computer', 'approvals']) {
      await s.rpc(`onboardingAdvance(${JSON.stringify(step)}, 'skipped')`).catch(() => undefined)
      await sleep(100)
    }
    if (await s.eval(`return !!document.querySelector('aside')`).catch(() => false)) break
  }
  await s.attendi(`!!document.querySelector('form textarea')`, { entro: 15_000, motivo: 'chat pronta' })

  const initialBots = await s.rpc(`listAgents()`)
  const mainId = initialBots[0].id
  await s.rpc(`updateAgent(${JSON.stringify(mainId)}, ${JSON.stringify({ name: 'Bot', providerId: 'ollama', model: 'prova:7b' })})`)

  const MIN = 60_000
  withDb(s, (db) => {
    db.prepare('UPDATE agents SET created_at = ? WHERE id = ?').run(ISTANTE_FERMO - 3 * 86_400_000, mainId)
    const ins = db.prepare(
      'INSERT INTO agents(id, name, description, provider_id, model, status, unread, created_at, section, avatar) VALUES(?,?,?,?,?,?,?,?,?,?)'
    )
    ins.run('agent_rb_cloud', 'Bollette', 'bot cloud', 'ollama', 'prova:cloud', 'idle', 0, ISTANTE_FERMO - 20 * MIN, '', JSON.stringify({ family: 'h-creature', color: 'c4' }))
    ins.run('agent_rb_local', 'Spesa', 'bot locale', 'ollama', 'prova:7b', 'idle', 0, ISTANTE_FERMO - 30 * MIN, '', JSON.stringify({ family: 'h-creature', color: 'c5' }))
    ins.run('agent_rb_altro', 'Contabile', 'bot sezione', 'ollama', 'prova:7b', 'idle', 0, ISTANTE_FERMO - 40 * MIN, 'Casa', JSON.stringify({ family: 'h-creature', color: 'c8' }))
    // Semina due chiamate di uso (una cloud, una locale) così «Uso e costi» è deterministico e pronto subito
    const now = Date.now()
    const insUse = db.prepare(
      'INSERT INTO model_usage(at, agent_id, provider_id, provider_kind, model, source, input, output, cache_read, cache_write, cost_usd) VALUES(?,?,?,?,?,?,?,?,?,?,?)'
    )
    insUse.run(now - 60_000, 'agent_rb_cloud', 'ollama', 'ollama', 'prova:cloud', 'turn', 12_400, 1_850, 0, 0, null)
    insUse.run(now - 30_000, 'agent_rb_local', 'ollama', 'ollama', 'prova:7b', 'turn', 8_200, 940, 0, 0, null)
  })
  // Notifiche: solo 1 bot acceso, gli altri spenti (per dopo-switch con 3 switch, uno acceso)
  await s.rpc(`settingsSet('notifications.disabled', ${JSON.stringify(['agent_rb_cloud', 'agent_rb_local', 'agent_rb_altro'])})`)
  await s.eval(`location.reload(); return true`)
  await s.attendi(`!!document.querySelector('aside nav [data-agent="agent_rb_cloud"]')`, { entro: 20_000, motivo: 'barra seminata' })

  const TEMI = ['chiaro', 'scuro']

  if (!SOLO_TAPPA2) {
  // 1 & 2. dopo-switch + dopo-orari (Impostazioni › Generali)
  for (const tema of TEMI) {
    await s.tema(tema)
    await vaiScheda(s, 'Generali')
    // dopo-orari: Finestra di consegna in vista
    await s.eval(`
      const dlg = ${SETTINGS_ROOT}
      const el = [...dlg.querySelectorAll('*')].find((x) => x.children.length === 0 && (x.textContent ?? '').trim() === 'Finestra di consegna')
      el?.scrollIntoView({ block: 'center' })
      return !!el
    `)
    await scatto(s, 'dopo-orari', tema)

    // dopo-switch: sezione Notifiche con 3+ switch di cui 1 acceso
    await s.eval(`
      const dlg = ${SETTINGS_ROOT}
      const el = [...dlg.querySelectorAll('*')].find((x) => x.children.length === 0 && (x.textContent ?? '').trim() === 'Notifiche')
      el?.scrollIntoView({ block: 'center' })
      return !!el
    `)
    await scatto(s, 'dopo-switch', tema)
  }

  // 3. dopo-modelli (Impostazioni › Modelli, selettore aperto con 3 gruppi)
  for (const tema of TEMI) {
    await s.tema(tema)
    await vaiScheda(s, 'Modelli')
    await s.eval(`
      const dlg = ${SETTINGS_ROOT}
      if (!dlg.querySelector('[role="listbox"]')) dlg.querySelector('button[role="combobox"]')?.click()
      return true
    `)
    await s.attendi(`(${SETTINGS_ROOT})?.querySelectorAll('[role="listbox"] [role="group"]').length >= 3`, { entro: 10_000, motivo: '3 gruppi in ModelSelect' })
    await scatto(s, 'dopo-modelli', tema, { neutro: false })
  }

  // 4. dopo-costi (Impostazioni › Uso e costi con modello cloud e locale)
  for (const tema of TEMI) {
    await s.tema(tema)
    await vaiScheda(s, 'Uso e costi')
    await s.attendi(`((${SETTINGS_ROOT})?.textContent ?? '').includes('ollama:prova:cloud')`, { entro: 8_000, motivo: 'Uso e costi caricato' })
    await scatto(s, 'dopo-costi', tema)
  }

  await chiudiImpostazioni(s)

  // 5. dopo-plugin-filtri (Plugin › Connettori)
  await s.eval(`
    const btn = [...document.querySelectorAll('aside button')].find((b) => (b.textContent ?? '').trim().startsWith('Plugin'))
    btn?.click()
    return !!btn
  `)
  await s.attendi(`!!document.querySelector('[data-testid="plugin-page"]')`, { entro: 10_000, motivo: 'Plugin aperto' })
  await s.eval(`
    const tab = [...document.querySelectorAll('[data-testid="plugin-page"] [role="tab"]')].find((t) => (t.textContent ?? '').trim() === 'Connettori')
    tab?.click()
    return !!tab
  `)
  await s.attendi(`!!document.querySelector('[data-testid="plugin-connector-filters"]')`, { entro: 8_000, motivo: 'Connettori aperto' })
  for (const tema of TEMI) {
    await s.tema(tema)
    await scatto(s, 'dopo-plugin-filtri', tema)
  }
  await s.eval(`document.querySelector('[data-testid="plugin-page"] button[aria-label="Torna alla chat"]')?.click(); return true`)
  await s.attendi(`!document.querySelector('[data-testid="plugin-page"]')`, { entro: 6_000, motivo: 'Plugin chiuso' }).catch(() => undefined)

  // 6. dopo-fissati (barra con 2 fissati)
  await s.rpc(`settingsSet('sidebar.pins', ${JSON.stringify(['a:' + mainId, 'a:agent_rb_cloud'])})`)
  await s.eval(`location.reload(); return true`)
  await s.attendi(`!!document.querySelector('[data-testid="sidebar-pins-separator"]')`, { entro: 15_000, motivo: '2 fissati con separatore' })
  for (const tema of TEMI) {
    await s.tema(tema)
    await scatto(s, 'dopo-fissati', tema)
  }

  // 7. dopo-nuova-sezione (il campo aperto col fuoco tramite clic CDP veri)
  await s.rpc(`settingsSet('sidebar.pins', ${JSON.stringify(['a:' + mainId])})`)
  await s.eval(`location.reload(); return true`)
  await s.attendi(`document.querySelector('[data-agent="agent_rb_cloud"]')?.getAttribute('data-pinned') === 'false'`, { entro: 15_000, motivo: 'ripristino 1 fissato' })
  for (const tema of TEMI) {
    await s.tema(tema)
    const rowPt = await s.eval(`
      const el = document.querySelector('[data-agent="agent_rb_cloud"]')
      el.scrollIntoView({ block: 'nearest' })
      const r = el.getBoundingClientRect()
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
    `)
    await s.mouse({ type: 'mouseMoved', x: rowPt.x, y: rowPt.y, button: 'none', buttons: 0 })
    await sleep(120)
    const morePt = await s.eval(`
      const btn = document.querySelector('[data-testid="row-more"][data-agent="agent_rb_cloud"]')
      const r = btn.getBoundingClientRect()
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
    `)
    await cdpLeftClick(s, morePt.x, morePt.y)
    await s.attendi(`!!document.querySelector('[role="menu"]')`, { entro: 5_000, motivo: 'menu riga aperto' })
    const subPt = await s.eval(`
      const el = [...document.querySelectorAll('[role="menuitem"]')].find((e) => (e.textContent ?? '').trim().startsWith('Sposta in'))
      const r = el.getBoundingClientRect()
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
    `)
    await s.mouse({ type: 'mouseMoved', x: subPt.x, y: subPt.y, button: 'none', buttons: 0 })
    await s.attendi(`[...document.querySelectorAll('[role="menuitem"]')].some((e) => (e.textContent ?? '').trim() === 'Nuova sezione…')`, { entro: 5_000, motivo: 'sottomenu aperto' })
    await sleep(120)
    const newSecPt = await s.eval(`
      const el = [...document.querySelectorAll('[role="menuitem"]')].find((e) => (e.textContent ?? '').trim() === 'Nuova sezione…')
      const r = el.getBoundingClientRect()
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
    `)
    await cdpLeftClick(s, newSecPt.x, newSecPt.y)
    await sleep(400)
    const focused = await s.eval(`const i = document.querySelector('input[data-testid="bot-new-section"]'); return !!i && document.activeElement === i`)
    if (!focused) throw new Error(`dopo-nuova-sezione (${tema}): campo non aperto o senza fuoco`)
    await scatto(s, 'dopo-nuova-sezione', tema, { neutro: false })
    await s.tasto({ type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await s.tasto({ type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await sleep(150)
  }
  }

  // ---- Tappa 2: R8 (dopo-titolo-lungo-{chiaro,scuro}.png) e R10 (dopo-pip-controllo.png) ----
  const LONG_DOC_TITLE = 'Relazione trimestrale consolidata di analisi operativa e piano investimenti 2026'
  const r8DocId = 'lib_r8_cattura'
  const r8DocDir = join(data, 'data', 'library', r8DocId)
  mkdirSync(r8DocDir, { recursive: true })
  writeFileSync(join(r8DocDir, 'v1.md'), `# ${LONG_DOC_TITLE}\n\n## Sintesi\n\nDocumento di prova con titolo lungo (80 caratteri) aperto a barra laterale chiusa.\n`)
  withDb(s, (db) => {
    db.prepare('INSERT OR REPLACE INTO library_items (id, kind, title, author_agent_id, created_at, updated_at, pinned, tainted, current_version, chart_kind, file_name, file_sha256, file_size, file_mime, archived) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(r8DocId, 'document', LONG_DOC_TITLE, mainId, ISTANTE_FERMO + 9000, ISTANTE_FERMO + 9000, 0, 0, 1, null, null, null, null, null, 0)
  })
  await s.eval(`location.reload(); return true`)
  await s.attendi(`!!document.querySelector('[data-testid="sidebar-approvals"]')`, { entro: 20_000, motivo: 'barra pronta per cattura R8' })
  // Apri Libreria -> documento lungo -> chiudi barra laterale
  await s.eval(`
    const nav = document.querySelector('[data-testid="sidebar-approvals"]')?.closest('nav')
    const btn = nav ? [...nav.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim().startsWith('Libreria')) : null
    btn?.click()
    return !!btn
  `)
  await s.attendi(`!!document.querySelector('[data-testid="library-open-${r8DocId}"]')`, { entro: 10_000, motivo: 'documento lungo in Libreria' })
  await s.eval(`document.querySelector('[data-testid="library-open-${r8DocId}"]')?.click(); return true`)
  await s.attendi(`!!document.querySelector('[data-testid="page-view"] [data-col-head="pagina"]') && (document.querySelector('[data-testid="page-view"] [data-col-head="pagina"]')?.textContent ?? '').includes('Relazione trimestrale')`, { entro: 10_000, motivo: 'documento lungo aperto' })
  // Chiudi la barra laterale
  await s.eval(`document.querySelector('[data-testid="sidebar-toggle"]')?.click(); return true`)
  await s.attendi(`!!document.querySelector('[data-testid="top-new"]')`, { entro: 6_000, motivo: 'barra chiusa con fila sospesa visibile' })
  await sleep(250)
  for (const tema of TEMI) {
    await s.tema(tema)
    await scatto(s, 'dopo-titolo-lungo', tema)
  }

  // R10: dopo-pip-controllo.png (PiP staccata in modalità controllo con «Ho finito» e canvas VNC)
  await s.rpc(`screenOpen(${JSON.stringify(mainId)}, 'view')`)
  await s.attendi(`(await window.sandbot.screenStatus(${JSON.stringify(mainId)}))?.browser === 'running'`, { entro: 12_000, motivo: 'browser finto attivo per cattura PiP' })
  await s.rpc(`pipOpen(${JSON.stringify(mainId)})`)
  let pipTarget = null
  const pipDeadline = Date.now() + 12_000
  while (!pipTarget && Date.now() < pipDeadline) {
    const list = await httpJson(s.debugPort, '/json/list')
    pipTarget = list.find((t) => t.type === 'page' && (t.url ?? '').includes('/pip/')) ?? null
    if (!pipTarget) await sleep(150)
  }
  if (!pipTarget) throw new Error('target CDP della PiP non trovato per cattura')
  pipCdp = await apriCdp(pipTarget.webSocketDebuggerUrl)
  await pipCdp.send('Page.enable').catch(() => undefined)
  const pipEval = async (expr) => {
    const r = await pipCdp.send('Runtime.evaluate', { expression: `((async () => { ${expr} })())`, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error('pip renderer: ' + JSON.stringify(r.exceptionDetails.exception?.description ?? r.exceptionDetails).slice(0, 300))
    return r?.result?.value
  }
  const pipWait = async (expr, entro = 10_000, motivo = 'pip') => {
    const end = Date.now() + entro
    for (;;) {
      const ok = await pipEval(`return (${expr})`).catch(() => false)
      if (ok) return true
      if (Date.now() > end) throw new Error(`attesa PiP scaduta: ${motivo}`)
      await sleep(80)
    }
  }
  await pipWait(`(() => { const c = document.querySelector('[data-testid="pip-view"] canvas'); return !!c && c.width > 0 })()`, 12_000, 'canvas PiP pronto')
  await pipCdp.send('Emulation.setDeviceMetricsOverride', { width: 640, height: 400, mobile: false, deviceScaleFactor: 1 })
  await sleep(150)
  await pipEval(`document.querySelector('[data-testid="pip-take-control"]')?.click(); return true`)
  await pipWait(`!!document.querySelector('[data-testid="pip-done"]') && !!document.querySelector('[data-testid="pip-view"] canvas')`, 10_000, 'PiP in controllo con Ho finito')
  await sleep(300)
  const pipShot = await pipCdp.send('Page.captureScreenshot', { format: 'png' })
  const pipPath = join(DEST, 'dopo-pip-controllo.png')
  writeFileSync(pipPath, Buffer.from(pipShot.data, 'base64'))
  const rStrip = spawnSync(MAGICK, [pipPath, '-strip', pipPath])
  if (rStrip.status !== 0) throw new Error('magick -strip fallito su ' + pipPath)
  log('OK dopo-pip-controllo.png (640x400, controllo attivo con «Ho finito»)')
  await pipEval(`document.querySelector('[data-testid="pip-close"]')?.click(); return true`).catch(() => undefined)
  await s.attendi(`(await window.sandbot.pipState())?.open === false`, { entro: 6_000, motivo: 'PiP chiusa dopo cattura' }).catch(() => undefined)

  fotografiaLlama = fotografaLlamaServerDellaCorsa({ prefix: PREFIX, radice: tmp, home, pidApp: app?.pid ?? null })
  log('CATTURE SCRITTE IN', DEST)
} finally {
  try { pipCdp?.sock?.close() } catch { /* ignore */ }
  try { cdp?.sock?.close() } catch { /* ignore */ }
  try { app?.kill('SIGTERM') } catch { /* ignore */ }
  if (Number.isInteger(app?.pid)) await waitPidGone(app.pid, 8_000).catch(() => undefined)
  rfbView?.close()
  rfbControl?.close()
  await stopProbeDaemons(PREFIX, { log: () => undefined }).catch(() => undefined)
  await fakeOllama?.close().catch(() => undefined)
  await fakeDeepseek?.close().catch(() => undefined)
  await fakeZai?.close().catch(() => undefined)
  const tentativi = leggiTentativiLocali(data)
  if (tentativi.length > 0) log('KO I1:', messaggioTentativiLocali(tentativi))
  await cleanupProbeRun({ pids: [rfbView?.pid, rfbControl?.pid].filter(Boolean), prefix: PREFIX, dirs: [tmp, fakeScreenDir], log: () => undefined, capMs: 15_000 }).catch(() => undefined)
  const llama = llamaServerDellaCorsa({ prefix: PREFIX, radice: tmp, home, fotografia: fotografiaLlama })
  if (llama.length > 0) log('KO I2:', messaggioLlamaServer(llama))
}
