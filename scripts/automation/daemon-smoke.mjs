#!/usr/bin/env node
// Fase Windows (W1): smoke test PORTABILE del vero bundle out/main/daemon.js
// nella via Node legacy (node daemon.js --data <dir>). Si lancia DOPO
// `electron-vite build`:
//   node scripts/automation/daemon-smoke.mjs
// Uscita 0 = verde, 1 = rosso; ogni controllo stampa una riga OK/KO.
//
// Cosa prova, DUE volte sullo stesso profilo (il riavvio):
//   1. avvio con process.execPath, --data con SPAZI nel percorso (dentro una
//      mkdtemp della base dei vincoli: SANDBOT_TEST_TMP_BASE nei test);
//   2. daemon.json FRESCO del pid figlio (la regola di ensureDaemonRunning:
//      pid nostro e startedAt ≥ lo spawn) e il lock col nostro pid;
//   3. WebSocket di loopback autenticata: hello col token — che non si stampa
//      MAI — poi le RPC innocue ping e daemon:describe (versione dall'env,
//      build del bundle uguale a quella di daemon.json);
//   4. arresto pulito via protocollo: daemon:restart → exit 0, lock e
//      daemon.json rimossi; la seconda corsa riparte dallo stesso profilo.
//
// Isolamento del figlio: l'env nasce da zero — niente PATH dell'utente (solo
// una cartella vuota nostra: docker, osascript e ps non si trovano per nome),
// HOME/USERPROFILE finti, Portachiavi e safeStorage FINTI, nessun modello e
// nessun servizio locale (SANDBOT_TEST_USER_DATA senza SANDBOT_TEST_LOCAL_LLM_URLS:
// verso le porte note dei servizi LLM locali non parte nessuna richiesta).
//
// Portabile Windows: niente ps/pgrep/pkill, nessun percorso fisso, il figlio si
// ferma solo con child.kill(). Ogni attesa ha un tetto; il finally chiude la
// socket, ferma SOLO il figlio e cancella SOLO la mkdtemp sua. Nessuna
// dipendenza nuova: WebSocket nativo di Node (≥ 22; il repo chiede ≥ 24).
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'
import { baseTemporanea } from '../lib/base-temporanea.mjs'

const ROOT = join(import.meta.dirname, '..', '..')
const DAEMON = join(ROOT, 'out', 'main', 'daemon.js')
/** La versione che l'entry Node scrive in daemon.json e ripete in daemon:describe: prova che l'env è arrivato intero. */
const VERSIONE = '0.0.0-daemon-smoke'
const PREFISSO = 'sandbot-daemon-smoke-'
/** I tetti delle attese (ms): oltre, il controllo è rosso e il finally pulisce. */
const TETTO = {
  avvio: 60_000, // daemon.json: il boot fa sonde best-effort (motori del box, memoria) che possono essere lente
  ws: 10_000, // apertura della socket verso 127.0.0.1
  hello: 8_000, // il server chiude a 5 s chi non si autentica
  rpc: 10_000, // una RPC innocua
  risposta: 5_000, // la risposta a daemon:restart (facoltativa: vedi laggiù)
  uscita: 20_000, // drain ≤ 10 s + chiusura del server + rete di sicurezza 3 s: il tetto della UI vera
  grazia: 5_000 // SIGTERM → SIGKILL, solo nel finally
}

if (typeof WebSocket !== 'function') {
  console.error(`daemon-smoke: serve Node ≥ 22 (WebSocket globale), questo è ${process.version}`)
  process.exit(1)
}

// La mkdtemp sta nella base dei vincoli; dati e HOME ci stanno DENTRO, con gli
// SPAZI nel nome: è il caso reale di Windows (C:\Users\<Nome Cognome>\…) e la
// riga di comando non passa mai da una shell.
const TMP = mkdtempSync(join(baseTemporanea(), PREFISSO))
const DATA = join(TMP, 'dati con spazi')
const CASA = join(TMP, 'home finta')
const BIN = join(TMP, 'bin') // vuota: l'UNICO PATH del figlio
const TMP_FIGLIO = join(TMP, 'tmp')
for (const d of [DATA, join(CASA, 'AppData', 'Roaming'), join(CASA, 'AppData', 'Local'), BIN, TMP_FIGLIO]) {
  mkdirSync(d, { recursive: true })
}

