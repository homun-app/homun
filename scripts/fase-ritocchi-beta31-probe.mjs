#!/usr/bin/env node
// Sonda della fase ritocchi-beta31 — i controlli R1–R7 (tappa 1) e R8, R10, R12
// (tappa 2) della spec, sull'app VERA da out/ con SANDBOT_TEST_USER_DATA e
// servizi finti su 127.0.0.1 (nessuna rete esterna, mai le porte 11434 e 1234).
//
//   node scripts/fase-ritocchi-beta31-probe.mjs
import { spawn, execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { createServer as createNetServer } from 'node:net'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  ROOT, TMP_BASE, portaLibera, argvDellApp, apriCdp,
  leggiTentativiLocali, messaggioTentativiLocali,
  fotografaLlamaServerDellaCorsa, llamaServerDellaCorsa, messaggioLlamaServer
} from './lib/sonda.mjs'
import { withDb, ISTANTE_FERMO, SETTINGS_ROOT } from './lib/scene.mjs'
import { stopProbeDaemons } from './lib/probe-daemons.mjs'
import { cleanupProbeRun } from './lib/probe-rm.mjs'

// ---- server RFB FINTO in processo figlio (come fase-schermo-vivo-probe) ----
// Gestisce handshake RFB 003.008 (None), ServerInit 1280x800, un fotogramma
// RAW BGRA e conta i PointerEvent (tipo 5) ricevuti dal client noVNC.
function rfbChildMain(sockPath) {
  const W = 1280
  const H = 800
  const stats = { connections: 0, totalConnections: 0, pointerEvents: 0, pointerClicks: 0, lastPointer: null }
  const send = (o) => process.stdout.write(JSON.stringify(o) + '\n')
  const makeFrame = () => {
    const px = Buffer.alloc(W * H * 4)
    for (let i = 0; i < W * H; i++) {
      px[i * 4] = 28
      px[i * 4 + 1] = 160
      px[i * 4 + 2] = 90
    }
    const head = Buffer.alloc(16)
    head[0] = 0
    head[1] = 0
    head.writeUInt16BE(1, 2)
    head.writeUInt16BE(0, 4)
    head.writeUInt16BE(0, 6)
    head.writeUInt16BE(W, 8)
    head.writeUInt16BE(H, 10)
    head.writeInt32BE(0, 12)
    return Buffer.concat([head, px])
  }
  const frame = makeFrame()
  const server = createNetServer((sock) => {
    stats.connections++
    stats.totalConnections++
    sock.write(Buffer.from('RFB 003.008\n'))
    sock.on('close', () => { stats.connections-- })
    sock.on('error', () => { /* chiusura forzata attesa */ })
    let buf = Buffer.alloc(0)
    let stage = 'version'
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d])
      for (;;) {
        if (stage === 'version') {
          const i = buf.indexOf(0x0a)
          if (i === -1) return
          buf = buf.subarray(i + 1)
          stage = 'types'
          sock.write(Buffer.from([1, 1]))
          continue
        }
        if (stage === 'types') {
          if (buf.length < 1) return
          buf = buf.subarray(1)
          stage = 'client-init'
          sock.write(Buffer.from([0, 0, 0, 0]))
          continue
        }
        if (stage === 'client-init') {
          if (buf.length < 1) return
          buf = buf.subarray(1)
          stage = 'ready'
          const init = Buffer.alloc(24 + 5)
          init.writeUInt16BE(W, 0)
          init.writeUInt16BE(H, 2)
          init[4] = 32
          init[5] = 24
          init[6] = 0
          init[7] = 1
          init.writeUInt16BE(255, 8)
          init.writeUInt16BE(255, 10)
          init.writeUInt16BE(255, 12)
          init[14] = 16
          init[15] = 8
          init[16] = 0
          init.writeUInt32BE(5, 20)
          init.write('sonda', 24, 'latin1')
          sock.write(init)
          sock.write(frame)
          continue
        }
        if (buf.length < 1) return
        const type = buf[0]
        if (type === 2) {
          if (buf.length < 4) return
          const n = buf.readUInt16BE(2)
          if (buf.length < 4 + n * 4) return
          buf = buf.subarray(4 + n * 4)
          continue
        }
        if (type === 6) {
          if (buf.length < 8) return
          const n = Math.max(0, buf.readInt32BE(4))
          if (buf.length < 8 + n) return
          buf = buf.subarray(8 + n)
          continue
        }
        if (type === 5) {
          if (buf.length < 6) return
          const mask = buf[1]
          const x = buf.readUInt16BE(2)
          const y = buf.readUInt16BE(4)
          stats.pointerEvents++
          if (mask !== 0) stats.pointerClicks++
          stats.lastPointer = { mask, x, y }
          buf = buf.subarray(6)
          continue
        }
        const len = { 0: 20, 3: 10, 4: 8 }[type]
        if (len === undefined) { buf = buf.subarray(1); continue }
        if (buf.length < len) return
        if (type === 3) sock.write(frame)
        buf = buf.subarray(len)
      }
    })
  })
  let line = ''
  process.stdin.on('data', (d) => {
    line += d.toString()
    let i
    while ((i = line.indexOf('\n')) !== -1) {
      const cmd = JSON.parse(line.slice(0, i))
      line = line.slice(i + 1)
      if (cmd.c === 'stats') send({ t: 'stats', ...stats })
    }
  })
  rmSync(sockPath, { force: true })
  server.listen(sockPath, () => send({ t: 'listening', path: sockPath }))
}

if (process.argv.includes('--rfb-server')) {
  rfbChildMain(process.argv[process.argv.indexOf('--rfb-server') + 1])
  await new Promise(() => {})
}

const spawnFakeRfb = (sockPath) => {
  const child = spawn(process.execPath, [new URL(import.meta.url).pathname, '--rfb-server', sockPath], {
    stdio: ['pipe', 'pipe', 'pipe']
  })
  let sawListening = false
  let errOut = ''
  child.stderr.on('data', (d) => { errOut += d.toString() })
  const pending = new Map()
  let buf = ''
  child.stdout.on('data', (d) => {
    buf += d.toString()
    let i
    while ((i = buf.indexOf('\n')) !== -1) {
      let ev
      try { ev = JSON.parse(buf.slice(0, i)) } catch { buf = buf.slice(i + 1); continue }
      buf = buf.slice(i + 1)
      if (ev.t === 'listening') sawListening = true
      if (ev.t === 'stats') {
        const w = pending.get('stats')
        if (w) { pending.delete('stats'); w(ev) }
      }
    }
  })
  return {
    pid: child.pid,
    ready: () => new Promise((resolve, reject) => {
      const t = setInterval(() => { if (sawListening) { clearInterval(t); resolve() } }, 40)
      setTimeout(() => { clearInterval(t); reject(new Error('rfb-server non parte su ' + sockPath + (errOut ? ': ' + errOut.trim().slice(0, 200) : ''))) }, 10_000).unref?.()
    }),
    stats: () => new Promise((resolve, reject) => {
      const tId = setTimeout(() => { pending.delete('stats'); reject(new Error('rfb-server muto')) }, 5_000)
      pending.set('stats', (v) => { clearTimeout(tId); resolve(v) })
      child.stdin.write(JSON.stringify({ c: 'stats' }) + '\n')
    }),
    close: () => { try { child.kill('SIGTERM') } catch { /* ignore */ } }
  }
}

const PREFIX = 'sandbot-ritocchi-beta31-probe'
const ELECTRON = join(ROOT, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron')
const T0 = Date.now()
const log = (...a) => console.log('[fase-ritocchi-beta31]', `+${((Date.now() - T0) / 1000).toFixed(1)}s`, ...a)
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
// macOS sun_path max 104 byte: cartella corta per vnc-view.sock / vnc-control.sock
const fakeScreenDir = mkdtempSync(`${TMP_BASE}/rb31s-`)
const dbPath = join(data, 'data', 'sandbot.db')
const fileScena = join(tmp, 'scena-corrente.txt')
mkdirSync(data, { recursive: true })
mkdirSync(home, { recursive: true })

// Server Ollama finto su 127.0.0.1:0 — serve /api/tags, /api/show e /v1/chat/completions
const startFakeOllama = async (customModels) => {
  const models = customModels ?? [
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
        let model = ''
        try { model = JSON.parse(body)?.model ?? '' } catch { /* ignore */ }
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
        res.write(chunk(model, {}, 'stop', { prompt_tokens: 1_000_000, completion_tokens: 500_000, total_tokens: 1_500_000 }))
        res.write('data: [DONE]\n\n')
        res.end()
        return
      }
      res.writeHead(404, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: `unexpected ${req.method} ${path}` }))
    })
  })
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  return {
    url: `http://127.0.0.1:${srv.address().port}`,
    requests,
    close: () => new Promise((r) => { srv.closeAllConnections?.(); srv.close(() => r()) })
  }
}

