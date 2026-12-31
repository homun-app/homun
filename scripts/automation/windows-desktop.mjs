// Exercise the compiled application, preload, and its own Electron daemon on a disposable runner.
import { strict as assert } from 'node:assert'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import electron from 'electron'
import { captureChat, replacePreview, recoverySnapshot, resumePreview } from './windows-upgrade.mjs'
import { seedRevocation, checkRevocation } from './windows-grants.mjs'
import { checkVault, withVaultCheck } from './windows-vault.mjs'
import { verifyLayout } from './windows-layout.mjs'
import { apriCdp, argvDellApp, leggiTentativiLocali, portaLibera, ROOT } from '../lib/sonda.mjs'
import { modelloFinto } from '../lib/modello-finto.mjs'
import { verifyCsv } from './windows-csv.mjs'
import { verifyTurn } from './desktop-turn.mjs'

assert.equal(process.platform, 'win32')
assert.equal(process.env.GITHUB_ACTIONS, 'true')
assert.ok(!process.argv.includes('--qwen'), 'Qwen experiment unavailable in this preview')
const installed = process.argv.includes('--installed')
const installDir = installed ? join(process.env.RUNNER_TEMP, 'Homun Preview') : null
if (installed) verifyLayout(installDir)
const root = mkdtempSync(join(tmpdir(), 'Homun desktop #'))
const profile = join(root, 'profile')
const infoPath = join(profile, 'data', 'daemon.json')
const model = modelloFinto()
let app, cdp
let lastPages = 'Debugger unavailable'
let startup = ''
async function wait(probe, reason, ms = 30000) {
  const end = Date.now() + ms
  do {
    const result = await probe()
    if (result) return result
    await sleep(100)
  } while (Date.now() < end)
  throw Error('Timeout: ' + reason)
}

async function stopDaemon() {
  if (!existsSync(infoPath)) return
  const { port, token } = JSON.parse(readFileSync(infoPath, 'utf8'))
  assert.ok(Number.isInteger(port) && port > 0 && port < 65536 && token)
  const ws = new WebSocket('ws://127.0.0.1:' + port)
  const signal = AbortSignal.timeout(10000)
  try {
    await once(ws, 'open', { signal })
    const reply = once(ws, 'message', { signal })
    ws.send(JSON.stringify({ hello: true, token }))
    const hello = JSON.parse((await reply)[0].data)
    assert.ok(hello.hello && hello.ok)
    ws.send(JSON.stringify({ rpc: true, method: 'daemon:restart', params: [], id: 1 }))
    await wait(() => !existsSync(infoPath), 'daemon shutdown', 20000)
  } finally { ws.close() }
}

