#!/usr/bin/env node
// Sonda Electron della fase «aiutanti» (AH7, con AH1/AH2/AH3 dal vivo).
// L'app VERA (build di sviluppo in out/) su cartella dati TEMPORANEA,
// isolamento di sempre: NESSUNA RETE VERA, tutto su 127.0.0.1, modello FINTO
// a copione, NESSUN container/Docker (la modalità è HOST, scelta con la RPC
// box:mode-set — MAI una scrittura diretta nel DB).
//
// Copione: il padre lancia un aiutante; l'aiutante chiama DUE run-command
// (echo innocui nella cartella temporanea della sonda) che in modalità host
// + «Chiedi» fanno DUE card: la prima si approva dalla CHAT DEL PADRE (AH2),
// la seconda dal PANNELLO DEL FIGLIO (AH1); poi wake_parent e il figlio
// finisce done.
//
// Controlli (AH7.2):
//   - la card «Aiutante» passa a «in attesa della tua conferma» entro 2 s;
//   - la card del figlio compare nella chat del padre;
//   - il clic su «Consenti» lì fa ripartire il figlio (seconda card);
//   - la seconda card, approvata dal PANNELLO del figlio, funziona anche lei;
//   - la riga viva cambia almeno una volta e il tempo scorre;
//   - nel log del daemon non c'è nessun «non in attesa».
// Catture CDP in docs/catture/aiutanti/.
// A FINE SONDA si chiude ANCHE il daemon di sviluppo (pid in daemon.lock
// dentro la cartella dati temporanea), la cartella viene rimossa, nessun push.
import { baseTemporanea } from './lib/base-temporanea.mjs'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = process.env.SANDBOT_PROBE_ROOT ?? resolve(import.meta.dirname, '..')
// Vincoli della fase: temporanei SOLO con mkdtemp nella cartella indicata
const TMP = mkdtempSync(baseTemporanea() + '/sandbot-fase-aiutanti-')
const DATA = join(TMP, 'data')
const SHOTS = join(ROOT, 'docs', 'catture', 'aiutanti')
mkdirSync(DATA, { recursive: true })

