// The right column of a team with bots at work: who works, one bot from inside, and a message written
// to one bot alone, which stays out of the team chat; the small live screen under a job that runs.
// The model is fake and answers by bot; the bots' computer, its browser and its screen are fake too.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { avviaSonda } from './lib/sonda.mjs'
import { preparaDeterministica } from './lib/scene.mjs'

const s = await avviaSonda({ prefix: 'sandbot-team-column' })
// the screens of the live screen probe: one child for each socket
const sockets = mkdtempSync(join(tmpdir(), 'rfb-'))
const screenServer = async (name) => {
  const child = spawn(process.execPath, [join(import.meta.dirname, 'fase-schermo-vivo-probe.mjs'), '--rfb-server', join(sockets, name)], { stdio: ['pipe', 'pipe', 'inherit'] })
  const waits = new Map()
  let rest = ''
  const next = (t) => new Promise((r, no) => { const end = setTimeout(() => no(new Error(`screen server: no «${t}»`)), 10_000); waits.set(t, (v) => { clearTimeout(end); r(v) }) })
  child.stdout.on('data', (d) => {
    const lines = (rest + d).split('\n'); rest = lines.pop()
    for (const l of lines) { const v = JSON.parse(l); waits.get(v.t)?.(v); waits.delete(v.t) }
  })
  const ask = (c, t = c) => { const p = next(t); child.stdin.write(JSON.stringify({ c }) + '\n'); return p }
  await next('listening')
  return { stats: () => ask('stats'), peakStart: () => child.stdin.write('{"c":"peak-start"}\n'), peak: async () => (await ask('peak-stop', 'peak')).max, stop: () => child.kill() }
}
const view = await screenServer('vnc-view.sock')
const control = await screenServer('vnc-control.sock')
const cli = join(s.data, 'container.sh')
writeFileSync(cli, '#!/bin/sh\nif [ "$1" = "--version" ]; then echo "container 1.7.1-fake"; exit 0; fi\necho "[]"\n', { mode: 0o755 })
Object.assign(s.env, { HOMUN_CONTAINER_PATH: cli, SANDBOT_TEST_FAKE_SCREEN_SOCKET: sockets, SANDBOT_TEST_FAKE_BROWSER_MCP: join(import.meta.dirname, 'fake-browser-mcp.mjs') })
const shots = resolve(import.meta.dirname, '..', 'docs', 'catture', 'team-column')
mkdirSync(shots, { recursive: true })
const LEAD = 'Homun', BOT = 'Ricerche', OTHER = 'Scrittura'
const seen = []
const script = []
const called = new Map()
const trace = []
const model = createServer((req, res) => {
  let body = ''
  req.on('data', (c) => { body += c })
  req.on('end', async () => {
    if (req.method === 'GET') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ id: 'finto' }] })); return }
    const who = [LEAD, BOT, OTHER].find((n) => body.includes(`You are ${n}`)) ?? '?'
    seen.push({ who, body })
    const messages = JSON.parse(body).messages
    const last = JSON.stringify(messages.at(-1)?.content ?? '')
    const asked = JSON.stringify(messages.filter((m) => m.role === 'user').at(-1)?.content ?? '')
    // in a team a bot is heard only through post_to_group; `pass` closes its turn
    // a tool that was only made available is called again, as the app asks
    const again = last.includes('Call it again') && called.get(who)
    const at = again ? -1 : script.findIndex((x) => x.who === who && asked.includes(x.when))
    const next = again || (at < 0 ? last.includes('only valid inside group turns') ? { text: '' } : { tool: 'pass', args: {} } : script.splice(at, 1)[0])
    if (next.tool) called.set(who, next)
    trace.push(`${who} · ${asked.slice(-160)} · ${last.slice(0, 160)} -> ${next.tool ?? next.text}`)
    await next.wait
    const part = (delta, finish = null) => res.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: 'finto', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`)
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    if (next.tool) {
      part({ role: 'assistant', tool_calls: [{ index: 0, id: `call_${seen.length}`, type: 'function', function: { name: next.tool, arguments: JSON.stringify(next.args) } }] })
      part({}, 'tool_calls')
    } else { part({ role: 'assistant', content: next.text }); part({}, 'stop') }
    res.end('data: [DONE]\n\n')
  })
})
await new Promise((r) => model.listen(0, '127.0.0.1', r))
const gate = () => { let open; const wait = new Promise((r) => { open = r }); return { wait, open } }

let porta
let failures = 0
const check = async (name, run) => {
  try { await run(); console.log('OK ', name) } catch (e) { failures += 1; console.log('KO ', name, '—', String(e?.message ?? e).slice(0, 400)) }
}
const shot = async (name) => {
  for (const theme of ['chiaro', 'scuro']) { await s.tema(theme); await s.assesta(); await s.cattura(join(shots, `${name}-${theme}.png`)) }
  await s.tema('chiaro')
}
const column = `document.querySelector('[data-testid="members-panel"]')`
const has = (scope, text, entro = 30_000) => s.attendi(`(${scope}?.innerText ?? '').includes(${JSON.stringify(text)})`, { entro, motivo: `«${text}»` })
const send = async (selector, text) => {
  await s.scrivi(selector, text)
  await s.eval(`document.querySelector(${JSON.stringify(selector)}).focus(); return true`)
  for (const type of ['rawKeyDown', 'keyUp']) await s.tasto({ type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
}
const enter = async (name) => {
  // who is done sits in a closed group
  await s.eval(`if (!${column}.innerText.includes(${JSON.stringify(name)})) document.querySelector('[data-testid="team-group-done"] button').click(); return true`)
  await has(column, name)
  await s.eval(`[...document.querySelectorAll('[data-testid="team-member"] button')].find((b) => b.innerText.includes(${JSON.stringify(name)}))?.click(); return true`)
  await s.attendiTestid('team-agent')
}
const besides = `[data-testid="members-panel"] textarea`
const requests = (who, text) => seen.filter((r) => r.who === who && r.body.includes(text))
try {
  ;({ porta } = await s.avvia())
  const { ctx } = await preparaDeterministica(s, { providerPort: model.address().port })
  const [, bot] = ctx.others
  await s.rpc(`updateAgent(${JSON.stringify(ctx.mainBot.id)}, ${JSON.stringify({ name: LEAD })})`)
  await s.rpc(`settingsSet('sandbox.mode', 'box')`)
  await s.rpc(`settingsSet('sandbox.engine', 'apple-container')`)
  await s.viewport(1440, 900)
  await s.eval(`[...document.querySelectorAll('aside [data-group] [data-testid="row-name"]')].find((x) => x.textContent.trim() === ${JSON.stringify(ctx.teamName)}).closest('button').click(); return true`)
  await s.attendi(`!!document.querySelector('main form textarea')`)
  if (!await s.eval(`return !!${column}`)) await s.eval(`document.querySelector('button[aria-label="Mostra il pannello della squadra"]').click(); return true`)
  await s.attendiTestid('team-overview')

  const job = gate()
  const ask = { agentId: bot.id, text: 'orari-musei: controlla gli orari di sabato del Museo Egizio e della GAM.' }
  script.push({ who: LEAD, when: 'prepara-sabato', tool: 'send_to_agent', args: ask })
  script.push({ who: LEAD, when: 'risposta=', tool: 'post_to_group', args: { groupId: ctx.group.id, text: 'Sabato mattina Museo Egizio dalle 9, nel pomeriggio la GAM.' } })
  script.push({ who: BOT, when: 'orari-musei', text: 'Il Museo Egizio apre alle 9 e chiude alle 18:30. La GAM apre alle 10.', wait: job.wait })

  await check('centre: only who coordinates answers', async () => {
    await send('main form textarea', 'prepara-sabato: organizza la giornata di sabato')
    await s.attendi(`document.querySelectorAll('[data-testid="team-group-working"] [data-testid="team-member"]').length > 0`, { entro: 40_000, motivo: 'a bot at work' })
    await has(`document.querySelector('[data-testid="team-group-working"]')`, BOT)
    assert.equal(requests(OTHER, 'prepara-sabato').length, 0, 'the other bot was asked too')
    await shot('1-at-work')
  })
  const small = `document.querySelector('[data-testid="team-group-working"] .panel-branch')`
  await check('live screen: small, under the job that runs, one connection, and it does not hold the browser', async () => {
    const before = await view.stats()
    assert.equal(before.connections, 0, 'connected with the browser closed')
    await s.rpc(`screenOpen(${JSON.stringify(bot.id)}, 'view')`)
    view.peakStart()
    await s.attendi(`(await window.sandbot.screenStatus(${JSON.stringify(bot.id)})).browser === 'running'`, { entro: 30_000, motivo: 'the browser on' })
    await s.attendi(`!!${small}?.querySelector('canvas')`, { entro: 20_000, motivo: 'the small screen' })
    const box = await s.eval(`const r = ${small}.querySelector('button').getBoundingClientRect(); return { w: r.width, h: r.height }`)
    // the screen of the bot is 1280 x 960: whole, without bands or cuts (mockups of 29 December 2026)
    assert.ok(Math.abs(box.w / box.h - 1280 / 960) < 0.05, `shape ${JSON.stringify(box)}`)
    await s.attendi(`(() => { const c = ${small}?.querySelector('canvas'); if (!c) return false; const p = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data; return Math.max(p[0], p[1], p[2]) > 150 })()`, { entro: 10_000, motivo: 'the colour of the screen' })
    await new Promise((r) => setTimeout(r, 2500))
    assert.equal(await view.peak(), 1, 'more than one connection')
    const status = await s.rpc(`screenStatus(${JSON.stringify(bot.id)})`)
    assert.ok(status.browser === 'running' && !status.held, JSON.stringify(status))
    await shot('1-live-screen')
  })
  await check('inside: what it was asked, by whom, and that it is at work', async () => {
    await enter(BOT)
    await has(column, 'orari-musei')
    await has(column, `Da ${LEAD}, che coordina`)
    await shot('2-inside-at-work')
    job.open()
    await has(column, 'chiude alle 18:30')
    await has(`document.querySelector('main')`, 'nel pomeriggio la GAM', 40_000)
  })
  await check('inside: a message to one bot stays in its column', async () => {
    await has(column, `Può leggerlo anche ${LEAD}`)
    script.push({ who: BOT, when: 'solo-a-te', tool: 'post_to_group', args: { text: 'Biglietto ridotto: 11 euro.' } })
    await send(besides, 'solo-a-te: quanto costa il ridotto?')
    await has(column, 'Biglietto ridotto: 11 euro.')
    await has(column, 'solo-a-te')
    const centre = await s.eval(`return document.querySelector('main').innerText`)
    assert.ok(!centre.includes('solo-a-te') && !centre.includes('11 euro'), 'the private words are in the team chat')
    assert.equal(await s.eval(`return document.querySelector(${JSON.stringify(besides)}).value`), '', 'the field kept the text')
    await shot('3-inside-private')
  })
  await check('the coordinator can read it, another bot cannot', async () => {
    script.push({ who: LEAD, when: 'poi-tu', tool: 'post_to_group', args: { text: 'Ne tengo conto.' } }, { who: OTHER, when: 'poi-tu', tool: 'post_to_group', args: { text: 'Scrivo io.' } })
    await send('main form textarea', 'poi-tu: riassumi')
    await has(`document.querySelector('main')`, 'Ne tengo conto.')
    assert.ok(requests(LEAD, 'poi-tu').some((r) => r.body.includes('solo-a-te')), 'the coordinator did not get it')
    await s.eval(`${column}.querySelector('button[aria-label="Torna indietro"]').click(); return true`)
    await s.attendiTestid('team-overview')
    await enter(OTHER)
    assert.ok(!(await s.eval(`return ${column}.innerText`)).includes('solo-a-te'), 'shown in the column of another bot')
    await send(besides, 'poi-tu: una riga')
    await has(column, 'Scrivo io.')
    assert.ok(requests(OTHER, 'poi-tu').every((r) => !r.body.includes('solo-a-te') && !r.body.includes('11 euro')), 'another bot got the private words')
  })
  await check('stop: only that bot stops', async () => {
    const long = gate()
    script.push({ who: OTHER, when: 'lungo', tool: 'post_to_group', args: { text: 'non deve arrivare' }, wait: long.wait })
    await send(besides, 'lungo: scrivi tutto')
    await s.attendi(`!!${column}.querySelector('button[aria-label="Interrompi"], button[aria-label="Ferma"]')`, { entro: 20_000, motivo: 'the stop button' })
    await s.eval(`${column}.querySelector('button[aria-label="Interrompi"], button[aria-label="Ferma"]').click(); return true`)
    await s.attendi(`(await window.sandbot.listAgents()).every((a) => a.status === 'idle' || a.status === 'offline')`, { entro: 20_000, motivo: 'everyone idle' })
    long.open()
    assert.ok(!(await s.eval(`return ${column}.innerText`)).includes('non deve arrivare'))
  })
  await check('back, computer tab, and the column closes', async () => {
    await s.eval(`${column}.querySelector('button[aria-label="Torna indietro"]').click(); return true`)
    await s.attendiTestid('team-overview')
    await shot('4-idle')
    await s.clic('bot-panel-close')
    await s.attendi(`!${column}`)
    await s.eval(`document.querySelector('button[aria-label="Mostra il pannello della squadra"]').click(); return true`)
    await s.attendiTestid('team-overview')
  })
  // last: in the closed bench a second window may never open
  await check('live screen: it leaves for its own window and comes back', async () => {
    const job = gate()
    script.push({ who: BOT, when: 'ancora-uno', tool: 'post_to_group', args: { text: 'Finito.' }, wait: job.wait })
    await enter(BOT)
    await send(besides, 'ancora-uno: controlla')
    await s.eval(`${column}.querySelector('button[aria-label="Torna indietro"]').click(); return true`)
    await s.attendi(`!!${small}?.querySelector('canvas')`, { entro: 20_000, motivo: 'the small screen' })
    await s.eval(`${small}.querySelector('button[aria-label="Stacca in una finestra"]').click(); return true`)
    await s.attendi(`(await window.sandbot.pipState()).open === true`, { entro: 20_000, motivo: 'the window' })
    await s.attendi(`!${small}?.querySelector('canvas')`, { entro: 10_000, motivo: 'the small screen gone' })
    await s.rpc('pipClose()')
    await s.attendi(`!!${small}?.querySelector('canvas')`, { entro: 20_000, motivo: 'the small screen back' })
    job.open()
  })
} catch (e) {
  failures += 1
  console.log('ERROR', e?.stack ?? e, '\n', s.appLog().slice(-2000))
} finally {
  if (failures) {
    console.log('ASKED\n' + trace.join('\n'))
    for (const g of await s.rpc('listGroups()').catch(() => [])) console.log('SAID', JSON.stringify(await s.rpc(`groupMessages(${g.id})`).catch((e) => String(e)), null, 1).slice(0, 9000))
    console.log('BOTS', JSON.stringify(await s.rpc('listAgents()').then((l) => l.map((a) => [a.name, a.status])).catch((e) => String(e))))
  }
  await s.fine({ porta })
  model.close(); view.stop(); control.stop()
  rmSync(sockets, { recursive: true, force: true })
}
console.log(failures ? `KO: ${failures}` : 'OK: all')
process.exit(failures ? 1 : 0)