async function launch(env) {
  const debug = await portaLibera()
  const args = argvDellApp(debug, ['--user-data-dir=' + profile, '--disable-gpu', '--remote-debugging-address=127.0.0.1'])
  app = spawn(installed ? join(installDir, 'Homun.exe') : electron, installed ? args.slice(1) : args,
    { cwd: installed ? root : ROOT, env, stdio: ['ignore', 'ignore', 'pipe'] })
  app.stderr.on('data', chunk => { startup = (startup + chunk).slice(-4096) })
  const target = await wait(async () => {
    if (app.exitCode !== null) throw Error('Electron exited early: ' + app.exitCode)
    const pages = await fetch('http://127.0.0.1:' + debug + '/json/list', { signal: AbortSignal.timeout(2000) })
      .then(r => r.json()).catch(() => [])
    if (pages.length) lastPages = pages.map(p => [p.type, p.url.split(/[?#]/)[0].slice(0, 100)])
    return pages.find(p => p.type === 'page' && /^homun:\/\/app(?:\/|$)/.test(p.url) && !p.url.includes('/pip/'))
  }, 'Homun window')
  cdp = await apriCdp(target.webSocketDebuggerUrl)
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false })
  const s = {
    async eval(body) {
      const r = await cdp.send('Runtime.evaluate', { expression: '(async()=>{' + body + '})()', awaitPromise: true, returnByValue: true })
      if (r.exceptionDetails) throw Error('Renderer exception: ' + r.exceptionDetails.exception?.description?.split('\n')[0])
      return r.result.value
    },
    rpc: call => s.eval('return await window.sandbot.' + call),
    attendi: (expr, opts = {}) => wait(() => s.eval('return (' + expr + ')'), opts.motivo ?? 'renderer', opts.entro)
  }
  // CDP can expose the new page before the document has a body, especially on restart.
  await s.attendi("document.readyState === 'complete' && !!window.sandbot && !!document.body?.innerText.trim()", {motivo:'initial renderer loaded'})
  await wait(() => existsSync(infoPath), 'Electron daemon')
  console.log('Homun renderer, preload and Electron daemon started')
  return s
}

async function quitUI(s) {
  await s.rpc('testEmitQuit()')
  await wait(() => app.exitCode !== null, 'UI shutdown', 15000)
  assert.equal(app.exitCode, 0)
  cdp.sock.close()
  cdp = null
}

async function verifySecondLaunch(env) {
  const child = spawn(join(installDir, 'Homun.exe'), ['--user-data-dir=' + profile, '--disable-gpu'],
    { cwd: root, env, stdio: 'ignore' })
  try {
    const [code] = await once(child, 'exit', { signal: AbortSignal.timeout(20000) })
    assert.equal(code, 0)
    const log = join(profile, 'Logs', 'main.log')
    await wait(() => readFileSync(log, 'utf8').includes('second-instance'), 'foreground existing window')
    assert.equal(app.exitCode, null)
    console.log('Second launch returned to the existing window')
  } finally {
    if (child.exitCode === null) child.kill()
  }
}

async function verifyDesktop(s, env, providerPort) {
  if (installed) await verifySecondLaunch(env)
  const engine = await s.rpc('boxEngineStatus()')
  assert.equal(engine.appleState, 'unsupported')
  assert.equal(engine.dockerRunning, false)
  assert.equal(engine.testPrefixInvalid, false)
  console.log('Unavailable container engines reported correctly')
  const { agentId } = await verifyTurn(s, model, providerPort)
  console.log('Simulated turn verified')
  if (installed || process.argv.includes('--memory')) {
    if (!installed) assert.ok(env.SANDBOT_ENGRAMMA_DIR)
    const id = JSON.stringify(agentId)
    const body = 'Desktop smoke memory ' + process.pid
    const saved = await s.rpc(`memorySave(${id}, ${JSON.stringify({ body, tier: 'log' })})`)
    assert.equal(saved.body, body)
    const listed = await s.rpc(`memoryList(${id}, { owner: 'bot' })`)
    assert.equal(listed.notes.filter(note => note.body === body).length, 1)
    console.log('Engramma verified through the desktop preload')
  }
  if (!process.argv.includes('--memory')) await verifyCsv(s, root, agentId, model)
  const upgrade = installed && process.argv.includes('--upgrade')
  const entries = 'getEntries(' + JSON.stringify(agentId) + ')'
  const snapshot = upgrade && captureChat(await s.rpc(entries))
  const recover = session => recoverySnapshot(session, agentId)
  const digest = upgrade && await recover(s)
  const version = upgrade && (await s.rpc('updaterStatus()')).current
  const vault = installed && await checkVault(s, profile, env)
  if (upgrade) await seedRevocation(s)
  await quitUI(s)
  if (installed) {
    const shutdown = async session => {
      if (session) await quitUI(session)
      await stopDaemon()
      await wait(() => !existsSync(join(profile, 'data', 'daemon.lock')), 'daemon unlocked')
    }
    await shutdown()
    if (upgrade) assert.equal(version, process.env.HOMUN_PREVIEW_FROM)
    const reopened = upgrade ? await resumePreview({
      from: version, to: process.env.HOMUN_PREVIEW_TO, digest,
      snapshot: withVaultCheck(vault, async session => {
        await checkRevocation(session)
        return recover(session)
      }),
      launch: () => launch(env), shutdown,
      replace() {
        replacePreview(installDir, profile)
        verifyLayout(installDir)
      }
    }) : await launch(env)
    if (upgrade) {
      const current = (await reopened.rpc('updaterStatus()')).current
      assert.notEqual(current, version)
      assert.equal(current, process.env.HOMUN_PREVIEW_TO)
      assert.ok(captureChat(await reopened.rpc(entries)) === snapshot, 'Chat changed during upgrade')
      console.log('NSIS replacement and chat recovery verified', version, current)
    }
    if (!upgrade) await vault.verify(reopened)
    await vault.remove(reopened)
    const notes = await reopened.rpc(`memoryList(${JSON.stringify(agentId)}, { owner: 'bot' })`)
    assert.equal(notes.notes.filter(note => note.body === 'Desktop smoke memory ' + process.pid).length, 1)
    assert.equal((await reopened.rpc(`listAgentFolders(${JSON.stringify(agentId)})`)).length, 0)
    console.log('Installed app retained memory and folder removal after restart')
    await quitUI(reopened)
  }
}

try {
  const providerPort = await model.avvia()
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) =>
    /^(SystemDrive|SystemRoot|windir|comspec|pathext|processor_architecture|number_of_processors|SANDBOT_ENGRAMMA_DIR)$/i.test(k)))
  for (const dir of ['profile', 'AppData/Roaming', 'AppData/Local', 'bin', 'tmp']) {
    mkdirSync(join(root, dir), { recursive: true })
  }
  Object.assign(env, {
    ELECTRON_ENABLE_LOGGING: '1', HOME: root, USERPROFILE: root, PATH: join(root, 'bin'), TMP: join(root, 'tmp'), TEMP: join(root, 'tmp'),
    APPDATA: join(root, 'AppData', 'Roaming'), LOCALAPPDATA: join(root, 'AppData', 'Local'), SANDBOT_TEST_USER_DATA: profile,
    SANDBOT_TEST_FAKE_KEYCHAIN: join(root, 'keys.json'), SANDBOT_TEST_FAKE_SAFESTORAGE: join(root, 'storage.json'),
    SANDBOT_TEST_NO_LOCAL_MODELS: '1', SANDBOT_TEST_BOX_PREFIX: 'sbtest' + process.pid,
    SANDBOT_TEST_CONTAINER_CLI: join(root, 'absent'), DOCKER_HOST: 'tcp://127.0.0.1:1'
  })
  if (installed) {
    delete env.SANDBOT_ENGRAMMA_DIR
    delete env.SANDBOT_TEST_FAKE_SAFESTORAGE
  }
  const s = await launch(env)
  await verifyDesktop(s, env, providerPort)
} catch (error) {
  // A locked profile during cleanup must not hide the original failure.
  console.error('Desktop check failed', error.message)
  console.error('Targets', lastPages, 'daemon ready', existsSync(infoPath))
  if (cdp) {
    const state = await cdp.send('Runtime.evaluate', {
      expression: "['aside','main','form textarea','[data-agent]','[role=dialog]'].map(q => document.querySelectorAll(q).length)",
      returnByValue: true
    }).catch(() => null)
    console.error('Sidebar, main, input, agents, dialogs', state?.result.value, 'requests', model.requests.length)
  }
  const log = join(profile, 'Logs', 'main.log')
  if (existsSync(log)) console.error('Lifecycle', readFileSync(log, 'utf8').trim().split('\n').slice(-14).map(l => l.split(' ')[1]))
  const daemonLog = join(profile, 'data', 'daemon.log')
  if (existsSync(daemonLog)) {
    const failures = readFileSync(daemonLog, 'utf8').match(/(?:\w*Error: [^\r\n]+|E[A-Z_]{4,})/g) ?? []
    console.error('Daemon failures', failures.filter(l => !/token|secret|key|auth/i.test(l)).slice(-4).map(l => l.slice(0, 130)))
  }
  if (!cdp) console.error(startup.split('\n').filter(l => !/token|ws:|secret|keychain/i.test(l)).slice(-10).join('\n'))
  throw error
} finally {
  cdp?.sock.close()
  model.chiudi()
  if (app && app.exitCode === null) app.kill()
  try {
    await stopDaemon()
    assert.equal(leggiTentativiLocali(profile).length, 0)
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 })
  }
}