const log = (...a) => console.log('[sonda]', ...a)
let failures = 0
const checks = []
const check = (id, ok, note = '') => {
  checks.push({ id, ok, note })
  if (!ok) failures++
  console.log(`${ok ? 'OK ' : 'KO '} ${id}${note ? ` — ${note}` : ''}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---- il «modello»: server OpenAI-compatible FINTO (risponde da copione) ----
// Le richieste si distinguono SENZA corsa: chi ha il tool wake_parent è il
// FIGLIO; il padre segue la sua sequenza, il figlio la sua (i passi contano).
const chatRequests = []
const chunkOf = (delta, finish = null) =>
  `data: ${JSON.stringify({ id: 'chatcmpl-finto', object: 'chat.completion.chunk', created: 1, model: 'finto', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`
// a command that stays in the bot's own space no longer asks: these ask to run outside it
const ECHO1 = 'echo aiutanti-primo'
const ECHO2 = 'echo aiutanti-secondo'
const parentSteps = []
const childSteps = []
const pushTool = (steps, name, args) => steps.push({ toolCalls: [{ name, arguments: args }] })
const pushText = (steps, text) => steps.push({ text })
// padre: spawn → parola di attesa → (risveglio SUBAGENTS_DONE) → chiusura
pushTool(parentSteps, 'spawn_subagent', {
  title: 'Echo di prova dell’aiutante',
  brief: 'Obiettivo: eseguire due comandi echo innocui nella cartella temporanea della sonda e riferire il loro output. Confini: non usare la rete, non toccare file fuori dalla cartella temporanea, nessun altro comando oltre ai due echo richiesti. Risultato: una riga con l’output esatto dei due comandi e la conferma che entrambi sono stati approvati dall’utente.'
})
pushText(parentSteps, 'Ho lanciato l’aiutante per i due echo: ti faccio sapere quando consegna.')
pushText(parentSteps, 'L’aiutante ha finito: entrambi gli echo sono stati approvati ed eseguiti.')
// figlio: run-command #1 → run-command #2 → wake_parent → parola finale
pushTool(childSteps, 'run-command', { command: ECHO1, workingDirectory: TMP, outside: true })
pushTool(childSteps, 'run-command', { command: ECHO2, workingDirectory: TMP, outside: true })
pushTool(childSteps, 'wake_parent', { summary: 'Entrambi gli echo eseguiti: aiutanti-primo e aiutanti-secondo.' })
pushText(childSteps, 'Fatto.')
const chatOf = (req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    const parsed = JSON.parse(body)
    chatRequests.push(parsed)
    const tools = Array.isArray(parsed.tools) ? parsed.tools.map((t) => t?.function?.name ?? '') : []
    const isChild = tools.includes('wake_parent')
    const steps = isChild ? childSteps : parentSteps
    const next = steps.shift() ?? { text: 'ok' }
    log(`modello: richiesta ${isChild ? 'FIGLIO' : 'PADRE'} → ${next.text ? 'testo' : next.toolCalls[0].name}`)
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(chunkOf({ role: 'assistant', content: '' }))
    if (next.text) res.write(chunkOf({ content: next.text }))
    for (const [i, tc] of (next.toolCalls ?? []).entries()) {
      res.write(chunkOf({ tool_calls: [{ index: i, id: `call_${randomUUID().slice(0, 8)}`, type: 'function', function: { name: tc.name, arguments: JSON.stringify(tc.arguments) } }] }))
    }
    res.write(chunkOf({}, next.toolCalls ? 'tool_calls' : 'stop'))
    res.write('data: [DONE]\n\n')
    res.end()
  })
}
const providerServer = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1')
  if (req.method === 'POST' && url.pathname.endsWith('/chat/completions')) return chatOf(req, res)
  if (url.pathname.endsWith('/models')) {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ id: 'finto' }] }))
    return
  }
  res.writeHead(404).end()
})
await new Promise((r) => providerServer.listen(0, '127.0.0.1', r))
const providerPort = providerServer.address().port

// ---- l'app Electron (build di sviluppo) con dati temporanei ----
const ELECTRON = join(ROOT, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron')
const DEBUG_PORT = 9349
let appLog = ''
const app = spawn(ELECTRON, ['.', `--remote-debugging-port=${DEBUG_PORT}`], {
  cwd: ROOT,
  env: {
    HOME: process.env.HOME,
    ...(process.env.SANDBOT_TEST_TMP_BASE ? { TMPDIR: process.env.SANDBOT_TEST_TMP_BASE } : {}),
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    SANDBOT_TEST_USER_DATA: DATA,
    SANDBOT_TEST_FAKE_KEYCHAIN: join(DATA, 'keychain-finta.json'),
    SANDBOT_TEST_FAKE_SAFESTORAGE: join(DATA, 'safestorage-finta.json')
  },
  stdio: ['ignore', 'pipe', 'pipe']
})
app.stdout.on('data', (d) => { appLog += d.toString() })
app.stderr.on('data', (d) => { appLog += d.toString() })
/** chiude l'app ASPETTANDO che il processo esca davvero (SIGTERM, poi di nuovo, poi SIGKILL) */
const stopAppAndWait = async () => {
  const pid = app?.pid
  try { app?.kill('SIGTERM') } catch { /* già via */ }
  for (let i = 0; i < 15; i++) {
    try { process.kill(pid, 0) } catch { return }
    await sleep(400)
    if (i === 7) { try { app?.kill('SIGTERM') } catch { /* già via */ } }
  }
  try { app?.kill('SIGKILL') } catch { /* già via */ }
  await sleep(400)
}
const daemonPid = () => {
  try {
    const v = JSON.parse(readFileSync(join(DATA, 'data', 'daemon.lock'), 'utf8'))
    return Number.isInteger(v.pid) && v.pid > 1 && v.pid !== process.pid ? v.pid : null
  } catch { return null }
}
const stopDaemon = async () => {
  const pid = daemonPid()
  if (!pid) return
  try { process.kill(pid, 'SIGTERM') } catch { /* già via */ }
  for (let i = 0; i < 30; i++) {
    try { process.kill(pid, 0); await sleep(200) } catch { return }
  }
  try { process.kill(pid, 'SIGKILL') } catch { /* già via */ }
}
const daemonLogText = () => {
  try { return readFileSync(join(DATA, 'data', 'daemon.log'), 'utf8') } catch { return '' }
}

// ---- CDP: pagina del renderer (come le sonde delle fasi precedenti) ----
const httpJson = async (path) => (await fetch(`http://127.0.0.1:${DEBUG_PORT}${path}`).then((r) => r.json()))
async function openCdp(url) {
  const sock = new WebSocket(url)
  await new Promise((res, rej) => { sock.onopen = res; sock.onerror = rej })
  let id = 0
  const waits = new Map()
  sock.onmessage = (m) => {
    const v = JSON.parse(m.data)
    if (v.id && waits.has(v.id)) { const w = waits.get(v.id); waits.delete(v.id); v.error ? w.rej(new Error(v.error.message)) : w.res(v.result) }
  }
  return {
    send: (method, params = {}) => new Promise((res, rej) => {
      const mid = ++id
      waits.set(mid, { res, rej })
      sock.send(JSON.stringify({ id: mid, method, params }))
    })
  }
}
const waitForPage = async () => {
  for (let i = 0; i < 150; i++) {
    try {
      const list = await httpJson('/json/list')
      const target = list.find((t) => t.type === 'page')
      if (target) return await openCdp(target.webSocketDebuggerUrl)
    } catch { /* il debugger non è ancora su */ }
    await sleep(200)
  }
  throw new Error('nessuna pagina CDP: log app:\n' + appLog.slice(-1500))
}
const page = await waitForPage()
// la finestra in primo piano: i timer del renderer (il tempo che scorre sulla
// card) non vengono throttlati da Chromium in una pagina non visibile
try { await page.send('Page.bringToFront') } catch { /* già in fronte */ }
log('CDP collegato al renderer')
const pageEval = async (expr) => {
  const r = await page.send('Runtime.evaluate', {
    expression: `((async () => { ${expr} })())`,
    awaitPromise: true,
    returnByValue: true
  })
  if (r.exceptionDetails) throw new Error('eccezione nel renderer: ' + JSON.stringify(r.exceptionDetails.exception?.description ?? r.exceptionDetails).slice(0, 400))
  return r?.result?.value
}
const rpc = (callExpr) => pageEval(`return await window.sandbot.${callExpr}`)
const waitDom = async (exprTrue, timeoutMs = 30_000, step = 300) => {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    if (await pageEval(`return !!(${exprTrue})`)) return true
    if (Date.now() > deadline) return false
    await sleep(step)
  }
}
const uiSend = (text) => pageEval(`
  const ta = document.querySelector('form textarea')
  if (!ta) throw new Error('compositore non trovato')
  const set = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
  set.call(ta, ${JSON.stringify(text)})
  ta.dispatchEvent(new Event('input', { bubbles: true }))
  await new Promise((r) => setTimeout(r, 120))
  ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  return 'inviato'
`)
const setWindowWidth = async (width, height = 860) => {
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, mobile: false, deviceScaleFactor: 2 })
  await sleep(700)
}
const shot = async (name) => {
  const r = await page.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(SHOTS, name), Buffer.from(r.data, 'base64'))
  log('cattura', name)
}
const entriesOf = (agentId) => pageEval(`return await window.sandbot.getEntries(${JSON.stringify(agentId)})`)
const subagentsOf = async (parentId) => {
  const subs = await rpc(`listSubagents(${JSON.stringify(parentId)})`)
  return Array.isArray(subs) ? subs : []
}

try {
  if (!(await waitDom(`typeof window.sandbot !== 'undefined' && !!window.sandbot.saveProvider`, 30_000))) {
    throw new Error('window.sandbot non disponibile dopo 30s')
  }

  // ---- la GUIDA del primo avvio, in fretta (come le sonde di prima):
  // al passo Permessi si sceglie «Chiedimi prima» (le card della sonda)
  const click = (testid) => pageEval(`
    const el = document.querySelector('[data-testid=${JSON.stringify(testid)}]')
    if (!el) throw new Error('elemento non trovato: ' + ${JSON.stringify(testid)})
    el.click()
    return 'cliccato'
  `)
  if (await waitDom(`!!document.querySelector('[data-testid="guide-step-welcome"]')`, 20_000)) {
    for (let i = 0; i < 12 && !(await waitDom(`!!document.querySelector('form textarea')`, 2500)); i++) {
      if (await pageEval(`return !!document.querySelector('[data-testid="guide-approvals-ask"]')`)) {
        await click('guide-approvals-ask')
        await sleep(400)
      }
      const hasSkip = await pageEval(`return !!document.querySelector('[data-testid="guide-skip"]')`)
      const hasCont = await pageEval(`return !document.querySelector('[data-testid="guide-continue"]')?.disabled`)
      if (hasSkip) await click('guide-skip')
      else if (hasCont) await click('guide-continue')
      else await sleep(600)
    }
  }
  check('setup la chat si apre (guida percorsa o già fatta)', await waitDom(`!!document.querySelector('form textarea')`, 25_000))

  // ---- setup: provider finto + il bot principale ----
  log('configuro provider finto e il bot…')
  await rpc(`saveProvider(${JSON.stringify({ id: 'finto', name: 'Finto (locale)', kind: 'openai-compatible', baseUrl: `http://127.0.0.1:${providerPort}/v1`, apiKey: 'chiave-finta-di-prova', enabled: true })})`)
  const agents0 = await rpc('listAgents()')
  const bot = agents0[0]
  if (!bot) throw new Error('nessun bot (onboarding?)')
  await rpc(`updateAgent(${JSON.stringify(bot.id)}, ${JSON.stringify({ providerId: 'finto', model: 'finto' })})`)
  await setWindowWidth(1440)
  mkdirSync(SHOTS, { recursive: true })
  for (const f of readdirSync(SHOTS)) rmSync(join(SHOTS, f))

  // ---- AH7.1: modalità HOST con la RPC delle Impostazioni (box:mode-set),
  // MAI una scrittura diretta nel DB
  await rpc('boxModeSet("host")')
  check('modalità host scelta con la RPC box:mode-set', true)

  // ============ il copione parte: il padre lancia l'aiutante ============
  await uiSend('Lancia l’aiutante per i due echo di prova.')

  // l'aiutante nasce: la card «Aiutante» compare nella chat del padre
  const aiutanteCardOk = await waitDom(`!!document.querySelector('[data-testid="card-aiutante"]')`, 40_000)
  check('la card «Aiutante» compare nella chat del padre', aiutanteCardOk)

  // il figlio si ferma sulla PRIMA card (run-command #1) — lo vediamo dal
  // transcript del figlio (funziona anche sulla base)
  const firstPending = await (async () => {
    for (let i = 0; i < 60; i++) {
      const subs = await subagentsOf(bot.id)
      const open = subs.find((s) => s.status === 'queued' || s.status === 'running')
      if (open) {
        const es = await entriesOf(open.id)
        if (es.some((e) => e.kind === 'approval' && e.meta?.status === 'pending')) return open.id
      }
      await sleep(400)
    }
    return null
  })()
  check('il figlio si ferma sulla prima card (approval pending nel suo transcript)', firstPending !== null)
  const childId = firstPending

  // ---- AH7.2a: «in attesa della tua conferma» entro 2 s dalla pausa ----
  // (si campiona la card da quando la pausa ESISTE, non da prima)
  const waitingWithin2s = await (async () => {
    const deadline = Date.now() + 2000
    while (Date.now() < deadline) {
      const txt = await pageEval(`return document.querySelector('[data-testid="card-aiutante-stato"]')?.textContent ?? ''`)
      if (txt.includes('aspetta te')) return true
      await sleep(150)
    }
    return false
  })()
  const statoTxt = await pageEval(`return document.querySelector('[data-testid="card-aiutante-stato"]')?.textContent ?? ''`)
  check(`la riga del lavoro dice «aspetta te» entro 2 s`, waitingWithin2s, `testo visto: «${statoTxt.trim()}»`)
  await shot('aiutante-card-in-attesa.png')

  // ---- AH7.2b: la card del FIGLIO compare nella chat del padre ----
  // asked once: above the text field, and no second copy among the messages
  const childCardInChat = await waitDom(`[...document.querySelectorAll('button')].filter((b) => b.textContent.trim() === 'Consenti').length === 1 && !document.querySelector('[data-testid="aiutante-card-figlio"]')`, 5000)
  check('la richiesta del figlio compare nella chat del padre, una volta sola', childCardInChat)
  await shot('aiutante-card-figlio-in-chat.png')

  // ---- AH3: il tempo scorre (l'elapsed cambia entro ~1,5 s) ----
  const tempoTick = await (async () => {
    const t1 = await pageEval(`return document.querySelector('[data-testid="aiutante-tempo"]')?.textContent ?? 'NULL'`)
    await sleep(1300)
    const t2 = await pageEval(`return document.querySelector('[data-testid="aiutante-tempo"]')?.textContent ?? 'NULL'`)
    await sleep(1300)
    const t3 = await pageEval(`return document.querySelector('[data-testid="aiutante-tempo"]')?.textContent ?? 'NULL'`)
    log('TEMPO t1=', JSON.stringify(t1), 't2=', JSON.stringify(t2), 't3=', JSON.stringify(t3))
    return t1.trim() !== '' && (t1.trim() !== t2.trim() || t2.trim() !== t3.trim())
  })()
  check('il tempo trascorso sulla card scorre', tempoTick)

  // ---- AH7.2c: il clic su «Consenti» NELLA CHAT DEL PADRE fa ripartire il
  // figlio → la SECONDA card (run-command #2) arriva
  const clickConsentiInChat = await pageEval(`
    // the request is decided above the text field of the chat
    const btn = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Consenti' && !b.disabled)
    if (!btn) return 'bottone Consenti assente'
    btn.click()
    return 'consentito'
  `)
  const secondPending = await (async () => {
    for (let i = 0; i < 50; i++) {
      const es = await entriesOf(childId)
      const pend = es.filter((e) => e.kind === 'approval' && e.meta?.status === 'pending')
      if (pend.length > 0 && es.some((e) => e.kind === 'tool-result' && String(e.content).includes('aiutanti-primo'))) return true
      await sleep(300)
    }
    return false
  })()
  check('il clic su «Consenti» nella chat del padre sblocca il figlio (seconda card)', clickConsentiInChat === 'consentito' && secondPending, `clic: ${clickConsentiInChat}`)

  // ---- AH7.2d: la SECONDA richiesta si raggiunge dalla colonna: la riga del
  // lavoro porta dentro il lavoro, e il suo stato porta alla richiesta
  const openPanel = await pageEval(`
    const row = document.querySelector('[data-testid="card-aiutante"] button')
    if (!row) return 'riga assente'
    row.click()
    return 'aperto'
  `)
  const inside = await waitDom(`!!document.querySelector('[data-testid="bot-job-inside"]') && document.querySelector('[data-testid="bot-job-status"] button')?.textContent.trim() === 'Rivedi'`, 8000)
  await shot('aiutante-dentro-il-lavoro.png')
  const secondId = (await entriesOf(childId)).findLast((e) => e.kind === 'approval' && e.meta?.status === 'pending')?.meta.approvalId
  await pageEval(`document.querySelector('[data-testid="bot-job-status"] button')?.click(); return true`)
  const reached = await waitDom(`document.querySelector('[data-testid="approvals-center-card"]')?.dataset.approvalId === ${JSON.stringify(secondId)}`, 8000)
  await shot('aiutante-seconda-richiesta.png')
  await rpc(`resolveApproval(${JSON.stringify(childId)}, ${JSON.stringify(secondId)}, 'allow', 'once', 'chat')`)
  check('dentro il lavoro lo stato porta alla sua seconda richiesta', openPanel === 'aperto' && inside && reached, `riga: ${openPanel}, dentro: ${inside}, richiesta: ${reached}`)

  // ---- il figlio finisce: wake_parent → done ----
  const childDone = await (async () => {
    for (let i = 0; i < 60; i++) {
      const subs = await subagentsOf(bot.id)
      const me = subs.find((s) => s.id === childId)
      if (me && me.status === 'done') return true
      if (me && ['failed', 'stopped', 'expired', 'stopped-loop'].includes(me.status)) return me.status
      await sleep(400)
    }
    return false
  })()
  check('il figlio finisce done (dopo entrambe le approvazioni)', childDone === true, `esito: ${childDone}`)

  // ---- finito il lavoro, la sua riga al centro lo dice ----
  check('la riga del lavoro dice «finito»', await waitDom(`(document.querySelector('[data-testid="card-aiutante-stato"]')?.textContent ?? '').includes('finito')`, 8000))

  // ---- il padre chiude il cerchio (risveglio SUBAGENTS_DONE) ----
  const parentFinal = await (async () => {
    for (let i = 0; i < 50; i++) {
      const es = await entriesOf(bot.id)
      if (es.some((e) => e.kind === 'send-message' && String(e.content).includes('L’aiutante ha finito'))) return true
      await sleep(400)
    }
    return false
  })()
  check('il padre riferisce la consegna dell’aiutante', parentFinal)

  // ============ ciò che scrivi al lavoro prende il posto del permesso ============
  pushTool(parentSteps, 'spawn_subagent', {
    title: 'Secondo giro di prova',
    brief: 'Obiettivo: scrivere una riga nella cartella temporanea della sonda e riferire. Confini: non usare la rete, non toccare file fuori dalla cartella temporanea, nessun altro comando oltre a quello richiesto. Se la persona scrive qualcosa, vale quello che scrive. Risultato: una riga con ciò che è stato fatto davvero.'
  })
  childSteps.length = 0 // a job that delivered has no more words to say
  pushText(parentSteps, 'Ho affidato il secondo giro.')
  pushText(parentSteps, 'Il secondo giro è chiuso senza comandi.')
  pushTool(childSteps, 'run-command', { command: ECHO1, workingDirectory: TMP, outside: true })
  pushTool(childSteps, 'wake_parent', { status: 'done', summary: 'Nessun comando eseguito, come chiesto.', closing: 'Non ho eseguito comandi.' })
  await rpc(`sendMessage(${JSON.stringify(bot.id)}, 'Fai il secondo giro.')`)
  const second = await (async () => {
    for (let i = 0; i < 60; i++) {
      const open = (await subagentsOf(bot.id)).find((x) => x.id !== childId && x.status === 'running')
      const ask = open && (await entriesOf(open.id)).find((e) => e.kind === 'approval' && e.meta?.status === 'pending')
      if (ask) return { id: open.id, approval: ask.id }
      await sleep(400)
    }
    return null
  })()
  await page.send('Page.reload')
  await sleep(1500)
  await waitDom(`document.querySelectorAll('[data-testid="card-aiutante"] button').length === 2`, 20_000)
  await pageEval(`[...document.querySelectorAll('[data-testid="card-aiutante"] button')].at(-1)?.click(); return true`)
  const field = await waitDom(`!!document.querySelector('textarea[data-testid="bot-job-reply"], input[data-testid="bot-job-reply"], [data-testid="bot-job-reply"]')`, 8000)
  await shot('aiutante-permesso-aperto.png')
  await pageEval(`
    const at = document.querySelector('[data-testid="bot-job-reply"]')
    const box = at?.matches('textarea,input') ? at : at?.querySelector('textarea,input')
    if (!box) return false
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), 'value').set.call(box, 'Lascia stare il comando e chiudi.')
    box.dispatchEvent(new Event('input', { bubbles: true }))
    await new Promise((r) => setTimeout(r, 150))
    document.querySelector('[data-testid="bot-job-reply-send"]')?.click()
    return true
  `)
  const closed = second && await (async () => {
    for (let i = 0; i < 60; i++) {
      const me = (await subagentsOf(bot.id)).find((x) => x.id === second.id)
      if (me && !['queued', 'running'].includes(me.status)) return me.status
      await sleep(400)
    }
    return 'ancora aperto'
  })()
  await sleep(3000)
  const inJob = second ? await entriesOf(second.id) : []
  const ran = inJob.some((e) => e.kind === 'tool-result' && String(e.content).includes('aiutanti-primo'))
  const delivered = (await entriesOf(bot.id)).filter((e) => e.kind === 'send-message' && String(e.content).includes('Il secondo giro è chiuso')).length
  check('il lavoro chiede il permesso e nella colonna si può scrivergli', second !== null && field)
  check('il permesso è sostituito dalle tue parole, non dato', inJob.find((e) => e.id === second?.approval)?.meta?.status === 'superseded' && !ran, `stato: ${inJob.find((e) => e.id === second?.approval)?.meta?.status}, comando eseguito: ${ran}`)
  check('il lavoro legge le tue parole e finisce', closed === 'done' && inJob.some((e) => e.role === 'user' && String(e.content).includes('Lascia stare il comando')), `esito: ${closed}`)
  check('il risultato arriva al centro una volta sola', delivered === 1, `volte: ${delivered}`)
  const inPanel = await pageEval(`return document.querySelector('[data-testid="bot-job-inside"]')?.innerText ?? ''`)
  check('il comando a cui hai rinunciato è «Interrotto», non un errore', inPanel.includes('Interrotto') && !inPanel.includes('Non riuscito'), inPanel.replace(/\\s+/g, ' ').slice(0, 200))
  await shot('aiutante-parole-al-posto-del-permesso.png')

  // ---- AH7.2f: nel log del daemon NESSUN «non in attesa» ----
  const dlog = daemonLogText()
  const stale = dlog.split('\n').filter((l) => l.includes('non in attesa'))
  check('nessun «non in attesa» nel log del daemon', stale.length === 0, stale.length ? `righe: ${stale.length} (prime 3: ${stale.slice(0, 3).join(' | ')})` : '')

  log(`richieste al modello: ${chatRequests.length}`)
} catch (e) {
  check('la sonda completa il giro senza errori', false, String(e?.message ?? e))
} finally {
  await stopAppAndWait()
  await stopDaemon()
  providerServer.close()
  await sleep(300)
  rmSync(TMP, { recursive: true, force: true })
}

const tot = checks.length
const ok = tot - failures
console.log(`\n[sonda] ${ok}/${tot} check verdi`)
if (failures > 0) {
  console.log('[sonda] FAIL')
  process.exit(1)
}
console.log('[sonda] OK')
