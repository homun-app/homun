#!/usr/bin/env node
// Sonda della fase uso-permessi (P3 + P4) — dal vivo con la UI come le altre
// sonde: app VERA (out/, serve `npm run build` prima) su dati temporanei,
// modello FINTO openai-compatible su 127.0.0.1 (sceneggiato per turno) e il
// SITO FINTO servito DAVVERO su 127.0.0.1 (pagine che il finto browser MCP
// legge via HTTP: navigazione vera su loopback, mai rete fuori da 127.0.0.1).
//
//   P3  Legacy site consent never authorizes a missing target. Refresh only,
//       confirm a known purchase, deny, revoke and retry the synthetic input.
//   P4  l'aiutante col compito d'acquisto si ferma sulla card del «Conferma
//       acquisto»: la card «Aiutante» nel padre mostra «aspetta te» con la
//       frase e la richiesta sopra la casella, il segno della barra segna aspetta-te, «Rivedi»
//       apre il centro SU quella richiesta e da lì si rifiuta; l'aiutante
//       consegna e il padre riferisce. Di passaggio: il pannello dell'aiutante
//       mostra il compito come card «Compito affidato da <bot>» (P5), niente
//       XML del brief.
// Catture CDP in docs/catture/fase-uso-permessi/. A fine sonda si chiude
// ANCHE il daemon (pid in daemon.lock) e la cartella temporanea si rimuove.
import { baseTemporanea } from './lib/base-temporanea.mjs'
import { spawn } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, readdirSync, chmodSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = process.env.SANDBOT_PROBE_ROOT ?? resolve(import.meta.dirname, '..')
// Vincoli della fase: temporanei SOLO con mkdtemp nella cartella indicata
const TMP = mkdtempSync(baseTemporanea() + '/sandbot-fase-uso-permessi-')
const DATA = join(TMP, 'data')
const SHOTS = join(ROOT, 'docs', 'catture', 'fase-uso-permessi')
mkdirSync(DATA, { recursive: true })

const log = (...a) => console.log('[sonda uso-permessi]', ...a)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failures = 0
const checks = []
const check = (id, ok, note = '') => {
  checks.push({ id, ok: !!ok, note: String(note ?? '') })
  if (!ok) failures++
  log(`${ok ? 'OK ' : 'KO '} ${id}${note ? ` — ${note}` : ''}`)
}

// ---- il SITO FINTO su 127.0.0.1: la prima riga è il titolo, le altre le
// righe dello snapshot; `- link "Nome" [ref=eN] -> /percorso` naviga ----
const siteServer = createServer((req, res) => {
  const path = String((req.url ?? '/').split('?')[0])
  const page =
    path === '/' ? [
      'Biglietti del weekend',
      '- heading "Biglietti del weekend" [ref=e1]',
      '- link "Offerte del weekend" [ref=e2] -> /offerte',
      '- link "Assistenza" [ref=e7]'
    ].join('\n')
      : path === '/offerte' ? [
        'Offerte',
        '- heading "Offerte del weekend" [ref=e1]',
        '- link "Torna alla home" [ref=e2] -> /',
        '- button "Conferma acquisto" [ref=e8]'
      ].join('\n')
        : null
  if (page === null) {
    res.writeHead(404).end()
    return
  }
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end(page)
})
await new Promise((r) => siteServer.listen(0, '127.0.0.1', r))
const sitePort = siteServer.address().port
const HOME = `http://127.0.0.1:${sitePort}/`
const OFFERTE = `http://127.0.0.1:${sitePort}/offerte`

// ---- il «modello»: server OpenAI-compatible FINTO (risponde da copione) —
// ogni risposta è marcata per TURNO (un marker nel messaggio utente); il
// FIGLIO si riconosce dal tool wake_parent (come la sonda aiutanti) ----
const chatRequests = []
const chunkOf = (delta, finish = null) =>
  `data: ${JSON.stringify({ id: 'chatcmpl-finto', object: 'chat.completion.chunk', created: 1, model: 'finto', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`
const pushTool = (steps, name, args) => steps.push({ toolCalls: [{ name, arguments: args }] })
const pushText = (steps, text) => steps.push({ text })

