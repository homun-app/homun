// The right column of a team with bots at work: who works, one bot from inside, and a message written
// to one bot alone, which stays out of the team chat. The model is fake and answers by bot.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { avviaSonda } from './lib/sonda.mjs'
import { preparaDeterministica } from './lib/scene.mjs'

const s = await avviaSonda({ prefix: 'sandbot-team-column' })
const shots = resolve(import.meta.dirname, '..', 'docs', 'catture', 'team-column')
mkdirSync(shots, { recursive: true })
const LEAD = 'Homun', BOT = 'Ricerche', OTHER = 'Scrittura'
const seen = []
const script = []
const model = createServer((req, res) => {
  let body = ''
  req.on('data', (c) => { body += c })
  req.on('end', async () => {
    if (req.method === 'GET') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ id: 'finto' }] })); return }
    const who = [LEAD, BOT, OTHER].find((n) => body.includes(`You are ${n}`)) ?? '?'
    seen.push({ who, body })
    const at = script.findIndex((x) => x.who === who && body.includes(x.when))
    const next = at < 0 ? { text: 'Va bene.' } : script.splice(at, 1)[0]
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
  await s.viewport(1440, 900)
  await s.eval(`[...document.querySelectorAll('aside [data-group] [data-testid="row-name"]')].find((x) => x.textContent.trim() === ${JSON.stringify(ctx.teamName)}).closest('button').click(); return true`)
  await s.attendi(`!!document.querySelector('main form textarea')`)
  if (!await s.eval(`return !!${column}`)) await s.eval(`document.querySelector('button[aria-label="Mostra il pannello della squadra"]').click(); return true`)
  await s.attendiTestid('team-overview')

  const job = gate()
  const ask = { agentId: bot.id, text: 'orari-musei: controlla gli orari di sabato del Museo Egizio e della GAM.' }
  // the relay of an unloaded tool is asked twice: the second time it runs
  for (let i = 0; i < 2; i++) script.push({ who: LEAD, when: 'prepara-sabato', tool: 'send_to_agent', args: ask })
  script.push({ who: LEAD, when: 'risposta=', text: 'Sabato mattina Museo Egizio dalle 9, nel pomeriggio la GAM.' })
  script.push({ who: BOT, when: 'orari-musei', text: 'Il Museo Egizio apre alle 9 e chiude alle 18:30. La GAM apre alle 10.', wait: job.wait })

  await check('centre: only who coordinates answers', async () => {
    await send('main form textarea', 'prepara-sabato: organizza la giornata di sabato')
    await s.attendi(`document.querySelectorAll('[data-testid="team-group-working"] [data-testid="team-member"]').length > 0`, { entro: 40_000, motivo: 'a bot at work' })
    await has(`document.querySelector('[data-testid="team-group-working"]')`, BOT)
    assert.equal(requests(OTHER, 'prepara-sabato').length, 0, 'the other bot was asked too')
    await shot('1-at-work')
  })
  await check('inside: what it was asked, by whom, and that it is at work', async () => {
    await enter(BOT)
    await has(column, 'orari-musei')
    await has(column, 'il coordinatore')
    await shot('2-inside-at-work')
    job.open()
    await has(column, 'chiude alle 18:30')
    await has(`document.querySelector('main')`, 'nel pomeriggio la GAM', 40_000)
  })
  await check('inside: a message to one bot stays in its column', async () => {
    await has(column, `Può leggerlo anche ${LEAD}`)
    script.push({ who: BOT, when: 'solo-a-te', text: 'Biglietto ridotto: 11 euro.' })
    await send(besides, 'solo-a-te: quanto costa il ridotto?')
    await has(column, 'Biglietto ridotto: 11 euro.')
    await has(column, 'solo-a-te')
    const centre = await s.eval(`return document.querySelector('main').innerText`)
    assert.ok(!centre.includes('solo-a-te') && !centre.includes('11 euro'), 'the private words are in the team chat')
    assert.equal(await s.eval(`return document.querySelector(${JSON.stringify(besides)}).value`), '', 'the field kept the text')
    await shot('3-inside-private')
  })
  await check('the coordinator can read it, another bot cannot', async () => {
    script.push({ who: LEAD, when: 'poi-tu', text: 'Ne tengo conto.' }, { who: OTHER, when: 'poi-tu', text: 'Scrivo io.' })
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
    script.push({ who: OTHER, when: 'lungo', text: 'non deve arrivare', wait: long.wait })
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
} catch (e) {
  failures += 1
  console.log('ERROR', e?.stack ?? e, '\n', s.appLog().slice(-2000))
} finally {
  await s.fine({ porta })
  model.close()
}
console.log(failures ? `KO: ${failures}` : 'OK: all')
process.exit(failures ? 1 : 0)
