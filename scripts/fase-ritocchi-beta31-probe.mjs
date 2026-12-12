#!/usr/bin/env node
// Sonda della fase ritocchi-beta31 — i controlli R1–R7 della spec, sull'app VERA
// da out/ con SANDBOT_TEST_USER_DATA e servizi finti su 127.0.0.1 (nessuna rete
// esterna, mai le porte 11434 e 1234).
//
//   node scripts/fase-ritocchi-beta31-probe.mjs
import { spawn, execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ROOT, TMP_BASE, portaLibera, argvDellApp, apriCdp,
  leggiTentativiLocali, messaggioTentativiLocali,
  fotografaLlamaServerDellaCorsa, llamaServerDellaCorsa, messaggioLlamaServer
} from './lib/sonda.mjs'
import { withDb, ISTANTE_FERMO, SETTINGS_ROOT } from './lib/scene.mjs'
import { stopProbeDaemons } from './lib/probe-daemons.mjs'
import { cleanupProbeRun } from './lib/probe-rm.mjs'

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
const dbPath = join(data, 'data', 'sandbot.db')
const fileScena = join(tmp, 'scena-corrente.txt')
mkdirSync(data, { recursive: true })
mkdirSync(home, { recursive: true })

// Server Ollama finto su 127.0.0.1:0 — serve /api/tags, /api/show e /v1/chat/completions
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
  await s.eval(`
    const trig = document.querySelector('[data-testid="account-menu-trigger"]')
    if (!trig) throw new Error('account-menu-trigger non trovato')
    trig.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1 }))
    trig.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 1 }))
    trig.click()
    return true
  `)
  await s.attendi(`[...document.querySelectorAll('[role="menuitem"]')].some((m) => (m.textContent ?? '').trim() === 'Impostazioni')`, { entro: 5_000, motivo: 'menu account aperto con Impostazioni' })
  await s.eval(`[...document.querySelectorAll('[role="menuitem"]')].find((e) => (e.textContent ?? '').trim() === 'Impostazioni')?.click(); return true`)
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