// Di process.env passano SOLO le chiavi che un figlio Node pretende su Windows
// (SystemRoot, ComSpec, …): niente PATH dell'utente, NODE_OPTIONS o credenziali.
const EREDITA = new Set(['systemroot', 'windir', 'comspec', 'pathext', 'processor_architecture', 'number_of_processors'])
const ENV_FIGLIO = {
  ...Object.fromEntries(Object.entries(process.env).filter(([k]) => EREDITA.has(k.toLowerCase()))),
  PATH: BIN,
  DOCKER_HOST: 'unix://' + join(TMP, 'absent.sock'),
  SANDBOT_TEST_CONTAINER_CLI: join(BIN, 'absent'),
  SANDBOT_TEST_BOX_PREFIX: 'sbtest' + process.pid,
  SANDBOT_TEST_NO_LOCAL_MODELS: '1',
  ...(process.env.SANDBOT_ENGRAMMA_DIR ? { SANDBOT_ENGRAMMA_DIR: process.env.SANDBOT_ENGRAMMA_DIR } : {}),
  HOME: CASA,
  USERPROFILE: CASA,
  APPDATA: join(CASA, 'AppData', 'Roaming'),
  LOCALAPPDATA: join(CASA, 'AppData', 'Local'),
  TMPDIR: TMP_FIGLIO,
  TEMP: TMP_FIGLIO,
  TMP: TMP_FIGLIO,
  SQLITE_TMPDIR: TMP_FIGLIO, // gli spill di SQLite restano nella nostra cartella
  SANDBOT_DATA_DIR: DATA,
  // deroghe SOLO di prova (in produzione non esistono): Portachiavi e
  // safeStorage finti, nessuna richiesta ai servizi LLM locali dell'utente
  SANDBOT_TEST_USER_DATA: DATA,
  SANDBOT_TEST_FAKE_KEYCHAIN: join(DATA, 'keychain-finta.json'),
  SANDBOT_TEST_FAKE_SAFESTORAGE: join(DATA, 'safestorage-finta.json'),
  SANDBOT_VERSION: VERSIONE
}

let figlio = null // il processo della corsa corrente: l'UNICO che il finally può fermare
let uscita = null // la sua promessa d'uscita { code, signal, errore? }
let client = null
let logFiglio = '' // la coda del log del figlio (ultimi 8 KB), per i rosso
let segreto = '' // il token: esce da questo processo solo sostituito da <token>
let puliziaFatta = null
const risultati = []
let agentId
const mission = process.argv.includes('--mission') ? (await import('./mission-restart.mjs')).restartProbe() : null
const noteBody = 'Memoria di prova #1'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const redatti = (s) => (segreto ? String(s).split(segreto).join('<token>') : String(s))
const coda = (testo, righe = 15) => testo.trim().split('\n').slice(-righe).join('\n')
const stato = (u) => u.errore ?? `exit ${u.code}${u.signal ? ` ${u.signal}` : ''}`
const check = (id, ok, nota = '') => {
  risultati.push(ok)
  console.log(`${ok ? 'OK ' : 'KO '} ${id}${nota ? ` — ${redatti(nota)}` : ''}`)
}
/** La promessa con un tetto: oltre `ms` rifiuta (quella originale resta viva: è il finally che ferma il figlio). */
const entro = (p, ms, cosa) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error(`timeout (${ms} ms): ${cosa}`)), ms)
  Promise.resolve(p).then((v) => { clearTimeout(t); resolve(v) }, (e) => { clearTimeout(t); reject(e) })
})
/** Un JSON dal disco, o null se manca o non si legge ancora (il daemon scrive atomico: temp + rename). */
const leggiJson = (percorso) => {
  try {
    return JSON.parse(readFileSync(percorso, 'utf8'))
  } catch {
    return null
  }
}
/** Cancella SOLO la mkdtemp di questa corsa: il nome la identifica, una cartella qualsiasi non si tocca. */
const rimuoviTmp = () => {
  if (basename(TMP).startsWith(PREFISSO)) rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}

