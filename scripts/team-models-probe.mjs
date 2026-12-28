// Models approved on a bot for team work, on a disposable profile with a loopback model:
// choose one with the settings page, then a mission asks before the paid call and reports it.
import assert from 'node:assert/strict'
import { createServer, request } from 'node:http'
import { join } from 'node:path'
import { avviaSonda } from './lib/sonda.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { preparaDeterministica } from './lib/scene.mjs'

const s = await avviaSonda({ prefix: 'sandbot-team-models', foglioGalleria: true })
const model = modelloFinto()
let porta, cloud
try {
  ;({ porta } = await s.avvia())
  const port = await model.avvia()
  const { ctx } = await preparaDeterministica(s, { providerPort: port })
  const [, member] = ctx.others
  // An Ollama whose only model runs in its cloud: reachable on loopback, yet paid and remote.
  cloud = createServer((req, res) => {
    if (req.url.startsWith('/api/')) {
      res.setHeader('content-type', 'application/json')
      return res.end(JSON.stringify(req.url.endsWith('/show') ? { capabilities: ['tools'] } : { models: [{ name: 'advanced:cloud', digest: 'synthetic' }] }))
    }
    req.pipe(request({ host: '127.0.0.1', port, path: req.url, method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res) }))
  })
  await new Promise(done => cloud.listen(0, '127.0.0.1', done))
  await s.rpc(`saveProvider(${JSON.stringify({ id: 'nuvola', name: 'Nuvola', kind: 'ollama', baseUrl: `http://127.0.0.1:${cloud.address().port}`, enabled: true })})`)
  await s.rpc(`settingsSet('providers.modelPrices', {nuvola:{'advanced:cloud':{input:10,output:40}}})`)
  const saved = () => s.rpc(`settingsGet('agent.teamModels.${member.id}', null)`)
  const shot = async (name, selector) => {
    if (!process.env.P1_SHOTS) return
    for (const tema of ['chiaro', 'scuro']) {
      await s.tema(tema)
      await s.eval(`document.querySelector('${selector}').scrollIntoView({block:'center'});return true`)
      await s.assesta()
      await s.cattura(join(process.env.P1_SHOTS, `${name}-${tema}.png`))
    }
    await s.tema('chiaro')
  }
  await s.viewport(1100, 800)

  for (const type of ['rawKeyDown', 'keyUp']) await s.tasto({ type, key: ',', code: 'Comma', windowsVirtualKeyCode: 188, nativeVirtualKeyCode: 188, modifiers: 4 })
  await s.attendi("!!document.querySelector('[role=dialog] nav button')")
  await s.clicTesto(member.name, "document.querySelector('[role=dialog] nav')", { esatto: false })
  // off until the saved choice is read: a click before that does nothing
  await s.attendi("document.querySelector('[data-testid=bot-team-choose]')?.disabled === false")
  await s.clic('bot-team-choose')
  await s.attendiTestid('bot-team-add')
  await shot('empty', '[data-testid=bot-team-models]')
  await s.clic('bot-team-add')
  const option = "Array.from(document.querySelectorAll('[role=option]')).find(e=>e.textContent.includes('advanced:cloud'))"
  await s.scrivi('[data-slot=model-select-popover] input', 'advanced')
  await s.attendi('!!' + option)
  await shot('picker', '[data-testid=bot-team-models]')
  await s.eval(`${option}.click();return true`)
  await s.attendiTestid('bot-team-model')
  assert.deepEqual(await saved(), { routes: [{ providerId: 'nuvola', model: 'advanced:cloud' }], cap: 0.2 })
  const row = await s.eval("return document.querySelector('[data-testid=bot-team-model]').innerText")
  for (const text of ['Il testo dell’incarico esce dal Mac', 'A pagamento']) assert.ok(row.includes(text), row)
  await shot('chosen', '[data-testid=bot-team-models]')
  await assert.rejects(s.rpc(`settingsSet('agent.teamModels.${member.id}', {routes:[{providerId:'homun-local',model:'x'}],cap:0.2})`))
  for (const type of ['rawKeyDown', 'keyUp']) await s.tasto({ type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await s.attendi("!document.querySelector('[role=dialog]')")

  await s.clicRigaBarra(ctx.teamName, { team: true })
  await s.attendi("document.querySelector('form textarea')?.placeholder?.startsWith('Scrivi alla squadra')")
  model.mode = 'tools'
  model.script.push({ toolCalls: [{ name: 'post_to_group', args: { text: '@' + member.name + ' verifica il totale di 40 + 2.' } }] }, { toolCalls: [{ name: 'pass', args: {} }] })
  await s.scrivi('form textarea', 'Controlla il totale della proposta.')
  await s.clic('composer-add'); await s.clic('mission-start')
  await s.scrivi('[data-testid="mission-criteria"]', 'Calcola il totale')
  // «Avvia missione» sits behind «Altre scelte»
  await s.clic('mission-more')
  await s.clicTesto('Avvia missione')
  const mission = async () => (await s.rpc(`groupMessages(${ctx.group.id})`)).filter(m => m.mission).at(-1).mission
  await s.attendiTestid('mission-escalation')
  await s.attendiTesto('chiede di usare', { esatto: false })
  assert.deepEqual((await mission()).escalations.map(e => [e.status, e.reason]), [['asked', 'unavailable']])
  const before = model.requests.length
  await shot('asked', '[data-testid=mission-escalation]')
  assert.equal(model.requests.length, before, 'nothing leaves before the answer')
  model.script.push({ text: 'Il totale è 42.', usage: { prompt_tokens: 300, completion_tokens: 20, total_tokens: 320 } }, { toolCalls: [{ name: 'post_to_group', args: { text: 'Totale verificato: 42.' } }] }, { toolCalls: [{ name: 'pass', args: {} }] })
  await s.clicTesto('Consenti una volta')
  await s.attendiTesto('è passato a', { esatto: false })
  await s.attendi(`(await window.sandbot.groupMessages(${ctx.group.id})).some(m=>m.text==='Il totale è 42.')`, { entro: 20_000 })
  const after = await mission()
  assert.equal(after.escalations[0].cost, (300 * 10 + 20 * 40) / 1e6)
  assert.deepEqual([after.escalations[0].status, after.delegations[0].status], ['used', 'delivered'])
  await shot('used', '[data-testid=mission-escalation]')
  console.log('PASS model approved on the bot, question before the paid call, cost shown after it', after.escalations[0].cost)
} catch (e) {
  console.error(await s.eval('return document.body.innerText.slice(-1500)').catch(() => 'no page'))
  if (process.env.P1_SHOTS) await s.screenshotRaw?.().catch(() => undefined)
  throw e
} finally {
  cloud?.close()
  model.chiudi()
  const clean = await s.fine({ porta })
  assert.deepEqual(clean.cartelleRimaste, [])
  assert.deepEqual(clean.tentativiLocali, [])
  assert.deepEqual(clean.llamaDellaCorsa, [])
}
