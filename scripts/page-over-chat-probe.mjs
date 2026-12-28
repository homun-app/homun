// A page over the chat: the keyboard never reaches the chat below, what was being written is still there after,
// and a request that arrives meanwhile is seen and decided from «Da approvare».
// The model, the bots' computer and its browser are fake.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { avviaSonda } from './lib/sonda.mjs'
import { preparaDeterministica } from './lib/scene.mjs'

const s = await avviaSonda({ prefix: 'sandbot-page-over' })
const cli = join(s.data, 'container.sh')
writeFileSync(cli, '#!/bin/sh\nif [ "$1" = "--version" ]; then echo "container 1.7.1-fake"; exit 0; fi\necho "[]"\n', { mode: 0o755 })
Object.assign(s.env, { HOMUN_CONTAINER_PATH: cli, SANDBOT_TEST_FAKE_BROWSER_MCP: join(import.meta.dirname, 'fake-browser-mcp.mjs') })
const shots = resolve(import.meta.dirname, '..', 'docs', 'catture', 'page-over-chat')
mkdirSync(shots, { recursive: true })
let open
const covered = new Promise((r) => { open = r })
const steps = [
  { tool: 'browser', args: { action: 'open', url: 'https://spa.example/prenota' } },
  { tool: 'browser_type', args: { ref: 'e4', text: 'rossi@example.com', submit: true } }
]
const trace = []
let called = null
const model = createServer((req, res) => {
  let body = ''
  req.on('data', (c) => { body += c })
  req.on('end', async () => {
    if (req.method === 'GET') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ id: 'finto' }] })); return }
    const last = JSON.stringify(JSON.parse(body).messages.at(-1)?.content ?? '')
    const again = last.includes('Call it again') && called
    const next = !body.includes('prenota-tavolo') ? { text: 'ok' } : again || steps.shift() || { text: 'Il nome è nel modulo.' }
    if (next.tool) { called = next; await covered }
    trace.push(`${last.slice(0, 300)} -> ${next.tool ?? next.text}`)
    const part = (delta, finish = null) => res.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: 'finto', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`)
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    if (next.tool) {
      part({ role: 'assistant', tool_calls: [{ index: 0, id: `call_${trace.length}`, type: 'function', function: { name: next.tool, arguments: JSON.stringify(next.args) } }] })
      part({}, 'tool_calls')
    } else { part({ role: 'assistant', content: next.text }); part({}, 'stop') }
    res.end('data: [DONE]\n\n')
  })
})
await new Promise((r) => model.listen(0, '127.0.0.1', r))

let porta
let failures = 0
const check = async (name, run) => {
  try { await run(); console.log('OK ', name) } catch (e) { failures += 1; console.log('KO ', name, '—', String(e?.message ?? e).slice(0, 400)) }
}
const press = async (key, code, n) => { for (const type of ['rawKeyDown', 'keyUp']) await s.tasto({ type, key, code, windowsVirtualKeyCode: n, nativeVirtualKeyCode: n }) }
const nav = (name) => s.eval(`[...document.querySelectorAll('aside button')].find((b) => b.innerText.trim().startsWith(${JSON.stringify(name)})).click(); return true`)
const FIELD = '[data-testid="chat-area"] form textarea'
const covers = `document.querySelector('[data-testid="chat-area"]').inert`
const lit = `[...document.querySelectorAll('aside [aria-current]')].filter((e) => e.getAttribute('aria-current') !== 'false').length`
const tour = async (n) => {
  const places = []
  for (let i = 0; i < n; i++) {
    await press('Tab', 'Tab', 9)
    places.push(await s.eval(`const a = document.activeElement; return a?.closest('[data-testid="chat-area"]') ? 'chat' : a?.closest('[data-testid="library-panel"]') ? 'page' : 'elsewhere'`))
  }
  return places
}
try {
  ;({ porta } = await s.avvia())
  const { ctx } = await preparaDeterministica(s, { providerPort: model.address().port })
  await s.rpc(`settingsSet('sandbox.engine', 'apple-container')`)
  await s.viewport(1440, 900)
  await s.attendi(`!!document.querySelector(${JSON.stringify(FIELD)})`)
  await s.scrivi(FIELD, 'prenota-tavolo: prenota per due su https://spa.example/prenota')
  await s.eval(`document.querySelector(${JSON.stringify(FIELD)}).focus(); return true`)
  await press('Enter', 'Enter', 13)
  await s.attendi(`document.querySelector(${JSON.stringify(FIELD)}).value === ''`, { entro: 8_000, motivo: 'sent' })
  await s.scrivi(FIELD, 'Bozza a metà')

  await check('a document open: the chat is covered, and Tab never enters it', async () => {
    await nav('Libreria')
    await s.attendi(`!!document.querySelector('[data-testid^="library-open-"]')`, { entro: 10_000, motivo: 'the documents' })
    await s.eval(`document.querySelector('[data-testid^="library-open-"]').click(); return true`)
    await s.attendi(`!!document.querySelector('[data-testid="library-request"]')`, { entro: 10_000, motivo: 'a document' })
    assert.equal(await s.eval(`return ${covers}`), true)
    const places = await tour(70)
    assert.ok(places.includes('page'), 'Tab never reached the page')
    assert.equal(places.filter((p) => p === 'chat').length, 0, places.join(' '))
  })
  await check('a document: grey until something is written', async () => {
    assert.equal(await s.eval(`return document.querySelector('[data-testid="library-send"]').disabled`), true)
  })
  await s.cattura(join(shots, '1-document.png'))

  await check('a request arrives while the chat is covered: it is counted, seen and decided', async () => {
    open()
    await s.attendi(`(await window.sandbot.listAgents()).some((a) => a.status === 'waiting-approval')`, { entro: 40_000, motivo: 'the request' }).catch(() => undefined)
    await s.attendi(`/\\d/.test([...document.querySelectorAll('aside button')].find((b) => b.innerText.trim().startsWith('Da approvare')).innerText)`, { entro: 20_000, motivo: 'the number beside «Da approvare»' })
    await nav('Da approvare')
    await s.attendi(`!!document.querySelector('[data-testid="approvals-center-card"]')`, { entro: 10_000, motivo: 'the request in the centre' })
    assert.equal(await s.eval(`return ${covers}`), true)
    await s.cattura(join(shots, '2-request.png'))
    await s.eval(`[...document.querySelectorAll('[data-testid="approvals-center-card"] button')].find((b) => /^Consenti/.test(b.innerText.trim())).click(); return true`)
    await s.attendi(`!document.querySelector('[data-testid="approvals-center-card"]')`, { entro: 10_000, motivo: 'the request gone' })
  })
  await check('back in the chat: the text half written is there, and the bot went on', async () => {
    await s.eval(`document.querySelector('[data-testid="approvals-center"] [data-testid="page-back"], [data-testid="approvals-center"] header button')?.click(); return true`)
    await s.attendi(`!${covers}`, { entro: 3_000, motivo: 'back' }).catch(() => nav(ctx.mainName))
    await s.attendi(`!${covers}`, { entro: 8_000, motivo: 'the chat free again' })
    assert.equal(await s.eval(`return document.querySelector(${JSON.stringify(FIELD)}).value`), 'Bozza a metà')
    // the scripted model never proves the booking: the chat may say so instead of its words
    await s.attendi(`(await window.sandbot.listAgents()).every((a) => a.status === 'idle') && /Il nome è nel modulo|Non ho potuto verificare/.test(document.querySelector('[data-testid="chat-area"]').innerText)`, { entro: 30_000, motivo: 'the end of the job' })
    assert.ok(await s.eval(`return ${lit}`) <= 1, 'two rows lit')
  })
  await s.cattura(join(shots, '3-back.png'))
} catch (e) {
  failures += 1
  console.log('ERROR', e?.stack ?? e, '\n', s.appLog().slice(-2000))
} finally {
  if (failures) console.log('ASKED\n' + trace.join('\n'), '\nCHAT\n', await s.eval(`return document.querySelector('[data-testid="chat-area"]').innerText`).catch(String), await s.eval(`return (await window.sandbot.listAgents()).map((a) => [a.name, a.status])`).catch(String))
  await s.fine({ porta })
  model.close()
}
console.log(failures ? `KO: ${failures}` : 'OK: all')
process.exit(failures ? 1 : 0)