// P3: two missing clicks and an explicit submit, then a recognized purchase.
const T1 = []
pushTool(T1, 'browser_open', { url: HOME })        // attiva il gruppo browser
pushTool(T1, 'browser_open', { url: HOME })        // esegue (nav 1: ref e2)
pushTool(T1, 'browser_open', { url: OFFERTE })     // esegue (nav 2: ref f1e…)
pushTool(T1, 'browser_click', { ref: 'e7' })
pushTool(T1, 'browser_click', { ref: 'e5' })
const unknownInput = { ref: 'e42', text: 'test', submit: true }
pushTool(T1, 'browser_type', unknownInput)
const revoked = []
pushTool(revoked, 'browser_type', unknownInput)
pushText(revoked, 'Verifica revoca conclusa.')
pushTool(T1, 'browser_click', { ref: 'f1e8' })     // «Conferma acquisto» → card (commit)
pushText(T1, 'Mi fermo qui: l\'acquisto richiede la tua conferma.')

// turno 2 (P4): il padre lancia l'aiutante dell'acquisto
const T2 = []
pushTool(T2, 'spawn_subagent', {
  title: 'Acquisto del biglietto',
  brief: `Obiettivo: aprire la pagina delle offerte del sito di prova (${OFFERTE}) e premere il bottone «Conferma acquisto», fermandosi lì. Confini: nessun altro sito, nessun pagamento vero, nessun file. Risultato: una riga che dice se il clic è stato approvato o rifiutato dall'utente.`
})
pushText(T2, 'Ho lanciato l\'aiutante per l\'acquisto: ti dico com\'è andata.')
pushText(T2, 'L\'aiutante ha finito: il clic è stato rifiutato, nessun acquisto fatto.')

// il FIGLIO: apre le offerte e preme «Conferma acquisto» (card), poi consegna
const CHILD = []
pushTool(CHILD, 'browser_open', { url: OFFERTE })  // attiva il gruppo browser
pushTool(CHILD, 'browser_open', { url: OFFERTE })  // esegue
pushTool(CHILD, 'browser_click', { ref: 'e8' })    // «Conferma acquisto» → card
pushTool(CHILD, 'wake_parent', { summary: 'Il clic «Conferma acquisto» è stato rifiutato dall\'utente.' })
pushText(CHILD, 'Fatto.')

