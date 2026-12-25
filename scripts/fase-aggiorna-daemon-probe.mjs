#!/usr/bin/env node
// Sonda AD3 (fase aggiorna-daemon): prova VERA sull'app impacchettata
// (dist-installers/mac-arm64/Homun.app, da `npm run release:local`) con HOME e
// dati TEMPORANEI (SANDBOT_TEST_USER_DATA in una mkdtemp della base temporanea:
// mai /Applications/Homun.app, mai i dati di Fabio, nessuna rete fuori da
// 127.0.0.1, nessun feed, nessuno Squirrel vero).
//
// Percorso:
//   1. avvia l'app impacchettata (UI + daemon reale --homun-daemon);
//   2. attende daemon-connected nel main.log della temporanea e verifica che
//      il processo --homun-daemon della cartella di prova sia vivo;
//   3. clicca via CDP il bottone della finestra di prova
//      (SANDBOT_TEST_UPDATE_NOTES + SANDBOT_TEST_UPDATE_INSTALL=1): inietta
//      quitAndInstall finto (app.quit()) con injectUpdaterForTests e avvia il
//      percorso vero installAfterDaemonStopped();
//   4. attende l'uscita della UI, aspetta > RECONNECT_DELAY_MS (3 s) e
//      verifica con pgrep e ps eww che NESSUN --homun-daemon della cartella di
//      prova sia rimasto vivo;
//   5. verifica nel main.log le righe update-install-start,
//      update-daemon-stopped (ok=true, ms=…), update-quit, before-quit, quit e
//      NESSUN daemon-connect-start né boot mode=daemon dopo update-install-start.
import { spawn, spawnSync } from 'node:child_process'
import { createServer as createNetServer } from 'node:net'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { baseTemporanea } from './lib/base-temporanea.mjs'
import { findProbeDaemons, stopProbeDaemons } from './lib/probe-daemons.mjs'

const ROOT = resolve(import.meta.dirname, '..')
const APP = join(ROOT, 'dist-installers', 'mac-arm64', 'Homun.app')
const EXE = join(APP, 'Contents', 'MacOS', 'Homun')
if (!existsSync(EXE)) {
  console.error(`[sonda aggiorna-daemon] manca l'app impacchettata: ${EXE} (lancia prima npm run release:local)`)
  process.exit(1)
}

const DATA = mkdtempSync(join(baseTemporanea(), 'sandbot-fase-aggiorna-daemon-'))
const DIR_TAG = basename(DATA)
const FAKE_HOME = join(DATA, 'home')
const NOTES_FILE = join(DATA, 'notes.html')
const FAKE_CONTAINER = join(DATA, 'fake-container.sh')
mkdirSync(FAKE_HOME, { recursive: true })
writeFileSync(NOTES_FILE, '<p>Aggiornamento di prova AD3 (senza feed)</p>\n')
writeFileSync(FAKE_CONTAINER, [
  '#!/bin/sh',
  'if [ "$1" = "--version" ]; then echo "container 1.7.1-finta"; exit 0; fi',
  'echo "[]" ; exit 0'
].join('\n'))
chmodSync(FAKE_CONTAINER, 0o755)

const log = (...a) => console.log('[sonda aggiorna-daemon]', ...a)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failures = 0
const checks = []
const check = (name, ok, detail = '') => {
  checks.push({ name, ok: !!ok, detail: String(detail ?? '') })
  if (!ok) failures++
  log(`${ok ? 'OK ' : 'KO '} ${name}${detail ? ` — ${detail}` : ''}`)
}

const pidAlive = (pid) => {
  try { process.kill(pid, 0); return true } catch { return false }
}

const freePort = () => new Promise((res, rej) => {
  const s = createNetServer()
  s.once('error', rej)
  s.listen(0, '127.0.0.1', () => {
    const port = s.address().port
    s.close(() => res(port))
  })
})

const readMainLog = () => {
  try { return readFileSync(join(DATA, 'Logs', 'main.log'), 'utf8') } catch { return '' }
}