// Server OpenAI-compatible finto per popolare altri due gruppi in ModelSelect (DeepSeek, Z.ai)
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
const sqliteRead = (sql) => execFileSync('sqlite3', ['-readonly', dbPath, sql], { encoding: 'utf8' }).trim()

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
      await sleep(350)
    },
    mouse: async (desc) => cdp.send('Input.dispatchMouseEvent', desc),
    tasto: async (desc) => cdp.send('Input.dispatchKeyEvent', desc),
    scriviTesto: async (text) => cdp.send('Input.insertText', { text })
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

const premiTasto = async (s, key, code, vk) => {
  await s.tasto({ type: 'keyDown', key, code, windowsVirtualKeyCode: vk })
  await s.tasto({ type: 'keyUp', key, code, windowsVirtualKeyCode: vk })
}

const apriImpostazioni = async (s) => {
  const already = await s.eval(`return !!(${SETTINGS_ROOT})`)
  if (already) return
  await s.eval(`document.querySelector('[data-testid="sidebar-settings"]').click(); return true`)
  await s.attendi(`!!(${SETTINGS_ROOT})`, { entro: 8_000, motivo: 'dialogo Impostazioni aperto' })
}

const chiudiImpostazioni = async (s) => {
  await s.eval(`
    const dlg = ${SETTINGS_ROOT}
    if (dlg) {
      const btn = dlg.querySelector('button[aria-label="Chiudi"]')
      if (btn) btn.click()
    }
    return true
  `)
  await s.attendi(`!(${SETTINGS_ROOT})`, { entro: 5_000, motivo: 'dialogo Impostazioni chiuso' }).catch(() => undefined)
}

// le squadre e i bot stanno sotto titoli che partono chiusi: si aprono, e un titolo non è mai una scheda
const apriTitoliImpostazioni = async (s) => {
  await s.eval(`document.querySelectorAll('#sandbot-settings-nav [aria-expanded="false"]').forEach((b) => b.click()); return true`)
  await s.attendi(`!document.querySelector('#sandbot-settings-nav [aria-expanded="false"]')`, { entro: 5_000, motivo: 'i titoli delle Impostazioni aperti' })
}

const vaiSchedaImpostazioni = async (s, nome) => {
  await apriImpostazioni(s)
  await apriTitoliImpostazioni(s)
  const ok = await s.eval(`
    const dlg = ${SETTINGS_ROOT}
    if (!dlg) return false
    const btn = [...dlg.querySelectorAll('nav button:not([aria-expanded])')].find((b) => (b.textContent ?? '').trim() === ${JSON.stringify(nome)})
    if (!btn) return false
    btn.click()
    return true
  `)
  if (!ok) throw new Error(`scheda Impostazioni «${nome}» non trovata`)
  await sleep(250)
}

const inviaMessaggioSuBot = async (s, agentId, testo, reqPrima, ollama) => {
  await s.eval(`
    const btn = document.querySelector('[data-agent=${JSON.stringify(agentId)}] button')
    if (btn) btn.click()
    return !!btn
  `)
  await s.attendi(`!!document.querySelector('form textarea')`, { entro: 8_000, motivo: `chat aperta per ${agentId}` })
  await s.eval(`
    const ta = document.querySelector('form textarea')
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(ta, ${JSON.stringify(testo)})
    ta.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  `)
  await sleep(120)
  await s.eval(`
    const ta = document.querySelector('form textarea')
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    return true
  `)
  const deadline = Date.now() + 20_000
  while (ollama.requests.length <= reqPrima) {
    if (Date.now() > deadline) throw new Error(`nessuna chiamata LLM ricevuta per ${agentId}`)
    await sleep(100)
  }
  // Aspetta che la riga venga salvata in model_usage
  await sleep(800)
}

let fotografiaLlama = new Map()
let fakeOllama = null
let fakeOllamaLocal = null
let fakeDeepseek = null
let fakeZai = null
let rfbView = null
let rfbControl = null
let pipCdp = null

