// Quitting Homun, in the real app. Run after a desktop build: node scripts/quit-probe.mjs
// Synthetic profile, model on 127.0.0.1 and a fake `container` command: nothing real stops.
// The native question is answered by a file, because a page cannot press its buttons.
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { avviaSonda, ROOT, TMP_BASE } from './lib/sonda.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { findProbeDaemons } from './lib/probe-daemons.mjs'
import { pidAlive, waitPidGone } from './lib/primo-avvio.mjs'

const BOX = 'sandbot-box'
const prefix = 'sandbot-quit-' + process.pid
const work = mkdtempSync(join(TMP_BASE, 'sandbot-quit-files-'))
const answer = join(work, 'answer')
const asked = join(work, 'asked.jsonl')
const cli = join(work, 'container')
const cliLog = join(work, 'container.jsonl')
const lines = (file) => existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []
const boxStops = () => lines(cliLog).filter((l) => l.argv[0] === 'stop' && l.argv.includes(BOX)).length
const until = async (probe, what, ms = 20_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await probe()) return
  throw Error('timeout: ' + what)
}
const turnOnBox = () => {
  const env = { PATH: process.env.PATH, SANDBOT_TEST_CONTAINER_LOG: cliLog }
  const run = spawnSync(cli, ['run', '-d', '--name', BOX, '--network', 'homun-box', BOX + ':probe'], { encoding: 'utf8', env })
  assert.equal(run.status, 0, run.stderr)
}
const seed = (file, providerPort) => {
  mkdirSync(join(file, '..'), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS agents (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT DEFAULT '', provider_id TEXT, model TEXT, status TEXT DEFAULT 'offline', unread INTEGER DEFAULT 0, created_at INTEGER)`)
  const set = db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)')
  for (const [key, value] of Object.entries({
    providers: [{ id: 'finto', name: 'Finto', kind: 'openai-compatible', baseUrl: `http://127.0.0.1:${providerPort}/v1`, apiKey: 'fixture-only', enabled: true }],
    'models.main': { providerId: 'finto', model: 'finto', thinking: null },
    'sandbox.engine': 'apple-container', 'sandbox.mode': 'box', 'onboarding.done': true, mainAgentId: 'agent_main'
  })) set.run(key, JSON.stringify(value))
  db.prepare("INSERT INTO agents(id, name, status, created_at) VALUES('agent_main', 'Marta', 'idle', ?)").run(Date.now())
  db.close()
}

const model = modelloFinto()
const gate = Promise.withResolvers()
const open = []
let first
/** The profile of the first launch, opened again. */
const launch = async (envExtra) => {
  const s = await avviaSonda({ prefix, envExtra })
  open.push(s)
  if (!first) { first = s; seed(s.db, port) }
  const { porta } = await s.avvia()
  s.porta = porta
  await s.attendi(`!!document.querySelector('form textarea')`, { entro: 30_000, motivo: 'chat' })
  return s
}
const engines = () => findProbeDaemons(prefix).map((d) => d.pid)
const pages = async (s) => (await fetch(`http://127.0.0.1:${s.porta}/json/list`).then((r) => r.json())).filter((t) => t.type === 'page')
const quit = (s) => s.eval('return await window.sandbot.testEmitQuit()', 3_000).catch(() => undefined)
const allOff = async (s, what) => {
  const t0 = Date.now()
  assert.ok(await waitPidGone(s.pid, 40_000), what + ': the window is still there')
  assert.deepEqual(engines(), [], what + ': the engine is still there')
  console.log(`${what}: window and engine gone in ${Date.now() - t0} ms`)
}