async function openCdp(url) {
  const sock = new WebSocket(url)
  await new Promise((res, rej) => { sock.onopen = res; sock.onerror = rej })
  let id = 0
  const waits = new Map()
  sock.onmessage = (m) => {
    const v = JSON.parse(m.data)
    if (v.id && waits.has(v.id)) {
      const w = waits.get(v.id)
      waits.delete(v.id)
      v.error ? w.rej(new Error(v.error.message)) : w.res(v.result)
    }
  }
  return {
    send: (method, params = {}) => new Promise((res, rej) => {
      const mid = ++id
      waits.set(mid, { res, rej })
      sock.send(JSON.stringify({ id: mid, method, params }))
    }),
    close: () => { try { sock.close() } catch { /* già chiuso */ } }
  }
}

/** pgrep filtrato SOLO sull'eseguibile della build locale di prova (mai /Applications/Homun.app). */
function pgrepPackagedDaemons() {
  const pattern = `${EXE} --homun-daemon`
  const r = spawnSync('/usr/bin/pgrep', ['-fl', pattern], { encoding: 'utf8' })
  if (r.status !== 0 || !r.stdout) return []
  return r.stdout
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
}

const debugPort = await freePort()
let proc = null
let appOutput = ''
let cdp = null

try {
  log(`app impacchettata: ${APP}`)
  log(`cartella dati temporanea: ${DATA}`)
  proc = spawn(EXE, [`--remote-debugging-port=${debugPort}`], {
    cwd: ROOT,
    env: {
      HOME: FAKE_HOME,
      ...(process.env.SANDBOT_TEST_TMP_BASE ? { TMPDIR: process.env.SANDBOT_TEST_TMP_BASE } : {}),
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      SANDBOT_TEST_USER_DATA: DATA,
      SANDBOT_TEST_FAKE_KEYCHAIN: join(DATA, 'keychain-finta.json'),
      SANDBOT_TEST_FAKE_SAFESTORAGE: join(DATA, 'safestorage-finta.json'),
      HOMUN_CONTAINER_PATH: FAKE_CONTAINER,
      SANDBOT_TEST_UPDATE_NOTES: NOTES_FILE,
      SANDBOT_TEST_UPDATE_INSTALL: '1'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  proc.stdout.on('data', (d) => { appOutput += d.toString() })
  proc.stderr.on('data', (d) => { appOutput += d.toString() })

  const exited = new Promise((resolve) => proc.once('exit', (code, signal) => resolve({ code, signal })))

  // 1. Attende daemon-connected nel main.log della temporanea + processo daemon vivo
  let daemonConnected = false
  let daemonsBefore = []
  for (let i = 0; i < 60; i++) {
    const text = readMainLog()
    daemonsBefore = findProbeDaemons(DIR_TAG)
    if (text.includes('daemon-connected') && daemonsBefore.length > 0) {
      daemonConnected = true
      break
    }
    if (proc.exitCode !== null) break
    await sleep(500)
  }
  const daemonPidBefore = daemonsBefore[0]?.pid ?? null
  check(
    'UI connessa al daemon della cartella di prova',
    daemonConnected && daemonPidBefore !== null,
    daemonPidBefore ? `pid=${daemonPidBefore}` : `main.log:\n${readMainLog().slice(-400)}`
  )
  if (!daemonConnected) throw new Error('daemon non connesso entro 30 s')

  // 2. Trova la finestra dell'offerta via CDP e attende che il binding dei bottoni sia pronto
  let offerTarget = null
  for (let i = 0; i < 40 && !offerTarget; i++) {
    try {
      const list = await fetch(`http://127.0.0.1:${debugPort}/json/list`).then((r) => r.json())
      offerTarget = list.find((t) => t.type === 'page' && String(t.url ?? '').startsWith('data:text/html'))
    } catch {
      // CDP non ancora pronto
    }
    if (!offerTarget) await sleep(250)
  }
  check('finestra offerta di prova raggiungibile via CDP', !!offerTarget, offerTarget?.title ?? 'non trovata')
  if (!offerTarget) throw new Error('finestra offerta di prova non trovata via CDP')

  cdp = await openCdp(offerTarget.webSocketDebuggerUrl)
  await cdp.send('Runtime.enable')
  let bound = false
  for (let i = 0; i < 40 && !bound; i++) {
    const r = await cdp.send('Runtime.evaluate', {
      expression: `Boolean(document.getElementById('upd-download') && (document.getElementById('upd-notes')?.textContent ?? '').includes('AD3'))`,
      returnByValue: true
    })
    if (r?.result?.value === true) bound = true
    else await sleep(150)
  }
  check('bottone di installazione pronto nella finestra di prova', bound)
  if (!bound) throw new Error('binding della finestra offerta non completato')

  // 3. Clicca «Scarica e installa» → avvia installAfterDaemonStopped() con quitAndInstall finto (app.quit)
  await cdp.send('Runtime.evaluate', {
    expression: `document.getElementById('upd-download').click(); true`,
    returnByValue: true
  })
  cdp.close()
  cdp = null

  // 4. Attende uscita della UI
  const exitOutcome = await Promise.race([
    exited,
    sleep(30_000).then(() => ({ code: null, signal: 'TIMEOUT' }))
  ])
  check('UI uscita dopo quitAndInstall finto', exitOutcome.code === 0, JSON.stringify(exitOutcome))

  // 5. Aspetta > RECONNECT_DELAY_MS (3 s) per accertare che NESSUN daemon si riaccenda
  await sleep(3_000)

  const leftByEnv = findProbeDaemons(DIR_TAG)
  const leftByPgrep = pgrepPackagedDaemons()
  const oldPidAlive = daemonPidBefore ? pidAlive(daemonPidBefore) : false
  check(
    'nessun --homun-daemon della cartella di prova vivo (ps eww)',
    leftByEnv.length === 0,
    `${leftByEnv.length} trovati`
  )
  check(
    'nessun --homun-daemon dell\'app impacchettata di prova vivo (pgrep)',
    leftByPgrep.length === 0 && !oldPidAlive,
    `pgrep=${leftByPgrep.length}, pidPrimaVivo=${oldPidAlive}`
  )

  // 6. Controllo del registro main.log nella temporanea
  const lines = readMainLog().split('\n').filter(Boolean)
  const startIdx = lines.findIndex((l) => l.includes(' update-install-start'))
  const stoppedLine = lines.find((l) => l.includes(' update-daemon-stopped'))
  const quitLine = lines.find((l) => l.includes(' update-quit'))
  const beforeQuitLine = lines.find((l) => l.includes(' before-quit'))
  const afterStart = startIdx >= 0 ? lines.slice(startIdx + 1) : []
  const respawnAfterStart = afterStart.filter((l) =>
    l.includes(' daemon-connect-start') || (l.includes(' boot ') && l.includes('mode=daemon'))
  )

  check('main.log contiene update-install-start', startIdx >= 0, startIdx >= 0 ? lines[startIdx] : 'manca')
  check(
    'main.log contiene update-daemon-stopped (ok=true, ms)',
    Boolean(stoppedLine && stoppedLine.includes('ok=true') && /ms=\d+/.test(stoppedLine)),
    stoppedLine ?? 'manca'
  )
  check('main.log contiene update-quit', Boolean(quitLine), quitLine ?? 'manca')
  check('main.log contiene before-quit', Boolean(beforeQuitLine), beforeQuitLine ?? 'manca')
  check(
    'nessun daemon-connect-start né boot mode=daemon dopo update-install-start',
    respawnAfterStart.length === 0,
    respawnAfterStart.length === 0 ? '0 righe' : respawnAfterStart.join(' | ')
  )

  log('RIEPILOGO', JSON.stringify({ checks: checks.length, failures }))
} finally {
  cdp?.close()
  if (proc && proc.exitCode === null) {
    try { proc.kill('SIGTERM') } catch { /* già via */ }
    for (let i = 0; i < 30 && proc.exitCode === null; i++) await sleep(200)
    if (proc.exitCode === null) {
      try { proc.kill('SIGKILL') } catch { /* già via */ }
    }
  }
  // rete di sicurezza: 0 processi residui della cartella di prova prima di cancellare DATA
  await stopProbeDaemons(DIR_TAG, { log }).catch(() => undefined)
  for (let i = 0; i < 5 && existsSync(DATA); i++) {
    try { rmSync(DATA, { recursive: true, force: true }) } catch { await sleep(300) }
  }
  if (failures > 0 && appOutput) {
    log('app stderr/stdout (ultime 20 righe):\n' + appOutput.split('\n').slice(-20).join('\n'))
  }
}

process.exit(failures === 0 ? 0 : 1)