/**
 * Il client del protocollo del daemon (src/daemon/rpc.ts): primo messaggio
 * {hello, token}, poi RPC {rpc,id,method,params} → {rpc,id,ok,result|error}.
 * Gli eventi push ({ev}) si ignorano; le chiamate host.* del daemon si
 * rifiutano (qui non c'è una UI), come il client vero senza un handler.
 */
function apriClient(porta, token) {
  const ws = new WebSocket(`ws://127.0.0.1:${porta}/`)
  const inAttesa = new Map() // id → { resolve, reject, timer, metodo }
  let seq = 0
  let chiusa = false
  let saluta = () => undefined
  let salutaMale = () => undefined
  let aperta = () => undefined
  let apertaMale = () => undefined
  const hello = new Promise((res, rej) => { saluta = res; salutaMale = rej })
  const apertura = new Promise((res, rej) => { aperta = res; apertaMale = rej })
  // la chiusura può arrivare prima che qualcuno li aspetti: nessun rifiuto orfano
  hello.catch(() => undefined)
  apertura.catch(() => undefined)
  ws.addEventListener('open', () => {
    aperta()
    try { ws.send(JSON.stringify({ hello: true, token })) } catch { /* chiusa subito dopo l'apertura: decide il close */ }
  }, { once: true })
  ws.addEventListener('close', (e) => {
    chiusa = true
    const via = new Error(`connessione chiusa (codice ${e.code})`)
    via.chiusa = true
    for (const p of inAttesa.values()) {
      clearTimeout(p.timer)
      p.reject(via)
    }
    inAttesa.clear()
    apertaMale(via)
    salutaMale(Object.assign(new Error(`connessione chiusa prima dell'hello (codice ${e.code})`), { chiusa: true }))
  })
  ws.addEventListener('error', () => undefined) // l'errore arriva sempre insieme alla chiusura: decide lei
  ws.addEventListener('message', (e) => {
    let m
    try {
      m = JSON.parse(typeof e.data === 'string' ? e.data : String(e.data))
    } catch {
      return
    }
    if (m?.hello === true) {
      m.ok === true ? saluta() : salutaMale(new Error('token rifiutato dal daemon (hello:false)'))
      return
    }
    if (m?.rpc !== true) return
    if (typeof m.method === 'string') {
      // il daemon chiama la «UI» (host.*): qui non c'è
      try { if (!chiusa) ws.send(JSON.stringify({ rpc: true, id: m.id, ok: false, error: 'nessuna UI: smoke del daemon' })) } catch { /* chiusa */ }
      return
    }
    const p = inAttesa.get(m.id)
    if (!p) return
    inAttesa.delete(m.id)
    clearTimeout(p.timer)
    if (m.ok === true) p.resolve(m.result)
    else p.reject(new Error(`RPC ${p.metodo} rifiutata: ${m.error}`))
  })
  return {
    apertura,
    hello,
    chiudi: () => { try { ws.close() } catch { /* già chiusa */ } },
    call: (metodo, params = [], tetto = TETTO.rpc) => new Promise((resolve, reject) => {
      const id = ++seq
      const timer = setTimeout(() => {
        inAttesa.delete(id)
        reject(new Error(`RPC ${metodo} scaduta (${tetto} ms)`))
      }, tetto)
      inAttesa.set(id, { resolve, reject, timer, metodo })
      try {
        ws.send(JSON.stringify({ rpc: true, id, method: metodo, params }))
      } catch (e) {
        clearTimeout(timer)
        inAttesa.delete(id)
        reject(e)
      }
    })
  }
}

/**
 * daemon.json col pid del figlio e startedAt ≥ lo spawn (la regola di
 * ensureDaemonRunning), letto ogni 100 ms. Figlio uscito o tetto superato:
 * rosso, con la coda del suo log.
 */