let port
try {
  port = await model.avvia()
  model.mode = 'tools'
  writeFileSync(cli, `#!/bin/sh\nexec "${process.execPath}" "${join(ROOT, 'scripts', 'fake-container.mjs')}" "$@"\n`)
  chmodSync(cli, 0o755)
  turnOnBox()
  const env = {
    SANDBOT_TEST_CONTAINER_CLI: cli, SANDBOT_TEST_CONTAINER_LOG: cliLog, SANDBOT_TEST_CONTAINER_APP_ROOT: join(work, 'app-root'),
    SANDBOT_TEST_QUIT_ANSWER: answer, SANDBOT_TEST_QUIT_LOG: asked
  }

  // ---- a bot is working: the question, and the two answers that keep it at work ----
  let s = await launch(env)
  model.script.push({ wait: gate.promise, text: 'mai consegnata' })
  await s.invia('Prepara il riepilogo di Alfa')
  await until(() => model.requests.length === 1, 'first request to the model')
  const [engine] = engines()
  assert.ok(engine)
  writeFileSync(answer, 'cancel')
  await quit(s)
  await until(() => lines(asked).length === 1, 'the question')
  assert.match(lines(asked)[0].message, /Marta/)
  await sleep(1_500)
  assert.ok((await pages(s)).length > 0, 'cancel: the window must stay')
  assert.deepEqual(engines(), [engine])
  console.log('cancel: window and bot still there. Question:', JSON.stringify(lines(asked)[0]))

  writeFileSync(answer, 'background')
  await quit(s)
  await until(async () => (await pages(s)).length === 0, 'background: window closed')
  await sleep(1_500)
  assert.ok(pidAlive(s.pid), 'background: the icon must stay')
  assert.deepEqual(engines(), [engine])
  assert.equal(boxStops(), 0)
  console.log('background: no window, icon and bot still there')

  // a signal closes the window's process only, as it always did
  process.kill(s.pid, 'SIGTERM')
  assert.ok(await waitPidGone(s.pid, 10_000))
  assert.deepEqual(engines(), [engine])

  // ---- quit now, and find the work again ----
  s = await launch(s.env)
  assert.deepEqual(engines(), [engine])
  assert.equal(model.requests.length, 1)
  writeFileSync(answer, 'quit')
  await quit(s)
  await allOff(s, 'quit with a bot at work')
  assert.equal(lines(asked).length, 3)
  assert.equal(boxStops(), 1)
  const db = new DatabaseSync(first.db, { readOnly: true })
  const jobs = db.prepare("SELECT status FROM jobs WHERE kind = 'user-message'").all()
  db.close()
  assert.deepEqual(jobs.map((j) => j.status), ['leased'], 'the work must stay in the queue')

  turnOnBox()
  model.script.push({ text: 'Riepilogo di Alfa pronto.' })
  s = await launch(s.env)
  await s.attendiTesto('Riepilogo di Alfa pronto.', { entro: 40_000 })
  assert.equal(model.requests.length, 2)
  console.log('reopened: the bot went on by itself and answered once')

  // ---- nobody works: no question ----
  await until(async () => (await s.rpc('listAgents()')).every((a) => a.status !== 'working' && a.status !== 'running'), 'idle bot')
  await sleep(1_000)
  await quit(s)
  await allOff(s, 'quit with nobody at work')
  assert.equal(lines(asked).length, 3, 'no question when nobody works')
  assert.equal(boxStops(), 2)
  await sleep(4_000)
  assert.deepEqual(engines(), [], 'nobody starts the engine again')
  console.log('Quit OK')
} catch (e) {
  for (const s of open) console.error(s.appLog().slice(-1200))
  if (first) for (const f of [join(first.data, 'data', 'daemon.log'), join(first.data, 'Logs', 'main.log')]) if (existsSync(f)) console.error(f, readFileSync(f, 'utf8').slice(-2500))
  throw e
} finally {
  gate.resolve()
  model.chiudi()
  for (const s of open.reverse()) {
    const r = await s.fine({ porta: s.porta })
    assert.deepEqual(r.cartelleRimaste, [])
    assert.deepEqual(r.tentativiLocali, [])
  }
  rmSync(work, { recursive: true, force: true })
}