try {
  fakeOllama = await startFakeOllama()
  fakeOllamaLocal = await startFakeOllama([
    { name: 'prova:7b', model: 'prova:7b', size: 4_000_000_000, digest: 'rb-local-only-7b', details: { family: 'prova', parameter_size: '7B' } }
  ])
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
  log('Ollama finto:', fakeOllama.url, '· Ollama locale:', fakeOllamaLocal.url, '· DeepSeek finto:', fakeDeepseek.url, '· Z.ai finto:', fakeZai.url)

  const s = await avviaApp()
  s.scena('setup')

  // Provider: Ollama + 2 compat (DeepSeek, Z.ai) tutti su 127.0.0.1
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
  await s.attendi(`!!document.querySelector('form textarea')`, { entro: 15_000, motivo: 'chat pronta dopo onboarding' })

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
  })
  await s.eval(`location.reload(); return true`)
  await s.attendi(`!!document.querySelector('aside nav [data-agent="agent_rb_cloud"]')`, { entro: 20_000, motivo: 'barra seminata caricata' })

  // =========================================================================
  // R1 — Switch centrato (in chiaro e in scuro, tutte le sezioni delle Impostazioni, acceso e spento)
  // =========================================================================
  s.scena('R1-switch')
  try {
    const violations = []
    let checkedTotal = 0
    let sawOn = false
    let sawOff = false
    for (const tema of ['chiaro', 'scuro']) {
      await s.tema(tema)
      await apriImpostazioni(s)
      await apriTitoliImpostazioni(s)
      const tabs = await s.eval(`
        const dlg = ${SETTINGS_ROOT}
        return [...dlg.querySelectorAll('nav button:not([aria-expanded])')].map((b) => (b.textContent ?? '').trim()).filter(Boolean)
      `)
      for (const tab of tabs) {
        await vaiSchedaImpostazioni(s, tab)
        const measureAll = () => s.eval(`
          const dlg = ${SETTINGS_ROOT}
          const sws = [...dlg.querySelectorAll('[role="switch"]')].filter((el) => el.getClientRects().length > 0)
          return sws.map((sw) => {
            const spans = [...sw.querySelectorAll('span')].map((sp) => ({ el: sp, r: sp.getBoundingClientRect() }))
            // the catalogue switch: the button is the track, its only span is the thumb
            const track = { r: sw.getBoundingClientRect() }
            const thumb = spans.find((x) => Math.abs(x.r.width - x.r.height) <= 1.5 && x.r.width >= 10)
            if (!track || !thumb) return { label: sw.getAttribute('aria-label'), missing: true }
            const trackCy = track.r.top + track.r.height / 2
            const thumbCy = thumb.r.top + thumb.r.height / 2
            const topM = thumb.r.top - track.r.top
            const bottomM = track.r.bottom - thumb.r.bottom
            const leftM = thumb.r.left - track.r.left
            const rightM = track.r.right - thumb.r.right
            return {
              label: sw.getAttribute('aria-label') || '?',
              checked: sw.getAttribute('aria-checked') === 'true',
              disabled: sw.disabled,
              dy: thumbCy - trackCy,
              topM, bottomM, leftM, rightM
            }
          })
        `)
        const firstPass = await measureAll()
        for (const m of firstPass) {
          checkedTotal++
          if (m.missing) { violations.push(`${tema}/${tab}/${m.label}: pista/pallino mancanti`); continue }
          if (m.checked) sawOn = true; else sawOff = true
          const sideM = m.checked ? m.rightM : m.leftM
          if (Math.abs(m.dy) > 0.5 || Math.abs(sideM - m.topM) > 0.5 || Math.abs(sideM - m.bottomM) > 0.5) {
            violations.push(`${tema}/${tab}/${m.label}(${m.checked ? 'on' : 'off'}): dy=${m.dy.toFixed(2)} top=${m.topM.toFixed(2)} bot=${m.bottomM.toFixed(2)} side=${sideM.toFixed(2)}`)
          }
        }
        // In Generali (Notifiche) inverti uno switch per verificare entrambi gli stati e simmetria leftOff vs rightOn
        if (tab === 'Generali' && firstPass.length > 0) {
          const before = firstPass.find((x) => !x.disabled && !x.missing)
          if (before) {
            await s.eval(`
              const dlg = ${SETTINGS_ROOT}
              const sw = [...dlg.querySelectorAll('[role="switch"]')].find((el) => !el.disabled && el.getAttribute('aria-label') === ${JSON.stringify(before.label)})
              sw?.click()
              return !!sw
            `)
            await sleep(250)
            const afterAll = await measureAll()
            const after = afterAll.find((x) => x.label === before.label)
            if (after && !after.missing) {
              if (after.checked) sawOn = true; else sawOff = true
              const sideBefore = before.checked ? before.rightM : before.leftM
              const sideAfter = after.checked ? after.rightM : after.leftM
              if (Math.abs(after.dy) > 0.5 || Math.abs(sideAfter - after.topM) > 0.5 || Math.abs(sideAfter - after.bottomM) > 0.5 || Math.abs(sideBefore - sideAfter) > 0.5) {
                violations.push(`${tema}/toggle/${after.label}: dy=${after.dy.toFixed(2)} top=${after.topM.toFixed(2)} sideBefore=${sideBefore.toFixed(2)} sideAfter=${sideAfter.toFixed(2)}`)
              }
            }
            // ripristina stato iniziale
            await s.eval(`
              const dlg = ${SETTINGS_ROOT}
              const sw = [...dlg.querySelectorAll('[role="switch"]')].find((el) => !el.disabled && el.getAttribute('aria-label') === ${JSON.stringify(before.label)})
              sw?.click()
              return !!sw
            `)
            await sleep(200)
          }
        }
      }
    }
    await s.tema('chiaro')
    const ok = checkedTotal > 0 && sawOn && sawOff && violations.length === 0
    check('R1 switch centrato (chiaro+scuro, acceso+spento)', ok, ok ? `${checkedTotal} switch misurati` : violations.slice(0, 4).join(' | '))
  } catch (e) {
    check('R1 switch centrato (chiaro+scuro, acceso+spento)', false, e.message)
  }

  // =========================================================================
  // R2 — Orari della «Quando consegnare» non tagliati (tutti e 4 i campi con «23:59»)
  // =========================================================================
  s.scena('R2-orari')
  try {
    await vaiSchedaImpostazioni(s, 'Generali')
    const misuraOrari = async (mode) => {
      await s.eval(`
        const dlg = ${SETTINGS_ROOT}
        // all'inizio è «Subito», senza orari (dal 22b9ffd54): la tendina si trova dal suo nome, i due campi compaiono dopo la scelta
        const sel = dlg.querySelector('select[aria-label="Quando consegnare"]')
        if (!sel) throw new Error('riga Quando consegnare non trovata')
        Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set.call(sel, ${JSON.stringify(mode)})
        sel.dispatchEvent(new Event('change', { bubbles: true }))
        return true
      `)
      await sleep(150)
      return s.eval(`
        const dlg = ${SETTINGS_ROOT}
        const rows = [...dlg.querySelectorAll('div')].filter((d) => d.textContent?.includes('Quando consegnare'))
        const row = rows.reverse().find((d) => d.querySelector('select') && d.querySelectorAll('input').length === 2)
        const inputs = [...row.querySelectorAll('input')]
        const out = []
        for (const [idx, inp] of inputs.entries()) {
          Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(inp, '23:59')
          inp.dispatchEvent(new Event('input', { bubbles: true }))
        }
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
        for (const [idx, inp] of inputs.entries()) {
          const cs = getComputedStyle(inp)
          const contentW = inp.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
          const probe = document.createElement('span')
          probe.style.cssText = 'position:fixed;visibility:hidden;white-space:pre;left:-9999px;top:0'
          probe.style.font = cs.font
          probe.style.fontVariantNumeric = cs.fontVariantNumeric
          probe.style.letterSpacing = cs.letterSpacing
          probe.textContent = '23:59'
          document.body.appendChild(probe)
          const range = document.createRange()
          range.selectNodeContents(probe.firstChild)
          const textW = range.getBoundingClientRect().width
          probe.remove()
          out.push({
            mode: ${JSON.stringify(mode)},
            idx,
            scrollWidth: inp.scrollWidth,
            clientWidth: inp.clientWidth,
            contentW: Number(contentW.toFixed(2)),
            textW: Number(textW.toFixed(2)),
            ok: inp.scrollWidth <= inp.clientWidth && textW <= contentW
          })
        }
        return out
      `)
    }
    const rMorning = await misuraOrari('morning')
    const rWorking = await misuraOrari('working')
    // ripristina morning
    await s.eval(`
      const dlg = ${SETTINGS_ROOT}
      const rows = [...dlg.querySelectorAll('div')].filter((d) => d.textContent?.includes('Quando consegnare'))
      const row = rows.reverse().find((d) => d.querySelector('select') && d.querySelectorAll('input').length === 2)
      const sel = row?.querySelector('select')
      if (sel) {
        Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set.call(sel, 'morning')
        sel.dispatchEvent(new Event('change', { bubbles: true }))
      }
      return true
    `)
    const all4 = [...rMorning, ...rWorking]
    const ok = all4.length === 4 && all4.every((x) => x.ok)
    check('R2 orari Quando consegnare (4 campi con «23:59»)', ok, JSON.stringify(all4))
  } catch (e) {
    check('R2 orari Quando consegnare (4 campi con «23:59»)', false, e.message)
  }

  // =========================================================================
  // R6 — Gruppi del selettore del modello: «Li usi già» e «Tutte le fonti» (mockup del 27 dicembre 2026)
  // =========================================================================
  s.scena('R6-gruppi-modelli')
  try {
    await vaiSchedaImpostazioni(s, 'Modelli')
    // Apri il primo ModelSelect (Modello principale)
    await s.eval(`
      const dlg = ${SETTINGS_ROOT}
      const btn = dlg.querySelector('button[role="combobox"]')
      if (!btn) throw new Error('combobox ModelSelect non trovato')
      btn.click()
      return true
    `)
    await s.attendi(`(() => {
      const dlg = ${SETTINGS_ROOT}
      const lb = dlg?.querySelector('[role="listbox"]')
      if (!lb) return false
      const opts = lb.querySelectorAll('[role="option"]')
      return opts.length >= 4 && lb.querySelectorAll('[role="group"]').length >= 2
    })()`, { entro: 12_000, motivo: 'ModelSelect aperto con i modelli in uso e le fonti' })
    await sleep(150)

    const geom = await s.eval(`
      const dlg = ${SETTINGS_ROOT}
      const lb = dlg.querySelector('[role="listbox"]')
      // Trova i contenitori di gruppo (o role="group" o i div che contengono un titolo e almeno un option)
      const groups = [...lb.children].filter((el) => el.querySelector('[role="option"]'))
      const info = groups.map((g, idx) => {
        const opts = [...g.querySelectorAll('[role="option"]')]
        const labelledBy = g.getAttribute('aria-labelledby')
        const head = (labelledBy && document.getElementById(labelledBy)) || g.querySelector(':scope > p, :scope > div:not([role="option"])')
        const headRect = head ? head.getBoundingClientRect() : null
        const prevOpts = idx > 0 ? [...groups[idx - 1].querySelectorAll('[role="option"]')] : []
        const prevLastRect = prevOpts.length ? prevOpts[prevOpts.length - 1].getBoundingClientRect() : null
        const gap = (headRect && prevLastRect) ? Number((headRect.top - prevLastRect.bottom).toFixed(2)) : null
        const cs = head ? getComputedStyle(head) : null
        return {
          idx,
          groupRole: g.getAttribute('role'),
          ariaLabelledBy: labelledBy,
          headId: head?.id || null,
          headRole: head?.getAttribute('role'),
          headText: head?.textContent?.trim() || null,
          fontSize: cs ? parseFloat(cs.fontSize) : null,
          fontWeight: cs ? parseInt(cs.fontWeight, 10) : null,
          mono: cs ? /mono/i.test(cs.fontFamily) : false,
          uppercase: cs ? cs.textTransform === 'uppercase' : false,
          gap,
          optCount: opts.length
        }
      })
      return info
    `)
    // Verifica frecce: scorri tutte le voci con ArrowDown e assicurati che nessun titolo prenda il fuoco o activeDescendant
    const arrowCheck = { hitHeader: false, steps: 0 }
    for (let i = 0; i < 8; i++) {
      await premiTasto(s, 'ArrowDown', 'ArrowDown', 40)
      await sleep(30)
      const state = await s.eval(`
        const dlg = ${SETTINGS_ROOT}
        const inp = dlg?.querySelector('input[role="combobox"]')
        const ad = inp?.getAttribute('aria-activedescendant')
        const activeEl = ad ? document.getElementById(ad) : null
        const focused = document.activeElement
        const isHead = (el) => !!el && el.tagName === 'P' || el?.getAttribute?.('role') === 'presentation'
        return { ad, activeRole: activeEl?.getAttribute('role') ?? null, headFocused: isHead(activeEl) || isHead(focused) }
      `)
      arrowCheck.steps++
      if (state.headFocused) arrowCheck.hitHeader = true
    }
    // Chiudi popover
    await premiTasto(s, 'Escape', 'Escape', 27)
    await sleep(150)

    // i titoli di gruppo sono 13 px, grigi, senza maiuscole; 4 px sopra il titolo del gruppo dopo
    const groupsOk = geom.length >= 2
      && geom.every((g) => g.headRole !== 'option' && g.headText && g.groupRole === 'group' && g.ariaLabelledBy && g.ariaLabelledBy === g.headId)
      && geom.every((g) => g.fontSize !== null && Math.abs(g.fontSize - 13) <= 0.5 && g.fontWeight === 400 && !g.mono && !g.uppercase)
      && geom.slice(1).every((g) => g.gap !== null && g.gap >= 4)
      && !arrowCheck.hitHeader
    check('R6 gruppi ModelSelect (spazio >=4px, stile label 13px/400, aria-labelledby, frecce)', groupsOk, JSON.stringify({ geom, arrowCheck }))
  } catch (e) {
    check('R6 gruppi ModelSelect (spazio >=4px, stile label 13px/400, aria-labelledby, frecce)', false, e.message)
  }

  await chiudiImpostazioni(s)

  // =========================================================================
  // R5 — Filtri dei plugin (spazio tra barra schede+ricerca e pillole >= 16 px)
  // =========================================================================
  s.scena('R5-plugin-filtri')
  try {
    await s.eval(`
      const btn = [...document.querySelectorAll('aside button')].find((b) => (b.textContent ?? '').trim().startsWith('Plugin'))
      if (!btn) throw new Error('voce Plugin nella barra non trovata')
      btn.click()
      return true
    `)
    await s.attendi(`!!document.querySelector('[data-testid="plugin-page"]')`, { entro: 10_000, motivo: 'pagina Plugin aperta' })
    const misuraTabPlugin = async (tabLabel, filterTestId) => {
      await s.eval(`
        const page = document.querySelector('[data-testid="plugin-page"]')
        const tab = [...page.querySelectorAll('[role="tab"]')].find((t) => (t.textContent ?? '').trim() === ${JSON.stringify(tabLabel)})
        if (!tab) throw new Error('tab Plugin ' + ${JSON.stringify(tabLabel)} + ' non trovata')
        tab.click()
        return true
      `)
      await s.attendi(`!!document.querySelector('[data-testid=${JSON.stringify(filterTestId)}]')`, { entro: 8_000, motivo: `filtri ${filterTestId} visibili` })
      await sleep(150)
      return s.eval(`
        const page = document.querySelector('[data-testid="plugin-page"]')
        const tb = page.querySelector('[data-page-shell="toolbar"]')
        const pillsBox = page.querySelector('[data-testid=${JSON.stringify(filterTestId)}]')
        const firstPill = pillsBox?.querySelector('button') ?? pillsBox
        const tbR = tb.getBoundingClientRect()
        const pR = firstPill.getBoundingClientRect()
        return { tab: ${JSON.stringify(tabLabel)}, gap: Number((pR.top - tbR.bottom).toFixed(2)), tbBottom: Number(tbR.bottom.toFixed(1)), pillTop: Number(pR.top.toFixed(1)) }
      `)
    }
    const conn = await misuraTabPlugin('Connettori', 'plugin-connector-filters')
    const skill = await misuraTabPlugin('Skill', 'plugin-skill-filters')
    // Chiudi Plugin (torna alla chat)
    await s.eval(`document.querySelector('[data-testid="plugin-page"] button[aria-label="Torna alla chat"]')?.click(); return true`)
    await s.attendi(`!document.querySelector('[data-testid="plugin-page"]')`, { entro: 6_000, motivo: 'pagina Plugin chiusa' }).catch(() => undefined)
    const ok = conn.gap >= 16 && skill.gap >= 16
    check('R5 filtri plugin distanziati dalla toolbar (>= 16 px)', ok, JSON.stringify({ conn, skill }))
  } catch (e) {
    check('R5 filtri plugin distanziati dalla toolbar (>= 16 px)', false, e.message)
  }

  // =========================================================================
  // R3 — Col solo principale fissato nessuna scritta; con altri, il principale sta da solo in cima e gli altri sotto il titolo «Fissati» (mockup del 29 dicembre 2026).
  // fase aspetto A2.1 (sostituisce la R3 di questa fase): la linea sotto l'ultimo fissato
  // (sidebar-pins-separator) è TOLTA — lo separa lo spazio. Il controllo ora chiede che NON ci sia.
  // =========================================================================
  s.scena('R3-fissati')
  try {
    // 1) Con solo il principale fissato: nessuna scritta «Fissati», nessun separatore dei fissati
    const soloMain = await s.eval(`
      const nav = document.querySelector('aside nav')
      const hasFissatiText = [...nav.querySelectorAll('*')].some((el) => el.children.length === 0 && (el.textContent ?? '').trim() === 'Fissati' && el.getClientRects().length > 0)
      const sep = nav.querySelector('[data-testid="sidebar-pins-separator"]')
      return { hasFissatiText, hasSep: !!sep }
    `)
    // 2) Fissa un secondo bot
    await s.rpc(`settingsSet('sidebar.pins', ${JSON.stringify(['a:' + mainId, 'a:agent_rb_cloud'])})`)
    await s.eval(`location.reload(); return true`)
    await s.attendi(`document.querySelector('[data-agent="agent_rb_cloud"]')?.getAttribute('data-pinned') === 'true'`, { entro: 15_000, motivo: '2 fissati visibili dopo reload' })
    const dueFissati = await s.eval(`
      const nav = document.querySelector('aside nav')
      const hasFissatiText = [...nav.querySelectorAll('*')].some((el) => el.children.length === 0 && (el.textContent ?? '').trim() === 'Fissati' && el.getClientRects().length > 0)
      const grp = nav.querySelector('[role="group"][aria-label="Fissati"]')
      const sep = nav.querySelector('[data-testid="sidebar-pins-separator"], [role="separator"]')
      const pinned = [...nav.querySelectorAll('[data-pinned="true"]')]
      const lastPin = pinned[pinned.length - 1]
      const afterPin = nav.querySelector('button[title], [data-testid="approvals-row"]')
      const titolo = [...(grp?.querySelectorAll('button[aria-expanded] [data-testid="section-title-text"]') ?? [])].find((el) => (el.textContent ?? '').trim() === 'Fissati')?.getBoundingClientRect() ?? null
      const righe = pinned.map((x) => x.getBoundingClientRect())
      const titoloFra = !!titolo && righe.length === 2 && righe[0].bottom <= titolo.top + 0.5 && titolo.bottom <= righe[1].top + 0.5
      const sepBelowLast = !!(sep && lastPin && sep.getBoundingClientRect().top >= lastPin.getBoundingClientRect().bottom - 1)
      return {
        hasFissatiText,
        hasGroup: !!grp,
        groupAria: grp?.getAttribute('aria-label') ?? null,
        hasSep: !!sep,
        titoloFra,
        sepBelowLast,
        pinnedCount: pinned.length
      }
    `)
    // Ripristina solo principale fissato
    await s.rpc(`settingsSet('sidebar.pins', ${JSON.stringify(['a:' + mainId])})`)
    await s.eval(`location.reload(); return true`)
    await s.attendi(`document.querySelector('[data-agent="agent_rb_cloud"]')?.getAttribute('data-pinned') === 'false'`, { entro: 15_000, motivo: 'ripristino 1 fissato' })
    const ok = !soloMain.hasFissatiText && !soloMain.hasSep
      && dueFissati.hasFissatiText && dueFissati.titoloFra && dueFissati.hasGroup && dueFissati.groupAria === 'Fissati'
      && !dueFissati.hasSep && dueFissati.pinnedCount === 2
    check('R3 fissati: il principale da solo in cima, gli altri sotto il titolo «Fissati», senza linea, con aria-label «Fissati»', ok, JSON.stringify({ soloMain, dueFissati }))
  } catch (e) {
    check('R3 fissati: il principale da solo in cima, gli altri sotto il titolo «Fissati», senza linea, con aria-label «Fissati»', false, e.message)
  }

  // =========================================================================
  // R4 — «Sposta in › Nuova sezione…» con clic mouse CDP VERI (e «Rinomina»)
  // =========================================================================
  s.scena('R4-nuova-sezione')
  try {
    // Passa il mouse sulla riga di agent_rb_cloud per mostrare «⋯»
    const rowPt = await s.eval(`
      const el = document.querySelector('[data-agent="agent_rb_cloud"]')
      if (!el) return null
      el.scrollIntoView({ block: 'nearest' })
      const r = el.getBoundingClientRect()
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
    `)
    if (!rowPt) throw new Error('riga agent_rb_cloud non trovata')
    await s.mouse({ type: 'mouseMoved', x: rowPt.x, y: rowPt.y, button: 'none', buttons: 0 })
    await sleep(120)

    const morePt = await s.eval(`
      const btn = document.querySelector('[data-testid="row-more"][data-agent="agent_rb_cloud"]')
      if (!btn) return null
      const r = btn.getBoundingClientRect()
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
    `)
    if (!morePt) throw new Error('bottone «⋯» su agent_rb_cloud non trovato')
    await cdpLeftClick(s, morePt.x, morePt.y)
    await s.attendi(`!!document.querySelector('[role="menu"]')`, { entro: 5_000, motivo: 'menu «⋯» aperto' })

    // Passa sopra «Sposta in» per aprire il sottomenu
    const subPt = await s.eval(`
      const el = [...document.querySelectorAll('[role="menuitem"]')].find((e) => (e.textContent ?? '').trim().startsWith('Sposta in'))
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
    `)
    if (!subPt) throw new Error('voce «Sposta in» non trovata')
    await s.mouse({ type: 'mouseMoved', x: subPt.x, y: subPt.y, button: 'none', buttons: 0 })
    await s.attendi(`[...document.querySelectorAll('[role="menuitem"]')].some((e) => (e.textContent ?? '').trim() === 'Nuova sezione…')`, { entro: 5_000, motivo: 'sottomenu «Sposta in» aperto' })
    await sleep(120)

    // Clic mouse CDP VERO su «Nuova sezione…»
    const newSecPt = await s.eval(`
      const el = [...document.querySelectorAll('[role="menuitem"]')].find((e) => (e.textContent ?? '').trim() === 'Nuova sezione…')
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
    `)
    if (!newSecPt) throw new Error('voce «Nuova sezione…» non trovata')
    await cdpLeftClick(s, newSecPt.x, newSecPt.y)

    // Aspetta 400 ms (come da spec): il campo bot-new-section DEVE esserci E avere il fuoco
    await sleep(400)
    const after400 = await s.eval(`
      const inp = document.querySelector('input[data-testid="bot-new-section"]')
      const ae = document.activeElement
      return {
        hasInput: !!inp,
        focused: !!inp && ae === inp,
        activeTag: ae?.tagName ?? null,
        activeTestId: ae?.getAttribute?.('data-testid') ?? null,
        activeText: (ae?.textContent ?? '').trim().slice(0, 40)
      }
    `)
    let createdInDom = false
    let dbVal = ''
    if (after400.hasInput && after400.focused) {
      await s.scriviTesto('Clienti')
      await premiTasto(s, 'Enter', 'Enter', 13)
      await s.attendi(`!!document.querySelector('[data-section="s:Clienti"] [data-agent="agent_rb_cloud"]')`, { entro: 6_000, motivo: 'sezione Clienti creata con Bollette' }).then(() => { createdInDom = true }).catch(() => { createdInDom = false })
      for (let i = 0; i < 30; i++) {
        dbVal = sqliteRead(`SELECT section FROM agents WHERE id = 'agent_rb_cloud';`)
        if (dbVal === 'Clienti') break
        await sleep(100)
      }
    }
    const okNewSec = after400.hasInput && after400.focused && createdInDom && dbVal === 'Clienti'
    check('R4 «Sposta in › Nuova sezione…» con clic CDP veri (fuoco dopo 400ms, Clienti in DOM e DB)', okNewSec, JSON.stringify({ after400, createdInDom, dbVal }))

    // Verifica anche «Rinomina» con clic CDP veri su agent_rb_local
    const row2Pt = await s.eval(`
      const el = document.querySelector('[data-agent="agent_rb_local"]')
      if (!el) return null
      el.scrollIntoView({ block: 'nearest' })
      const r = el.getBoundingClientRect()
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
    `)
    await s.mouse({ type: 'mouseMoved', x: row2Pt.x, y: row2Pt.y, button: 'none', buttons: 0 })
    await sleep(120)
    const more2Pt = await s.eval(`
      const btn = document.querySelector('[data-testid="row-more"][data-agent="agent_rb_local"]')
      const r = btn.getBoundingClientRect()
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
    `)
    await cdpLeftClick(s, more2Pt.x, more2Pt.y)
    await s.attendi(`!!document.querySelector('[role="menu"]')`, { entro: 5_000, motivo: 'menu «⋯» su agent_rb_local' })
    const renPt = await s.eval(`
      const el = [...document.querySelectorAll('[role="menuitem"]')].find((e) => (e.textContent ?? '').trim() === 'Rinomina')
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
    `)
    await cdpLeftClick(s, renPt.x, renPt.y)
    await sleep(400)
    const renAfter400 = await s.eval(`
      const inp = document.querySelector('input[data-testid="bot-rename"]')
      const ae = document.activeElement
      return {
        hasInput: !!inp,
        focused: !!inp && ae === inp,
        activeTag: ae?.tagName ?? null,
        activeTestId: ae?.getAttribute?.('data-testid') ?? null
      }
    `)
    let escReturnedFocus = false
    if (renAfter400.hasInput && renAfter400.focused) {
      await premiTasto(s, 'Escape', 'Escape', 27)
      await sleep(150)
      escReturnedFocus = await s.eval(`
        const inp = document.querySelector('input[data-testid="bot-rename"]')
        const row = document.querySelector('[data-agent="agent_rb_local"]')
        return !inp && !!row && row.contains(document.activeElement)
      `)
    }
    check('R4b «Rinomina» con clic CDP veri (fuoco dopo 400ms, Esc annulla e fuoco sulla riga)', renAfter400.hasInput && renAfter400.focused && escReturnedFocus, JSON.stringify({ renAfter400, escReturnedFocus }))
  } catch (e) {
    check('R4 «Sposta in › Nuova sezione…» con clic CDP veri', false, e.message)
  }

  // =========================================================================
  // R7 — Ollama :cloud non è locale (Uso e costi, editor prezzi, costUsd > 0 dopo prezzo)
  // =========================================================================
  s.scena('R7-ollama-cloud')
  try {
    // 1) Una chiamata con prova:cloud e una con prova:7b
    await inviaMessaggioSuBot(s, 'agent_rb_cloud', 'Ciao dal modello cloud', fakeOllama.requests.length, fakeOllama)
    await inviaMessaggioSuBot(s, 'agent_rb_local', 'Ciao dal modello locale', fakeOllama.requests.length, fakeOllama)

    // 2) Apri Impostazioni › Uso e costi
    await vaiSchedaImpostazioni(s, 'Uso e costi')
    await s.attendi(`(() => {
      const dlg = ${SETTINGS_ROOT}
      const txt = dlg?.textContent ?? ''
      return txt.includes('prova:cloud') && txt.includes('prova:7b')
    })()`, { entro: 10_000, motivo: 'righe uso per prova:cloud e prova:7b presenti' })

    const usage1 = await s.eval(`
      const dlg = ${SETTINGS_ROOT}
      const trs = [...dlg.querySelectorAll('tr')]
      const cellOf = (modelText) => {
        const tr = trs.find((r) => (r.textContent ?? '').includes(modelText))
        if (!tr) return null
        const tds = [...tr.querySelectorAll('td')]
        return tds.length ? (tds[tds.length - 1].textContent ?? '').trim() : null
      }
      // Editor prezzi personalizzati: cerca righe che contengono il nome modello fuori dalla tabella
      const priceEditorSection = [...dlg.querySelectorAll('section, div')].find((el) => el.querySelector('h2, h3, p')?.textContent?.includes('Prezzi personalizzati'))
      const editorText = priceEditorSection?.textContent ?? ''
      return {
        cloudCost: cellOf('prova:cloud'),
        localCost: cellOf('prova:7b'),
        cloudInEditor: editorText.includes('prova:cloud'),
        localInEditor: editorText.includes('prova:7b')
      }
    `)
    const okUsage1 = usage1.cloudCost === '—'
      && usage1.localCost === 'gratis'
      && usage1.cloudInEditor === true && usage1.localInEditor === false
    check('R7a Uso e costi: prova:cloud non è «gratis» ed è nell\'editor, prova:7b è «gratis» e non c\'è', okUsage1, JSON.stringify(usage1))

    // 3) Imposta prezzo personalizzato (1 $ input, 2 $ output per M) e fa una nuova chiamata
    await s.rpc(`settingsSet('providers.modelPrices', ${JSON.stringify({ ollama: { 'prova:cloud': { input: 1, output: 2 } } })})`)
    await chiudiImpostazioni(s)
    await inviaMessaggioSuBot(s, 'agent_rb_cloud', 'Seconda chiamata con prezzo', fakeOllama.requests.length, fakeOllama)

    let lastCost = ''
    for (let i = 0; i < 30; i++) {
      lastCost = sqliteRead(`SELECT COALESCE(cost_usd, '') FROM model_usage WHERE provider_id = 'ollama' AND model = 'prova:cloud' ORDER BY id DESC LIMIT 1;`)
      if (lastCost !== '' && Number(lastCost) > 0) break
      await sleep(100)
    }
    const costNum = lastCost === '' ? null : Number(lastCost)
    check('R7b dopo prezzo personalizzato (1$/2$ M), nuova chiamata su prova:cloud ha costUsd > 0 nel DB', costNum !== null && costNum > 0, JSON.stringify({ lastCost, costNum }))
  } catch (e) {
    check('R7 Ollama :cloud non locale', false, e.message)
  }

  // =========================================================================
  // R12 — Ollama con modelli cloud non è «gratis e privato» (Impostazioni › Modelli)
  // =========================================================================
  s.scena('R12-ollama-place-line')
  try {
    await s.rpc(`saveProvider(${JSON.stringify({ id: 'ollama_local_only', name: 'Ollama Locale', kind: 'ollama', baseUrl: fakeOllamaLocal.url, apiKey: '', enabled: true })})`)
    await s.eval(`location.reload(); return true`)
    await s.attendi(`!!document.querySelector('aside nav')`, { entro: 15_000, motivo: 'reload dopo aggiunta Ollama Locale' })
    await vaiSchedaImpostazioni(s, 'Modelli')
    await s.attendi(`(() => {
      const dlg = ${SETTINGS_ROOT}
      if (!dlg) return false
      const rows = [...dlg.querySelectorAll('[data-testid="source-row"]')]
      const rCloud = rows.find((b) => b.querySelector('[title="Ollama"]'))
      const rLocal = rows.find((b) => b.querySelector('[title="Ollama Locale"]'))
      return !!rCloud && !!rLocal && (rCloud.textContent ?? '').includes('Collegato') && (rLocal.textContent ?? '').includes('Collegato')
    })()`, { entro: 15_000, motivo: 'righe Ollama e Ollama Locale collegate in Modelli' })

    const lines = await s.eval(`
      const dlg = ${SETTINGS_ROOT}
      const rows = [...dlg.querySelectorAll('[data-testid="source-row"]')]
      const rCloud = rows.find((b) => b.querySelector('[title="Ollama"]'))
      const rLocal = rows.find((b) => b.querySelector('[title="Ollama Locale"]'))
      return {
        cloudRow: (rCloud?.textContent ?? '').replace(/\\s+/g, ' ').trim(),
        localRow: (rLocal?.textContent ?? '').replace(/\\s+/g, ' ').trim()
      }
    `)
    const okR12 = lines.cloudRow.includes('Sul tuo Mac, 2 modelli. Uno è nel cloud di Ollama, a consumo')
      && !lines.localRow.includes('a consumo')
      && lines.localRow.includes('Sul tuo Mac, 1 modello')
      && !lines.localRow.includes('nel cloud di Ollama')
    check('R12 ModelsPage: Ollama con :cloud mostra riga cloud a consumo, solo :7b no', okR12, JSON.stringify(lines))
    await chiudiImpostazioni(s)
    await s.rpc(`deleteProvider('ollama_local_only')`).catch(() => undefined)
  } catch (e) {
    check('R12 ModelsPage: Ollama con :cloud non è «gratis e privato»', false, e.message)
    await chiudiImpostazioni(s).catch(() => undefined)
  }

  // =========================================================================
  // R8 — Il titolo non passa sotto la fila dei bottoni a barra chiusa
  //      (1280 e 900; chat, squadra, documento 80 caratteri, Plugin, Da approvare;
  //       normale e con pillola larga da 20 voci)
  // =========================================================================
  s.scena('R8-riserva-sinistra')
  try {
    const LONG_DOC_TITLE = 'Relazione trimestrale consolidata di analisi operativa e piano investimenti 2026'
    const r8Group = await s.rpc(`groupCreate(${JSON.stringify('Squadra operativa trimestrale R8')}, ${JSON.stringify([mainId, 'agent_rb_cloud', 'agent_rb_local'])}, ${JSON.stringify(mainId)}, ${JSON.stringify('Verifica testata')})`)
    const r8DocId = 'lib_r8_long'
    const r8DocDir = join(data, 'data', 'library', r8DocId)
    mkdirSync(r8DocDir, { recursive: true })
    writeFileSync(join(r8DocDir, 'v1.md'), `# ${LONG_DOC_TITLE}\n\nContenuto di verifica per R8.\n`)
    withDb(s, (db) => {
      db.prepare('INSERT OR REPLACE INTO library_items (id, kind, title, author_agent_id, created_at, updated_at, pinned, tainted, current_version, chart_kind, file_name, file_sha256, file_size, file_mime, archived) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(r8DocId, 'document', LONG_DOC_TITLE, mainId, ISTANTE_FERMO + 9000, ISTANTE_FERMO + 9000, 0, 0, 1, null, null, null, null, null, 0)
    })
    await s.eval(`location.reload(); return true`)
    await s.attendi(`!!document.querySelector('aside nav [data-group="${r8Group.id}"]')`, { entro: 20_000, motivo: 'squadra R8 caricata nella barra' })

    const apriBarraOCassetto = async () => {
      const hasOpen = await s.eval(`return !!document.querySelector('[data-testid="sidebar-approvals"]')`)
      if (!hasOpen) {
        await s.eval(`document.querySelector('[data-testid="sidebar-toggle"]')?.click(); return true`)
        await s.attendi(`!!document.querySelector('[data-testid="sidebar-approvals"]')`, { entro: 5_000, motivo: 'barra o cassetto aperto' })
        await sleep(120)
      }
    }
    const chiudiBarraOCassetto = async () => {
      const hasDrawer = await s.eval(`return !!document.querySelector('[data-testid="sidebar-drawer"]')`)
      if (hasDrawer) {
        await s.eval(`document.querySelector('[data-testid="sidebar-drawer-backdrop"]')?.click(); return true`)
        await s.attendi(`!document.querySelector('[data-testid="sidebar-drawer"]')`, { entro: 5_000, motivo: 'cassetto chiuso' })
      }
      const hasTop = await s.eval(`return !!document.querySelector('[data-testid="top-new"]')`)
      if (!hasTop) {
        await s.eval(`document.querySelector('[data-testid="sidebar-toggle"]')?.click(); return true`)
        await s.attendi(`!!document.querySelector('[data-testid="top-new"]')`, { entro: 5_000, motivo: 'fila sospesa visibile' })
      }
      await sleep(220)
    }
    const chiudiSovraPagine = async () => {
      // «Da approvare» and the Library close from the entry of the bar that opened them
      if (await s.eval(`return !!document.querySelector('[data-testid="approvals-center"], [data-testid="library-panel"]')`)) await apriBarraOCassetto()
      await s.eval(`
        document.querySelector('[data-testid="page-close"]')?.click()
        if (document.querySelector('[data-testid="approvals-center"]')) document.querySelector('[data-testid="sidebar-approvals"]')?.click()
        document.querySelector('[data-testid="plugin-page"] button[aria-label*="Torna"]')?.click()
        if (document.querySelector('[data-testid="library-panel"]')) [...document.querySelector('[data-testid="sidebar-approvals"]').closest('nav').querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === 'Libreria')?.click()
        return true
      `)
      await sleep(150)
    }
    const misuraTestata = async (label) => s.eval(`
      const floatEl = document.querySelector('[data-testid="top-new"]')?.parentElement
      if (!floatEl) return { label: ${JSON.stringify(label)}, error: 'fila sospesa non trovata' }
      const fr = floatEl.getBoundingClientRect()
      const heads = [...document.querySelectorAll('[data-col-head], [data-page-shell="root"] .wide-head')].filter((el) => {
        const r = el.getBoundingClientRect()
        if (r.width <= 0 || r.height <= 0 || getComputedStyle(el).visibility === 'hidden') return false
        const top = document.elementFromPoint(Math.round(r.right - 20), Math.round(r.top + r.height / 2))
        return !!top && (el.contains(top) || top.contains(el))
      })
      const hits = []
      let textCount = 0
      for (const h of heads) {
        const w = document.createTreeWalker(h, NodeFilter.SHOW_TEXT)
        let node
        while ((node = w.nextNode())) {
          const txt = (node.nodeValue ?? '').trim()
          if (!txt) continue
          const parent = node.parentElement
          if (!parent || parent.getClientRects().length === 0) continue
          const cs = getComputedStyle(parent)
          if (cs.visibility === 'hidden' || cs.opacity === '0') continue
          let clipL = -Infinity, clipR = Infinity, clipT = -Infinity, clipB = Infinity
          for (let p = parent; p && p !== document.body; p = p.parentElement) {
            const pcs = getComputedStyle(p)
            if (pcs.overflowX !== 'visible' || pcs.overflowY !== 'visible') {
              const pr = p.getBoundingClientRect()
              if (pcs.overflowX !== 'visible') { clipL = Math.max(clipL, pr.left); clipR = Math.min(clipR, pr.right) }
              if (pcs.overflowY !== 'visible') { clipT = Math.max(clipT, pr.top); clipB = Math.min(clipB, pr.bottom) }
            }
          }
          const range = document.createRange()
          range.selectNodeContents(node)
          const rects = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5)
          for (const raw of rects) {
            const r = {
              left: Math.max(raw.left, clipL),
              right: Math.min(raw.right, clipR),
              top: Math.max(raw.top, clipT),
              bottom: Math.min(raw.bottom, clipB)
            }
            if (r.right - r.left <= 0.5 || r.bottom - r.top <= 0.5) continue
            textCount++
            if (r.left < fr.right + 4 && r.right > fr.left - 4 && r.top < fr.bottom && r.bottom > fr.top) {
              hits.push({
                head: h.getAttribute('data-col-head') ?? 'pagina larga',
                text: txt.slice(0, 36),
                tL: Number(r.left.toFixed(1)),
                fR: Number(fr.right.toFixed(1))
              })
            }
          }
        }
      }
      return { label: ${JSON.stringify(label)}, textCount, floatR: Math.round(fr.right), hits }
    `)

    const passaTutteLeVisteR8 = async (tag) => {
      const violations = []
      let checked = 0
      for (const [w, h] of [[1280, 800], [900, 640]]) {
        await s.viewport(w, h)
        // 1) Chat
        await chiudiSovraPagine()
        await apriBarraOCassetto()
        await s.eval(`document.querySelector('[data-agent="${mainId}"] button')?.click(); return true`)
        await s.attendi(`!!document.querySelector('[data-col-head="chat"]') && !document.querySelector('[data-testid="page-view"]')`, { entro: 6_000, motivo: 'chat aperta' })
        await chiudiBarraOCassetto()
        const mChat = await misuraTestata(`${tag}/${w}/chat`)
        checked++
        if (mChat.error || mChat.textCount === 0 || mChat.hits.length > 0) violations.push(mChat)

        // 2) Squadra
        await apriBarraOCassetto()
        // fase aspetto A2.8: nella riga di una squadra il PRIMO bottone è la freccetta dei membri — apre la chat il bottone del NOME
        await s.eval(`document.querySelector('[data-group="${r8Group.id}"] button:has([data-testid="row-name"])')?.click(); return true`)
        await s.attendi(`(document.querySelector('[data-col-head="chat"]')?.textContent ?? '').includes('Squadra operativa')`, { entro: 6_000, motivo: 'squadra R8 aperta' })
        await chiudiBarraOCassetto()
        const mTeam = await misuraTestata(`${tag}/${w}/squadra`)
        checked++
        if (mTeam.error || mTeam.textCount === 0 || mTeam.hits.length > 0) violations.push(mTeam)

        // 3) Documento della Libreria con titolo lungo (80 caratteri)
        await apriBarraOCassetto()
        const libClicked = await s.eval(`
          const root = document.querySelector('[data-testid="sidebar-approvals"]')?.closest('nav')
          const btn = root ? [...root.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim().startsWith('Libreria')) : null
          btn?.click()
          return { found: !!btn, hasPanel: !!document.querySelector('[data-testid="library-panel"]') }
        `)
        await s.attendi(`!!document.querySelector('[data-testid="library-panel"]')`, { entro: 8_000, motivo: 'pannello Libreria aperto ' + JSON.stringify(libClicked) })
        await s.attendi(`!!document.querySelector('[data-testid="library-open-${r8DocId}"]')`, { entro: 8_000, motivo: 'documento lungo in Libreria' })
        await s.eval(`document.querySelector('[data-testid="library-open-${r8DocId}"]')?.click(); return true`)
        await s.attendi(`!!document.querySelector('[data-testid="page-view"] [data-col-head="colonna"]') && (document.querySelector('[data-testid="page-view"] [data-col-head="colonna"]')?.textContent ?? '').includes('Relazione trimestrale')`, { entro: 8_000, motivo: 'documento lungo aperto' })
        await chiudiBarraOCassetto()
        const mDoc = await misuraTestata(`${tag}/${w}/documento`)
        checked++
        if (mDoc.error || mDoc.textCount === 0 || mDoc.hits.length > 0) violations.push(mDoc)
        await s.eval(`document.querySelector('[data-testid="page-view"] [data-col-head="colonna"] > button').click(); return true`)
        await s.attendi(`!document.querySelector('[data-testid="page-view"]')`, { entro: 5_000, motivo: 'documento chiuso' }).catch(() => undefined)

        // 4) Plugin
        await apriBarraOCassetto()
        await s.eval(`
          const root = document.querySelector('[data-testid="sidebar-approvals"]')?.closest('nav')
          const btn = root ? [...root.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim().startsWith('Plugin')) : null
          btn?.click()
          return !!btn
        `)
        await s.attendi(`!!document.querySelector('[data-testid="plugin-page"] [data-col-head="pagina"]')`, { entro: 8_000, motivo: 'Plugin aperto' })
        await chiudiBarraOCassetto()
        const mPlugin = await misuraTestata(`${tag}/${w}/plugin`)
        checked++
        if (mPlugin.error || mPlugin.textCount === 0 || mPlugin.hits.length > 0) violations.push(mPlugin)

        // 5) Da approvare
        await apriBarraOCassetto()
        await s.eval(`document.querySelector('[data-testid="sidebar-approvals"]')?.click(); return true`)
        await s.attendi(`!!document.querySelector('[data-testid="approvals-center"] .wide-head h1')`, { entro: 8_000, motivo: 'Da approvare aperto' })
        await chiudiBarraOCassetto()
        const mAppr = await misuraTestata(`${tag}/${w}/da-approvare`)
        checked++
        if (mAppr.error || mAppr.textCount === 0 || mAppr.hits.length > 0) violations.push(mAppr)
        await chiudiSovraPagine()
      }
      return { checked, violations }
    }

    const r8Base = await passaTutteLeVisteR8('base')
    check('R8a barra chiusa (1280 e 900, 5 viste): nessun testo in testata sotto la fila sospesa (+4 px)', r8Base.checked === 10 && r8Base.violations.length === 0, JSON.stringify({ checked: r8Base.checked, violations: r8Base.violations.slice(0, 6) }))

    // Passata con pillola larga (20 voci in attesa + 10 bot al lavoro)
    withDb(s, (db) => {
      const ins = db.prepare(
        'INSERT OR REPLACE INTO agents(id, name, description, provider_id, model, status, unread, created_at, section, avatar) VALUES(?,?,?,?,?,?,?,?,?,?)'
      )
      for (let i = 1; i <= 20; i++) {
        ins.run(`r8_pill_w_${String(i).padStart(2, '0')}`, `Attesa ${i}`, 'bot attesa', 'ollama', 'prova:7b', 'paused-for-approval', 0, ISTANTE_FERMO - i * 1000, '', JSON.stringify({ family: 'h-creature', color: 'c4' }))
      }
      for (let i = 1; i <= 10; i++) {
        ins.run(`r8_pill_r_${String(i).padStart(2, '0')}`, `Lavoro ${i}`, 'bot lavoro', 'ollama', 'prova:7b', 'running', 0, ISTANTE_FERMO - (30 + i) * 1000, '', JSON.stringify({ family: 'h-creature', color: 'c5' }))
      }
    })
    await s.viewport(1280, 800)
    await s.eval(`location.reload(); return true`)
    await s.attendi(`!!document.querySelector('[data-testid="sidebar-toggle"]')`, { entro: 15_000, motivo: 'reload per pillola larga' })
    await chiudiBarraOCassetto()
    await s.attendi(`!!document.querySelector('[data-testid="attention-pill"]') && (document.querySelector('[data-testid="attention-pill"]')?.textContent ?? '').includes('20')`, { entro: 10_000, motivo: 'pillola larga con 20 voci visibile' })

    const r8Pill = await passaTutteLeVisteR8('pillola20')
    check('R8b barra chiusa con pillola larga (20 voci, 1280 e 900, 5 viste): nessuna intersezione (+4 px)', r8Pill.checked === 10 && r8Pill.violations.length === 0, JSON.stringify({ checked: r8Pill.checked, violations: r8Pill.violations.slice(0, 6) }))

    // Pulizia R8 e ripristino viewport 1280x800 + barra aperta
    withDb(s, (db) => {
      db.prepare(`DELETE FROM agents WHERE id LIKE 'r8_pill_%'`).run()
    })
    await s.viewport(1280, 800)
    await s.eval(`location.reload(); return true`)
    await s.attendi(`!!document.querySelector('[data-testid="sidebar-toggle"]')`, { entro: 15_000, motivo: 'reload post-R8' })
    await apriBarraOCassetto()
  } catch (e) {
    check('R8 riserva sinistra a barra chiusa', false, e.message)
  }

  // =========================================================================
  // R10 — Prendere il controllo nello schermo staccato (PiP + VNC finto)
  // =========================================================================
  s.scena('R10-pip-controllo')
  try {
    // Avvia il browser finto del bot principale così la PiP si collega allo schermo
    await s.rpc(`screenOpen(${JSON.stringify(mainId)}, 'view')`)
    await s.attendi(`(await window.sandbot.screenStatus(${JSON.stringify(mainId)}))?.browser === 'running'`, { entro: 12_000, motivo: 'browser finto attivo' })
    await s.rpc(`pipOpen(${JSON.stringify(mainId)})`)

    // Trova il target CDP della finestra PiP
    let pipTarget = null
    const pipDeadline = Date.now() + 12_000
    while (!pipTarget && Date.now() < pipDeadline) {
      const list = await httpJson(s.debugPort, '/json/list')
      pipTarget = list.find((t) => t.type === 'page' && (t.url ?? '').includes('/pip/')) ?? null
      if (!pipTarget) await sleep(150)
    }
    if (!pipTarget) throw new Error('target CDP della finestra PiP non trovato')
    pipCdp = await apriCdp(pipTarget.webSocketDebuggerUrl)
    await pipCdp.send('Page.enable').catch(() => undefined)
    const pipEval = async (expr) => {
      const r = await pipCdp.send('Runtime.evaluate', { expression: `((async () => { ${expr} })())`, awaitPromise: true, returnByValue: true })
      if (r.exceptionDetails) throw new Error('pip renderer: ' + JSON.stringify(r.exceptionDetails.exception?.description ?? r.exceptionDetails).slice(0, 300))
      return r?.result?.value
    }
    const pipAttendi = async (expr, entro = 10_000, motivo = 'pip') => {
      const end = Date.now() + entro
      let last = null
      for (;;) {
        try {
          last = await pipEval(`return (${expr})`)
          if (last) return last
        } catch (e) { last = String(e.message) }
        if (Date.now() > end) throw new Error(`attesa PiP scaduta (${entro}ms): ${motivo} — ${JSON.stringify(last)}`)
        await sleep(80)
      }
    }
    const pipClick = async (x, y) => {
      await pipCdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 })
      await sleep(40)
      await pipCdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 })
      await sleep(40)
      await pipCdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 })
    }

    // Attendi che il canvas VNC della PiP sia collegato
    await pipAttendi(`(() => { const c = document.querySelector('[data-testid="pip-view"] canvas'); return !!c && c.width > 0 && c.height > 0 })()`, 12_000, 'canvas noVNC nella PiP')

    // 1) La finestra staccata offre «Prendi il controllo»
    const takeBtnInfo = await pipEval(`
      const bar = document.querySelector('[data-testid="pip-bar"]')
      const btn = bar ? [...bar.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('Prendi il controllo')) : null
      return { hasTakeBtn: !!btn, barText: (bar?.textContent ?? '').replace(/\\s+/g, ' ').trim() }
    `)
    check('R10a PiP offre «Prendi il controllo» nella barra in alto', takeBtnInfo.hasTakeBtn === true, JSON.stringify(takeBtnInfo))

    let clickArrived = false
    let viewOnlyFalse = false
    let doneRestoredReadOnly = false
    let closeReleasedControl = false
    let r10Diag = {}

    if (takeBtnInfo.hasTakeBtn) {
      // 2) Clic su «Prendi il controllo» → viewOnly=false e un clic CDP sullo schermo arriva a vnc-control.sock
      await pipEval(`
        const bar = document.querySelector('[data-testid="pip-bar"]')
        const btn = [...bar.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('Prendi il controllo'))
        btn.click()
        return true
      `)
      await pipAttendi(`(() => {
        const bar = document.querySelector('[data-testid="pip-bar"]')
        const view = document.querySelector('[data-testid="pip-view"]')
        const hasDone = bar && [...bar.querySelectorAll('button')].some((b) => (b.textContent ?? '').includes('Ho finito'))
        const canvas = view?.querySelector('canvas')
        return !!hasDone && !!canvas && canvas.width > 0
      })()`, 10_000, 'PiP passata in controllo con «Ho finito»')
      await s.attendi(`(await window.sandbot.screenStatus(${JSON.stringify(mainId)}))?.control === true`, { entro: 8_000, motivo: 'screenStatus.control === true' })
      await sleep(250)

      const ctrlState = await pipEval(`
        const view = document.querySelector('[data-testid="pip-view"]')
        const canvas = view?.querySelector('canvas')
        const holder = canvas?.parentElement?.parentElement
        const pe = holder ? getComputedStyle(holder).pointerEvents : null
        const r = canvas?.getBoundingClientRect()
        return {
          viewOnlyAttr: view?.getAttribute('data-view-only') ?? null,
          pointerEvents: pe,
          cx: r ? Math.round(r.left + r.width / 2) : 0,
          cy: r ? Math.round(r.top + r.height / 2) : 0
        }
      `)
      const statsBefore = await rfbControl.stats()
      await pipClick(ctrlState.cx, ctrlState.cy)
      await sleep(250)
      const statsAfter = await rfbControl.stats()
      viewOnlyFalse = ctrlState.viewOnlyAttr === 'false' && ctrlState.pointerEvents !== 'none'
      clickArrived = statsAfter.pointerClicks > statsBefore.pointerClicks
      r10Diag.control = { ctrlState, before: statsBefore.pointerClicks, after: statsAfter.pointerClicks, lastPointer: statsAfter.lastPointer }

      // 3) «Ho finito» rimette in sola lettura
      await pipEval(`
        const bar = document.querySelector('[data-testid="pip-bar"]')
        const btn = [...bar.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('Ho finito'))
        btn.click()
        return true
      `)
      await s.attendi(`(await window.sandbot.screenStatus(${JSON.stringify(mainId)}))?.control === false`, { entro: 8_000, motivo: 'screenStatus.control tornato false dopo Ho finito' })
      await pipAttendi(`(() => {
        const bar = document.querySelector('[data-testid="pip-bar"]')
        return bar && [...bar.querySelectorAll('button')].some((b) => (b.textContent ?? '').includes('Prendi il controllo'))
      })()`, 10_000, 'PiP tornata in sola lettura con Prendi il controllo')
      const roState = await pipEval(`
        const view = document.querySelector('[data-testid="pip-view"]')
        return { viewOnlyAttr: view?.getAttribute('data-view-only') ?? null }
      `)
      const beforeRoClick = await rfbControl.stats()
      await pipClick(ctrlState.cx, ctrlState.cy)
      await sleep(200)
      const afterRoClick = await rfbControl.stats()
      doneRestoredReadOnly = roState.viewOnlyAttr === 'true' && afterRoClick.pointerClicks === beforeRoClick.pointerClicks
      r10Diag.afterDone = { roState, before: beforeRoClick.pointerClicks, after: afterRoClick.pointerClicks }

      // 4) Riprende il controllo e chiude la finestra → controllo rilasciato
      await pipEval(`
        const bar = document.querySelector('[data-testid="pip-bar"]')
        const btn = [...bar.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('Prendi il controllo'))
        btn.click()
        return true
      `)
      await s.attendi(`(await window.sandbot.screenStatus(${JSON.stringify(mainId)}))?.control === true`, { entro: 8_000, motivo: 'controllo ripreso prima della chiusura' })
      await pipEval(`document.querySelector('[data-testid="pip-close"]')?.click(); return true`)
      await s.attendi(`(await window.sandbot.pipState())?.open === false && (await window.sandbot.screenStatus(${JSON.stringify(mainId)}))?.control === false`, { entro: 10_000, motivo: 'PiP chiusa e controllo rilasciato' })
      closeReleasedControl = true
    } else {
      await s.rpc(`pipClose()`).catch(() => undefined)
    }

    check('R10b dopo «Prendi il controllo», viewOnly=false e un clic mouse CDP arriva a vnc-control.sock', viewOnlyFalse && clickArrived, JSON.stringify(r10Diag.control ?? null))
    check('R10c «Ho finito» nella PiP rimette in sola lettura e rilascia il controllo', doneRestoredReadOnly, JSON.stringify(r10Diag.afterDone ?? null))
    check('R10d chiudere la finestra PiP in controllo rilascia il controllo', closeReleasedControl, JSON.stringify({ closeReleasedControl }))
  } catch (e) {
    check('R10 controllo nello schermo staccato (PiP)', false, e.message)
    await s.rpc(`pipClose()`).catch(() => undefined)
  }

  fotografiaLlama = fotografaLlamaServerDellaCorsa({ prefix: PREFIX, radice: tmp, home, pidApp: app?.pid ?? null })
} finally {
  try { pipCdp?.sock?.close() } catch { /* ignore */ }
  try { cdp?.sock?.close() } catch { /* ignore */ }
  try { app?.kill('SIGTERM') } catch { /* ignore */ }
  if (Number.isInteger(app?.pid)) await waitPidGone(app.pid, 8_000).catch(() => undefined)
  rfbView?.close()
  rfbControl?.close()
  await stopProbeDaemons(PREFIX, { log: () => undefined }).catch(() => undefined)
  await fakeOllama?.close().catch(() => undefined)
  await fakeOllamaLocal?.close().catch(() => undefined)
  await fakeDeepseek?.close().catch(() => undefined)
  await fakeZai?.close().catch(() => undefined)
  const tentativi = leggiTentativiLocali(data)
  if (tentativi.length > 0) {
    check('I1 nessun contatto ai servizi locali veri', false, messaggioTentativiLocali(tentativi))
  }
  await cleanupProbeRun({ pids: [rfbView?.pid, rfbControl?.pid].filter(Boolean), prefix: PREFIX, dirs: [tmp, fakeScreenDir], log: () => undefined, capMs: 15_000 }).catch(() => undefined)
  const llama = llamaServerDellaCorsa({ prefix: PREFIX, radice: tmp, home, fotografia: fotografiaLlama })
  if (llama.length > 0) {
    check('I2 nessun llama-server rimasto vivo', false, messaggioLlamaServer(llama))
  }
}

log(failed === 0 ? 'TUTTI VERDI' : `${failed} CONTROLLI ROSSI`)
process.exit(failed === 0 ? 0 : 1)