async function attendiInfo(p, t0, tettoMs) {
  for (;;) {
    const v = leggiJson(join(DATA, 'daemon.json'))
    if (v && v.pid === p.pid) {
      if (!(Number.isInteger(v.port) && v.port > 0 && v.port < 65_536 && typeof v.token === 'string' && v.token.length > 0)) {
        throw new Error('daemon.json incompleto: porta o token mancanti')
      }
      if (!(v.startedAt >= t0)) throw new Error('daemon.json stantio: startedAt precedente allo spawn')
      return v
    }
    const fine = await Promise.race([uscita, sleep(100)])
    if (fine) throw new Error(`il daemon è uscito (${stato(fine)}) prima di scrivere daemon.json — coda del log:\n${coda(logFiglio)}`)
    if (Date.now() - t0 > tettoMs) throw new Error(`timeout (${tettoMs} ms): nessun daemon.json del pid ${p.pid} in ${DATA} — coda del log:\n${coda(logFiglio)}`)
  }
}

/** Una corsa: avvio → daemon.json del figlio → hello → RPC innocue → daemon:restart → exit 0. Torna il daemon.json letto. */
async function corsa(n, precedente) {
  const id = (cosa) => `corsa ${n}: ${cosa}`
  const t0 = Date.now()
  logFiglio = ''
  segreto = ''
  const p = spawn(process.execPath, [DAEMON, '--data', DATA], { cwd: ROOT, env: ENV_FIGLIO, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  figlio = p
  for (const canale of [p.stdout, p.stderr]) {
    canale.on('data', (d) => { logFiglio = (logFiglio + d.toString()).slice(-8_000) })
  }
  uscita = new Promise((resolve) => {
    p.once('exit', (code, signal) => resolve({ code, signal }))
    p.once('error', (errore) => resolve({ code: null, signal: null, errore: errore.message }))
  })

  // 1. daemon.json fresco del pid figlio, e il lock tenuto da lui
  const info = await attendiInfo(p, t0, TETTO.avvio)
  segreto = info.token
  const lock = leggiJson(join(DATA, 'daemon.lock'))
  check(id('daemon.json e lock del figlio, versione dall\'env'),
    lock?.pid === p.pid && info.version === VERSIONE && typeof info.build === 'string' && info.build.length > 0,
    `pid ${info.pid}, porta ${info.port}, +${Date.now() - t0} ms`)

  // 2. WebSocket di loopback autenticata: hello col token, poi le RPC innocue
  client = apriClient(info.port, info.token)
  await entro(client.apertura, TETTO.ws, 'apertura della WebSocket')
  await entro(client.hello, TETTO.hello, 'hello')
  check(id('hello accettato (il token non si stampa)'), true, `+${Date.now() - t0} ms`)
  const pong = await entro(client.call('ping'), TETTO.rpc, 'RPC ping')
  check(id('RPC ping'), pong?.pong === true && pong.pid === p.pid, `pong ${pong?.pong}, pid ${pong?.pid}`)
  check(id('Queue cycle observed'), pong?.queue?.state === 'ready' && Number.isFinite(pong.queue.lastCycleAgoMs),
    `queue ${pong?.queue?.state}, age ${pong?.queue?.lastCycleAgoMs} ms`)
  const chi = await entro(client.call('daemon:describe'), TETTO.rpc, 'RPC daemon:describe')
  check(id('RPC daemon:describe'), chi?.pid === p.pid && chi.version === VERSIONE && chi.build === info.build, `version ${chi?.version}, build ${chi?.build}`)

  if (mission) await mission.run(n, client, p.pid)
  if (process.argv.includes('--memory')) {
    if (n === 1) {
      const agent = await client.call('agents:create', ['Archivio', 'Test'])
      agentId = agent.id
      if (!agentId) throw Error('Missing test agent')
      const note = await client.call('memory:save', [agentId, { body: noteBody, tier: 'log' }])
      check(id('memory:save'), note.body === noteBody)
    } else {
      const records = await client.call('memory:list', [agentId, { owner: 'bot' }])
      check(id('memoria dopo il riavvio'), records.notes.filter(note => note.body === noteBody).length === 1)
    }
  }

  // 3. arresto pulito via protocollo. La risposta può arrivare o meno (il
  //    daemon può chiudere prima di scriverla): conta l'USCITA, come nella UI vera
  const risposta = await client.call('daemon:restart', [], TETTO.risposta).then(
    () => 'ricevuta',
    (e) => {
      if (e.chiusa) return 'non ricevuta (chiusura prima: ammessa)'
      throw e
    }
  )
  const fine = await entro(uscita, TETTO.uscita, 'l\'uscita del daemon dopo daemon:restart')
  client.chiudi()
  check(id('arresto pulito via protocollo (daemon:restart)'), fine.code === 0 && fine.signal === null && !fine.errore, `risposta ${risposta}, ${stato(fine)}, +${Date.now() - t0} ms`)
  const rimasti = ['daemon.json', 'daemon.lock'].filter((f) => existsSync(join(DATA, f)))
  check(id('lock e daemon.json rimossi all\'uscita'), rimasti.length === 0, rimasti.join(', ') || 'nessuno')
  check(id('il profilo resta sul disco (sandbot.db)'), existsSync(join(DATA, 'sandbot.db')))
  if (precedente) {
    check(id('stesso profilo: daemon.json nuovo, stessa build del bundle'),
      info.startedAt > precedente.startedAt && info.build === precedente.build,
      `startedAt +${info.startedAt - precedente.startedAt} ms, pid ${precedente.pid} → ${info.pid}`)
  }
  return info
}

/** La fine corsa, UNA volta sola: chiude la socket, ferma il figlio se è ancora vivo (SIGTERM, poi SIGKILL), cancella la SUA mkdtemp. */
function pulizia() {
  return (puliziaFatta ??= (async () => {
    mission?.close()
    client?.chiudi()
    const p = figlio
    if (p && p.exitCode === null && p.signalCode === null) {
      try { p.kill('SIGTERM') } catch { /* già via */ }
      if (!(await Promise.race([uscita, sleep(TETTO.grazia)]))) {
        try { p.kill('SIGKILL') } catch { /* già via */ }
        await Promise.race([uscita, sleep(3_000)])
      }
      console.log(`pulizia: il figlio pid ${p.pid} era ancora vivo — fermato`)
    }
    try { rimuoviTmp() } catch (e) { console.error(`pulizia: ${e.message}`) }
    check('pulizia: la mkdtemp della corsa è rimossa', !existsSync(TMP), basename(TMP))
  })())
}

// i modi di morire senza finally (segnale): l'uscita è sincrona, si fa il minimo
process.on('exit', () => {
  try { if (figlio && figlio.exitCode === null && figlio.signalCode === null) figlio.kill('SIGKILL') } catch { /* già via */ }
  try { rimuoviTmp() } catch { /* meglio possibile */ }
})
for (const [segnale, codice] of [['SIGINT', 130], ['SIGTERM', 143]]) {
  process.on(segnale, () => { void pulizia().finally(() => process.exit(codice)) })
}

async function main() {
  try {
    check('il bundle è compilato: out/main/daemon.js', existsSync(DAEMON), DAEMON)
    if (!existsSync(DAEMON)) return pulizia()
    check('--data ha gli SPAZI nel percorso, dentro la mkdtemp', /\s/.test(DATA), DATA)
    try {
      const primo = await corsa(1)
      await corsa(2, primo)
    } catch (e) {
      const codaLog = logFiglio ? `\n    coda del log del daemon:\n    ${coda(logFiglio).replace(/\n/g, '\n    ')}` : ''
      check('corsa interrotta', false, `${e instanceof Error ? e.message : String(e)}${codaLog}`)
    }
  } finally {
    await pulizia()
  }
}

main().then(
  () => {
    const rossi = risultati.filter((ok) => !ok).length
    console.log(`daemon-smoke: ${risultati.length} controlli, ${rossi} rossi — ${rossi ? 'ROSSO' : 'VERDE'}`)
    process.exitCode = rossi ? 1 : 0
  },
  (e) => {
    console.error(`daemon-smoke: eccezione — ${redatti(e?.stack ?? e)}`)
    process.exitCode = 1
  }
)