const vaiSchedaImpostazioni = async (s, nome) => {
  await apriImpostazioni(s)
  const ok = await s.eval(`
    const dlg = ${SETTINGS_ROOT}
    if (!dlg) return false
    const btn = [...dlg.querySelectorAll('nav button')].find((b) => (b.textContent ?? '').trim() === ${JSON.stringify(nome)})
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
let fakeDeepseek = null
let fakeZai = null

try {
  fakeOllama = await startFakeOllama()
  fakeDeepseek = await startFakeCompat(['deepseek-chat', 'deepseek-reasoner'])
  fakeZai = await startFakeCompat(['glm-5.3', 'glm-5.3-flash'])
  env = {
    HOME: home,
    PATH: process.env.PATH,
    SQLITE_TMPDIR: tmp,
    SANDBOT_TEST_USER_DATA: data,
    SANDBOT_TEST_FAKE_KEYCHAIN: join(data, 'keychain-finta.json'),
    SANDBOT_TEST_FAKE_SAFESTORAGE: join(data, 'safestorage-finta.json'),
    SANDBOT_TEST_LOCAL_LLM_URLS: `ollama=${fakeOllama.url}`,
    SANDBOT_TEST_LOCAL_LLM_SCENE: fileScena
  }
  log('Ollama finto:', fakeOllama.url, '· DeepSeek finto:', fakeDeepseek.url, '· Z.ai finto:', fakeZai.url)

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
      const tabs = await s.eval(`
        const dlg = ${SETTINGS_ROOT}
        return [...dlg.querySelectorAll('nav button')].map((b) => (b.textContent ?? '').trim()).filter(Boolean)
      `)
      for (const tab of tabs) {
        await vaiSchedaImpostazioni(s, tab)
        const measureAll = () => s.eval(`
          const dlg = ${SETTINGS_ROOT}
          const sws = [...dlg.querySelectorAll('[role="switch"]')].filter((el) => el.getClientRects().length > 0)
          return sws.map((sw) => {
            const spans = [...sw.querySelectorAll('span')].map((sp) => ({ el: sp, r: sp.getBoundingClientRect() }))
            const track = spans.find((x) => x.r.width > x.r.height + 2)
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
  // R2 — Orari della «Finestra di consegna» non tagliati (tutti e 4 i campi con «23:59»)
  // =========================================================================
  s.scena('R2-orari')
  try {
    await vaiSchedaImpostazioni(s, 'Generali')
    const misuraOrari = async (mode) => {
      await s.eval(`
        const dlg = ${SETTINGS_ROOT}
        const rows = [...dlg.querySelectorAll('div')].filter((d) => d.textContent?.includes('Finestra di consegna'))
        const row = rows.reverse().find((d) => d.querySelector('select') && d.querySelectorAll('input').length === 2)
        if (!row) throw new Error('riga Finestra di consegna non trovata')
        const sel = row.querySelector('select')
        Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set.call(sel, ${JSON.stringify(mode)})
        sel.dispatchEvent(new Event('change', { bubbles: true }))
        return true
      `)
      await sleep(150)
      return s.eval(`
        const dlg = ${SETTINGS_ROOT}
        const rows = [...dlg.querySelectorAll('div')].filter((d) => d.textContent?.includes('Finestra di consegna'))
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
      const rows = [...dlg.querySelectorAll('div')].filter((d) => d.textContent?.includes('Finestra di consegna'))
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
    check('R2 orari Finestra di consegna (4 campi con «23:59»)', ok, JSON.stringify(all4))
  } catch (e) {
    check('R2 orari Finestra di consegna (4 campi con «23:59»)', false, e.message)
  }

  // =========================================================================
  // R6 — Gruppi del selettore del modello (almeno 3 gruppi: Ollama, DeepSeek, Z.ai)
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
      return opts.length >= 6
    })()`, { entro: 12_000, motivo: 'ModelSelect aperto con 3 gruppi di modelli caricati' })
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

    const groupsOk = geom.length >= 3
      && geom.every((g) => g.headRole !== 'option' && g.headText && g.groupRole === 'group' && g.ariaLabelledBy && g.ariaLabelledBy === g.headId)
      && geom.every((g) => g.fontSize !== null && g.fontSize <= 12.5 && g.fontWeight !== null && g.fontWeight >= 600)
      && geom.slice(1).every((g) => g.gap !== null && g.gap >= 12)
      && !arrowCheck.hitHeader
    check('R6 gruppi ModelSelect (spazio >=12px, stile caption/semibold, aria-labelledby, frecce)', groupsOk, JSON.stringify({ geom, arrowCheck }))
  } catch (e) {
    check('R6 gruppi ModelSelect (spazio >=12px, stile caption/semibold, aria-labelledby, frecce)', false, e.message)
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
  // R3 — Via la scritta «Fissati», resta una linea sotto l'ultimo fissato, aria-label «Fissati»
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
      const sepBelowLast = !!(sep && lastPin && sep.getBoundingClientRect().top >= lastPin.getBoundingClientRect().bottom - 1)
      return {
        hasFissatiText,
        hasGroup: !!grp,
        groupAria: grp?.getAttribute('aria-label') ?? null,
        hasSep: !!sep,
        sepBelowLast,
        pinnedCount: pinned.length
      }
    `)
    // Ripristina solo principale fissato
    await s.rpc(`settingsSet('sidebar.pins', ${JSON.stringify(['a:' + mainId])})`)
    await s.eval(`location.reload(); return true`)
    await s.attendi(`document.querySelector('[data-agent="agent_rb_cloud"]')?.getAttribute('data-pinned') === 'false'`, { entro: 15_000, motivo: 'ripristino 1 fissato' })
    const ok = !soloMain.hasFissatiText && !soloMain.hasSep
      && !dueFissati.hasFissatiText && dueFissati.hasGroup && dueFissati.groupAria === 'Fissati'
      && dueFissati.hasSep && dueFissati.sepBelowLast
    check('R3 fissati senza scritta, con linea e aria-label «Fissati»', ok, JSON.stringify({ soloMain, dueFissati }))
  } catch (e) {
    check('R3 fissati senza scritta, con linea e aria-label «Fissati»', false, e.message)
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
      return txt.includes('ollama:prova:cloud') && txt.includes('ollama:prova:7b')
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
        cloudCost: cellOf('ollama:prova:cloud'),
        localCost: cellOf('ollama:prova:7b'),
        cloudInEditor: editorText.includes('prova:cloud'),
        localInEditor: editorText.includes('prova:7b')
      }
    `)
    const okUsage1 = usage1.cloudCost !== 'locale' && usage1.cloudCost === '—'
      && usage1.localCost === 'locale'
      && usage1.cloudInEditor === true && usage1.localInEditor === false
    check('R7a Uso e costi: prova:cloud non è «locale» ed è nell\'editor, prova:7b è «locale» e non c\'è', okUsage1, JSON.stringify(usage1))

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

  fotografiaLlama = fotografaLlamaServerDellaCorsa({ prefix: PREFIX, radice: tmp, home, pidApp: app?.pid ?? null })
} finally {
  try { cdp?.sock?.close() } catch { /* ignore */ }
  try { app?.kill('SIGTERM') } catch { /* ignore */ }
  if (Number.isInteger(app?.pid)) await waitPidGone(app.pid, 8_000).catch(() => undefined)
  await stopProbeDaemons(PREFIX, { log: () => undefined }).catch(() => undefined)
  await fakeOllama?.close().catch(() => undefined)
  await fakeDeepseek?.close().catch(() => undefined)
  await fakeZai?.close().catch(() => undefined)
  const tentativi = leggiTentativiLocali(data)
  if (tentativi.length > 0) {
    check('I1 nessun contatto ai servizi locali veri', false, messaggioTentativiLocali(tentativi))
  }
  await cleanupProbeRun({ pids: [], prefix: PREFIX, dirs: [tmp], log: () => undefined, capMs: 15_000 }).catch(() => undefined)
  const llama = llamaServerDellaCorsa({ prefix: PREFIX, radice: tmp, home, fotografia: fotografiaLlama })
  if (llama.length > 0) {
    check('I2 nessun llama-server rimasto vivo', false, messaggioLlamaServer(llama))
  }
}

log(failed === 0 ? 'TUTTI VERDI' : `${failed} CONTROLLI ROSSI`)
process.exit(failed === 0 ? 0 : 1)