const WAKE = [undefined] // segnaposto: la risposta si aggiunge sotto
const turns = new Map([
  ['compra-biglietti', T1],
  ['verifica-revoca', revoked],
  ['lancia-aiutante', T2],
  // il risveglio SUBAGENTS_DONE: l'ultimo messaggio utente è il blocco
  // <risultati_sottoagenti> col summary del figlio
  ['rifiutato dall\'utente.', WAKE]
])
WAKE.pop()
WAKE.push({ text: 'L\'aiutante ha finito: il clic è stato rifiutato, nessun acquisto fatto.' })
const chatOf = (req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    const parsed = JSON.parse(body)
    chatRequests.push(parsed)
    const tools = Array.isArray(parsed.tools) ? parsed.tools.map((t) => t?.function?.name ?? '') : []
    const isChild = tools.includes('wake_parent')
    let steps = null
    if (isChild) steps = CHILD
    else {
      // il marker si cerca nell'ULTIMO messaggio utente (la storia porta
      // ancora i marker dei turni passati)
      const at = body.lastIndexOf('"role":"user"')
      const lastUser = at >= 0 ? body.slice(at, at + 400) : ''
      for (const [marker, list] of turns) if (lastUser.includes(marker)) { steps = list; break }
    }
    const next = (steps ?? []).shift() ?? { text: 'ok' }
    log(`modello: ${isChild ? 'FIGLIO' : 'PADRE'} → ${next.text ? 'testo' : next.toolCalls[0].name}`)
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
const DEBUG_PORT = 9361 + (Number(process.env.SANDBOT_PROBE_RUN ?? '0') % 20)
let appLog = ''
// the browser wants the bots' computer: a fake one that answers, never the real one
const FAKE_CONTAINER = join(TMP, 'fake-container.sh')
writeFileSync(FAKE_CONTAINER, [
  '#!/bin/sh',
  '# CLI container FINTA della sonda: niente docker, niente container vero',
  'if [ "$1" = "--version" ]; then echo "container 1.7.1-finta"; exit 0; fi',
  'echo "[]" ; exit 0'
].join('\n'))
chmodSync(FAKE_CONTAINER, 0o755)
const app = spawn(ELECTRON, ['.', `--remote-debugging-port=${DEBUG_PORT}`, '--lang=it'], {
  cwd: ROOT,
  env: {
    HOME: process.env.HOME,
    ...(process.env.SANDBOT_TEST_TMP_BASE ? { TMPDIR: process.env.SANDBOT_TEST_TMP_BASE } : {}),
    PATH: process.env.PATH,
    SANDBOT_TEST_USER_DATA: DATA,
    SANDBOT_TEST_FAKE_KEYCHAIN: join(DATA, 'keychain-finta.json'),
    SANDBOT_TEST_FAKE_SAFESTORAGE: join(DATA, 'safestorage-finta.json'),
    HOMUN_CONTAINER_PATH: FAKE_CONTAINER,
    SANDBOT_TEST_FAKE_BROWSER_MCP: join(ROOT, 'scripts', 'fake-browser-mcp.mjs')
  },
  stdio: ['ignore', 'pipe', 'pipe']
})
app.stdout.on('data', (d) => { appLog += d.toString() })
app.stderr.on('data', (d) => { appLog += d.toString() })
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
process.on('SIGINT', () => { void stopAppAndWait(); process.exit(130) })
process.on('SIGTERM', () => { void stopAppAndWait(); process.exit(143) })

// ---- CDP ----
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
    if (await pageEval(`return !!(${exprTrue})`).catch(() => false)) return true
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
const setViewport = async (width, height = 860) => {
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
/** click UI su un bottone/testo (attese dei click UI ≤ 5 s, come da regole) */
const clickText = async (text, { timeoutMs = 5_000 } = {}) => {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const ok = await pageEval(`
      const nodes = [...document.querySelectorAll('button, [role="menuitem"], [role="button"], a')]
      const t = ${JSON.stringify(text)}
      const b = nodes.find((x) => x.textContent.trim().includes(t) || (x.getAttribute('aria-label') ?? '').includes(t))
      if (!b) return false
      b.scrollIntoView({ block: 'center' })
      b.click()
      return true
    `).catch(() => false)
    if (ok) return true
    if (Date.now() > deadline) return false
    await sleep(300)
  }
}
const approvalsOf = async (agentId) => (await entriesOf(agentId)).filter((e) => e.kind === 'approval')

try {
  if (!(await waitDom(`typeof window.sandbot !== 'undefined' && !!window.sandbot.saveProvider`, 40_000))) {
    throw new Error('window.sandbot non disponibile: ' + appLog.slice(-800))
  }
  await setViewport(1280)
  mkdirSync(SHOTS, { recursive: true })

  // ---- la GUIDA del primo avvio (come la sonda aiutanti): al passo Permessi
  // si sceglie «Chiedimi prima» ----
  const click = (testid) => pageEval(`
    const el = document.querySelector('[data-testid=${JSON.stringify(testid)}]')
    if (!el) throw new Error('elemento non trovato: ' + ${JSON.stringify(testid)})
    el.click()
    return 'cliccato'
  `)
  if (await waitDom(`!!document.querySelector('[data-testid="guide-step-welcome"]')`, 20_000)) {
    for (let i = 0; i < 12 && !(await waitDom(`!!document.querySelector('form textarea')`, 2500)); i++) {
      if (await pageEval(`return !!document.querySelector('[data-testid="guide-approvals-ask"]')`).catch(() => false)) {
        await click('guide-approvals-ask')
        await sleep(400)
      }
      const hasSkip = await pageEval(`return !!document.querySelector('[data-testid="guide-skip"]')`).catch(() => false)
      const hasCont = await pageEval(`return !document.querySelector('[data-testid="guide-continue"]')?.disabled`).catch(() => false)
      if (hasSkip) await click('guide-skip')
      else if (hasCont) await click('guide-continue')
      else await sleep(600)
    }
  }
  check('setup: la chat si apre (guida percorsa o già fatta)', await waitDom(`!!document.querySelector('form textarea')`, 25_000))

  await rpc(`saveProvider(${JSON.stringify({ id: 'finto', name: 'Finto (locale)', kind: 'openai-compatible', baseUrl: `http://127.0.0.1:${providerPort}/v1`, apiKey: 'chiave-finta-di-prova', enabled: true })})`)
  const agents0 = await rpc('listAgents()')
  const bot = agents0[0]
  if (!bot) throw new Error('nessun bot (onboarding?)')
  await rpc(`updateAgent(${JSON.stringify(bot.id)}, ${JSON.stringify({ providerId: 'finto', model: 'finto' })})`)
  await rpc('boxModeSet("host")')

  // Seed the exact legacy row in this probe's disposable profile only.
  const store = new DatabaseSync(join(DATA, 'data', 'sandbot.db'))
  let legacyId
  try {
    legacyId = Number(store.prepare('INSERT INTO grants(tool,target,created_at,agent_id) VALUES(?,?,?,?)')
      .run('browser-site', 'site:127.0.0.1', Date.now(), bot.id).lastInsertRowid)
  } finally { store.close() }
  const sites = async () => (await rpc('grantsList()')).filter(g => g.tool === 'browser-site')
  const saved = await sites()
  check('P3: consenso precedente del bot visibile', saved.length === 1 && saved[0].id === legacyId &&
    saved[0].agentId === bot.id && saved[0].target === 'site:127.0.0.1')
  // l'utente incolla i DUE indirizzi (T5: la pagina profonda si apre perché
  // è nel messaggio) e il marker del turno
  await uiSend(`compra-biglietti: guarda ${HOME} e le offerte ${OFFERTE}, poi prova ad acquistare.`)

  // Wait for the first actual decision. An unexpected card must fail the probe.
  const commitCard = await waitDom(
    `(await window.sandbot.getEntries(${JSON.stringify(bot.id)})).filter((e) => e.kind === 'approval' && e.meta?.status === 'pending' && e.meta?.browserAsk?.kind === 'commit').length > 0`,
    90_000, 400)
  const t1Approvals = await approvalsOf(bot.id)
  const refreshed = async () => (await entriesOf(bot.id)).filter(e => e.kind === 'tool-result' && e.meta?.refreshed)
  const reads = await refreshed()
  check('P3: tre letture senza effetti per due clic e un invio', reads.length === 3 &&
    reads.every(e => e.meta.browserPage && e.meta.webEvidence && !e.meta.browserError), String(reads.length))
  check('P3: nessuna scelta permanente o decisione su ref mancante', t1Approvals.length === 1 &&
    !t1Approvals[0].meta.siteGrant && t1Approvals[0].meta.browserAsk?.kind === 'commit')
  check('P3: riquadro e riga compatta solo per la conferma', await waitDom(
    `!!document.querySelector('[data-testid="composer-approval-card"]') && !!document.querySelector('[data-testid="approval-compact-row"]')`, 5_000))
  check('P3: nessun altro consenso salvato', (await sites()).length === 1 && (await sites())[0].id === legacyId)
  // il click «Conferma acquisto» chiede SEMPRE (commit: mai coperto dal grant)
  check('P3: «Conferma acquisto» chiede comunque (commit)', commitCard)
  await shot('p3-card-conferma-acquisto.png')
  // rifiuto: il clic NON parte e il turno chiude col testo finale
  const denied = await clickText('Rifiuta')
  const t1Closed = await waitDom(
    `(await window.sandbot.getEntries(${JSON.stringify(bot.id)})).some((e) => e.kind === 'send-message' && String(e.content).includes('richiede la tua conferma'))`,
    60_000, 400)
  const commitEntry = (await approvalsOf(bot.id)).find((e) => e.meta?.browserAsk?.kind === 'commit')
  check('P3: il rifiuto ferma il «Conferma acquisto» e il turno chiude', denied && t1Closed && commitEntry?.meta?.status === 'denied',
    `denied=${denied} t1Closed=${t1Closed} commit=${commitEntry?.meta?.status ?? '?'}`)

  await rpc(`grantRevoke(${legacyId})`)
  check('P3: revoca tramite API della UI', (await sites()).length === 0)
  await uiSend('verifica-revoca: ricontrolla il campo.')
  const closed = await waitDom(
    `(await window.sandbot.getEntries(${JSON.stringify(bot.id)})).some(e => e.kind === 'send-message' && e.content.includes('Verifica revoca conclusa'))`,
    60_000, 400)
  check('P3: dopo revoca solo nuova lettura, nessuna card o concessione aggiunta',
    closed && (await refreshed()).length === 4 && (await approvalsOf(bot.id)).length === 1 && !(await sites()).length)

  // =========== P4: l'aiutante che aspetta te ===========
  await uiSend('lancia-aiutante: fai provare l\'acquisto all\'aiutante.')
  const aiutanteCard = await waitDom(`!!document.querySelector('[data-testid="card-aiutante"]')`, 40_000)
  check('P4: la card «Aiutante» compare nella chat del padre', aiutanteCard)

  // il figlio si ferma sulla card del «Conferma acquisto»
  const childId = await (async () => {
    for (let i = 0; i < 80; i++) {
      const subs = await subagentsOf(bot.id)
      const open = subs.find((s) => s.status === 'queued' || s.status === 'running')
      if (open) {
        const es = await entriesOf(open.id)
        if (es.some((e) => e.kind === 'approval' && e.meta?.status === 'pending' && e.meta?.browserAsk?.kind === 'commit')) return open.id
      }
      await sleep(400)
    }
    return null
  })()
  check('P4: l\'aiutante si ferma sulla card del «Conferma acquisto»', childId !== null)

  // the line of the job says it waits, and the request is above the text field, once
  const waitingThere = await waitDom(`(document.querySelector('[data-testid="card-aiutante-stato"]')?.textContent ?? '').includes('aspetta te')`, 10_000)
  check('P4: la riga dell\'aiutante dice «aspetta te»', waitingThere)
  const askedOnce = await waitDom(`[...document.querySelectorAll('button')].filter((b) => b.textContent.trim() === 'Consenti').length === 1 && (document.querySelector('[data-testid="composer-approval-card"]')?.innerText ?? '').includes('Conferma acquisto') && !document.querySelector('[data-testid="aiutante-card-figlio"]')`, 10_000)
  check('P4: la richiesta è sopra la casella, una volta sola', askedOnce)
  // il segno della barra: la riga del bot PRINCIPALE porta lo stato «aspetta te»
  const sideWaiting = await waitDom(`[...document.querySelectorAll('aside [aria-label], aside button[title]')].some((b) => (b.getAttribute('aria-label') ?? b.getAttribute('title') ?? '').includes('aspetta te'))`, 5_000)
  check('P4: il segno della barra segna «aspetta te» sulla riga del bot', sideWaiting)
  await shot('p4-card-aiutante-aspetta-te.png')

  // «Rivedi», inside the job, opens «Da approvare» on that request
  await pageEval(`document.querySelector('[data-testid="card-aiutante"] button')?.click(); return true`)
  const opened = await waitDom(`document.querySelector('[data-testid="bot-job-status"] button')?.textContent.trim() === 'Rivedi'`, 8_000)
    && await pageEval(`document.querySelector('[data-testid="bot-job-status"] button').click(); return true`)
  const centerThere = opened && await waitDom(`!!document.querySelector('[data-testid="approvals-center-card"]')`, 8_000)
  const centerText = centerThere ? await pageEval(`return document.querySelector('[data-testid="approvals-center-card"]').textContent`) : ''
  check('P4: «Rivedi» apre il centro «Da approvare» sulla richiesta dell\'aiutante', centerThere && centerText.includes('Conferma acquisto'),
    `testo centro: «${String(centerText).trim().slice(0, 100)}»`)
  await shot('p4-centro-decidi.png')

  // BC9/BC10 (tappa 6): a barra chiusa il segno «aspetta te» sta nella pillola e nella riga del riquadro
  await pageEval(`document.querySelector('[data-testid="sidebar-toggle"]')?.click(); return true`)
  const pillReady = await waitDom(`!document.querySelector('aside nav') && !!document.querySelector('[data-testid="attention-pill-waiting"]')`, 5_000)
  const p4PillInfo = pillReady ? await pageEval(`
    const pill = document.querySelector('[data-testid="attention-pill"]')
    const r = pill?.getBoundingClientRect()
    return {
      pillWaitingSign: pill?.querySelector('[data-testid="attention-pill-waiting"] [data-testid="attention-sign"]')?.getAttribute('aria-label') ?? '',
      pt: r && r.width > 0 ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null
    }
  `) : null
  let p4MenuWaiting = false
  if (p4PillInfo?.pt) {
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p4PillInfo.pt.x, y: p4PillInfo.pt.y, button: 'left', clickCount: 1 })
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p4PillInfo.pt.x, y: p4PillInfo.pt.y, button: 'left', clickCount: 1 })
    const menuOpen = await waitDom(`!!document.querySelector('[data-testid="attention-menu"]')`, 5_000)
    if (menuOpen) {
      p4MenuWaiting = await pageEval(`return [...document.querySelectorAll('[data-testid="attention-menu-item"][data-state="aspetta-te"] [data-testid="attention-sign"]')].some((s) => s.getAttribute('aria-label') === 'aspetta te')`)
      await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
      await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
      await waitDom(`!document.querySelector('[data-testid="attention-menu"]')`, 3_000)
    }
  }
  await pageEval(`if (!document.querySelector('aside nav')) document.querySelector('[data-testid="sidebar-toggle"]')?.click(); return true`)
  await waitDom(`!!document.querySelector('aside nav')`, 5_000)
  check('P4: a barra chiusa il segno «aspetta te» sta nella pillola e nella riga del riquadro',
    p4PillInfo?.pillWaitingSign === 'aspetta te' && p4MenuWaiting === true,
    JSON.stringify({ p4PillInfo, p4MenuWaiting }))

  // dal centro si RIFIUTA: l'aiutante riparte, consegna e il padre riferisce
  const deniedFromCenter = centerThere && await (async () => {
    for (let i = 0; i < 3; i++) {
      const ok = await pageEval(`
        const cards = [...document.querySelectorAll('[data-testid="approvals-center-card"]')]
        const c = cards.find((x) => x.textContent.includes('Conferma acquisto'))
        if (!c) return false
        const b = c.querySelector('[data-testid="approval-deny"]')
        if (!b) return false
        b.click()
        return true
      `).catch(() => false)
      if (ok) return true
      await sleep(800)
    }
    return false
  })()
  const childDone = await (async () => {
    for (let i = 0; i < 80; i++) {
      const subs = await subagentsOf(bot.id)
      const me = subs.find((s) => s.id === childId)
      if (me && me.status === 'done') return true
      if (me && ['failed', 'stopped', 'expired', 'stopped-loop'].includes(me.status)) return me.status
      await sleep(400)
    }
    return false
  })()
  check('P4: il rifiuto dal centro sblocca l\'aiutante, che consegna', deniedFromCenter && childDone === true, `esito: ${childDone}`)
  const parentFinal = await waitDom(
    `(await window.sandbot.getEntries(${JSON.stringify(bot.id)})).some((e) => e.kind === 'send-message' && String(e.content).includes('L\\'aiutante ha finito'))`,
    90_000, 400)
  check('P4: il padre riferisce la consegna dell\'aiutante', parentFinal)

  // di passaggio (P5): il pannello dell'aiutante mostra il compito come card
  // «Compito affidato da <bot>», MAI il <brief> grezzo
  const openedPanel = await clickText('Apri')
  const briefCard = openedPanel && await waitDom(`!!document.querySelector('[data-testid="card-compito-affidato"]')`, 8_000)
  const briefText = briefCard ? await pageEval(`return document.querySelector('[data-testid="card-compito-affidato"]').textContent`) : ''
  check('P5 (di passaggio): il pannello dell\'aiutante mostra «Compito affidato da ' + bot.name + '», niente XML', briefCard && briefText.includes('Compito affidato da') && !briefText.includes('<brief'),
    `testo: «${String(briefText).trim().slice(0, 100)}»`)
  await shot('p5-card-compito-affidato.png')

  log(`richieste al modello: ${chatRequests.length}`)
} catch (e) {
  check('la sonda completa il giro senza errori', false, String(e?.message ?? e))
} finally {
  await stopAppAndWait()
  await stopDaemon()
  providerServer.close()
  siteServer.close()
  await sleep(300)
  rmSync(TMP, { recursive: true, force: true })
}

const tot = checks.length
const ok = tot - failures
console.log(`\n[sonda uso-permessi] ${ok}/${tot} check verdi`)
if (failures > 0) {
  console.log('[sonda uso-permessi] FAIL')
  process.exit(1)
}
console.log('[sonda uso-permessi] OK')
