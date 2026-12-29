// What the settings pages write, read back from the store of a disposable profile:
// vault, prices, bot, team and saved consents; then the keyboard, a narrow window and the dark theme.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { avviaSonda } from './lib/sonda.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { impostazioni, preparaDeterministica } from './lib/scene.mjs'

const s = await avviaSonda({ prefix: 'sandbot-settings-saves', foglioGalleria: true })
const model = modelloFinto()
const shots = resolve(import.meta.dirname, '..', 'docs', 'catture', 'settings-saves')
mkdirSync(shots, { recursive: true })
let porta, cloud
let failures = 0
const dialog = `document.querySelector('[role="dialog"]')`
const check = async (name, run) => {
  try { await run(); console.log('OK ', name) } catch (e) { failures += 1; console.log('KO ', name, '—', String(e?.message ?? e).slice(0, 300)) }
}
const shot = async (name) => {
  for (const theme of ['chiaro', 'scuro']) { await s.tema(theme); await s.assesta(); await s.cattura(join(shots, `${name}-${theme}.png`)) }
  await s.tema('chiaro')
}
const leave = (selector) => s.eval(`document.querySelector(${JSON.stringify(selector)}).dispatchEvent(new FocusEvent('focusout', { bubbles: true })); return true`)
const choose = (selector, value) => s.eval(`const el = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('change', { bubbles: true })); return true`)
const until = async (read, ok, what) => {
  const end = Date.now() + 6000
  let last
  while (Date.now() < end) { last = await read(); if (ok(last)) return last; await new Promise((r) => setTimeout(r, 100)) }
  throw new Error(`${what}: ${JSON.stringify(last)?.slice(0, 200)}`)
}
const press = async (key, code, vk, modifiers = 0) => { for (const type of ['rawKeyDown', 'keyUp']) await s.tasto({ type, key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers }) }
try {
  ;({ porta } = await s.avvia())
  const { ctx } = await preparaDeterministica(s, { providerPort: await model.avvia() })
  const [, bot] = ctx.others
  // An Ollama on loopback whose only model runs in its cloud and reasons: it has a price and more than one level.
  cloud = createServer((req, res) => {
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(req.url.endsWith('/show') ? { capabilities: ['tools', 'thinking'], thinking: { values: ['low', 'high', false], default: 'low' } } : { models: [{ name: 'advanced:cloud', digest: 'synthetic' }] }))
  })
  await new Promise((done) => cloud.listen(0, '127.0.0.1', done))
  await s.rpc(`saveProvider(${JSON.stringify({ id: 'nuvola', name: 'Nuvola', kind: 'ollama', baseUrl: `http://127.0.0.1:${cloud.address().port}`, enabled: true })})`)
  await s.rpc(`settingsSet('providers.modelPrices', {nuvola:{'advanced:cloud':{input:10,output:40}}})`)
  await s.rpc('listModels("nuvola")')
  await s.rpc(`updateAgent('${bot.id}', {model:'advanced:cloud',providerId:'nuvola'})`)
  const db = new DatabaseSync(join(s.data, 'data', 'sandbot.db'))
  db.exec('PRAGMA busy_timeout = 5000')
  db.prepare("INSERT INTO grants(tool, target, created_at, agent_id, routines) VALUES('comando_mac', 'git status', ?, ?, 0)").run(Date.now(), bot.id)
  db.close()
  await s.viewport(1280, 800)

  await check('vault: a login is saved and only its name comes back', async () => {
    await impostazioni('Cassaforte')(s)
    await s.clic('vault-add-login')
    await s.scrivi('#vault-login-name', 'Prova')
    await s.scrivi('#vault-login-sites', 'https://prova.example')
    await s.scrivi('#vault-login-user', 'utente-finto')
    await s.scrivi('#vault-login-password', 'parola-finta')
    await s.clicTesto('Salva', `document.querySelector('[data-testid="vault-form"]')`)
    const items = await until(() => s.rpc('vaultItems()'), (v) => JSON.stringify(v).includes('"Prova"'), 'login not saved')
    assert.ok(!JSON.stringify(items).includes('parola-finta'), 'the password came back to the page')
    assert.ok(!(await s.eval(`return ${dialog}.innerText`)).includes('parola-finta'))
  })
  await check('usage: a price is saved', async () => {
    await s.clicTesto('Uso e costi', `document.querySelector('[role="dialog"] nav')`)
    await s.attendiTestid('price-row')
    await s.eval(`document.querySelector('[data-testid="price-row"] button').click(); return true`)
    await s.attendi(`!!document.querySelector('#price-input')`)
    await s.scrivi('#price-input', '3')
    await s.scrivi('#price-output', '9')
    await s.clic('price-save')
    await until(() => s.rpc(`settingsGet('providers.modelPrices', {})`), (v) => JSON.stringify(v).includes('"output":9'), 'price not saved')
  })
  await check('consents: «also in routines» is shown and saved', async () => {
    await s.clicTesto('Approvazioni', `document.querySelector('[role="dialog"] nav')`)
    await s.attendiTestid('grant-routines')
    await shot('consents')
    await s.clic('grant-routines')
    await until(() => s.rpc('grantsList()'), (v) => v.some((g) => g.target === 'git status' && g.routines === 1), 'choice not saved')
  })
  await check('bot: the reasoning level is saved', async () => {
    // teams and bots of the Settings bar stand under titles that start folded
    await s.eval(`document.querySelectorAll('#sandbot-settings-nav [aria-expanded="false"]').forEach((b) => b.click()); return true`)
    await s.attendi(`!document.querySelector('#sandbot-settings-nav [aria-expanded="false"]')`)
    // by its accessible name: the title above says «Bot» too
    const row = JSON.stringify(`#sandbot-settings-nav [aria-label=${JSON.stringify(`Impostazioni del bot · ${bot.name}`)}]`)
    await s.attendi(`!!document.querySelector(${row})`)
    await s.eval(`document.querySelector(${row}).click(); return true`)
    await s.attendiTestid('bot-reasoning')
    const level = await s.eval(`return [...document.querySelector('[data-testid="bot-reasoning"]').options].map((o) => o.value).find((v) => v !== 'default')`)
    assert.ok(level, 'only the default level is offered')
    await choose('[data-testid="bot-reasoning"]', level)
    await until(() => s.rpc('listAgents()'), (v) => v.find((a) => a.id === bot.id)?.thinking === level, 'level not saved')
    await shot('bot')
  })
  await check('bot: a wrong amount says so and leaves the saved one', async () => {
    const before = await s.rpc(`settingsGet('agent.teamModels.${bot.id}', null)`)
    await s.scrivi('#team-cap', 'tanto')
    await leave('#team-cap')
    await s.attendi(`!!document.querySelector('#team-cap-error')`)
    await s.eval(`document.querySelector('#team-cap').scrollIntoView({ block: 'center' }); return true`)
    await shot('bot-cap')
    assert.deepEqual(await s.rpc(`settingsGet('agent.teamModels.${bot.id}', null)`), before)
    await s.scrivi('#team-cap', '0,35')
    await leave('#team-cap')
    await until(() => s.rpc(`settingsGet('agent.teamModels.${bot.id}', null)`), (v) => v?.cap === 0.35, 'amount not saved')
  })
  await check('team: the description is saved', async () => {
    await s.clicTesto('Weekend Torino', `document.querySelector('[role="dialog"] nav')`, { esatto: false })
    await s.scrivi('[data-testid="team-description"]', 'Organizza i fine settimana')
    await leave('[data-testid="team-description"]')
    await until(() => s.rpc('listGroups()'), (v) => v.some((g) => g.description === 'Organizza i fine settimana'), 'description not saved')
    await shot('team')
  })
  await check('narrow: nothing leaves the window, and the column opens from its button', async () => {
    await s.viewport(760, 700)
    if (!await s.eval(`return !!${dialog}`)) await impostazioni('Generali')(s)
    await s.assesta()
    const wide = await s.eval(`return document.documentElement.scrollWidth - innerWidth`)
    assert.ok(wide <= 0, `${wide} px out of the window`)
    await s.clicAria('Apri il menu')
    await s.attendi(`document.querySelector('[role="dialog"] nav button').getBoundingClientRect().right > 0`)
    await shot('narrow')
    await s.viewport(1280, 800)
  })
  await check('keyboard: ⌘, opens, Esc closes', async () => {
    if (await s.eval(`return !!${dialog}`)) { await press('Escape', 'Escape', 27); await s.assesta(); if (await s.eval(`return !!${dialog}`)) await press('Escape', 'Escape', 27) }
    await s.attendi(`!${dialog}`)
    await press(',', 'Comma', 188, 4)
    await s.attendi(`!!document.querySelector('[role="dialog"] nav button')`)
    await press('Escape', 'Escape', 27)
    await s.attendi(`!${dialog}`)
  })
  console.log(failures ? `CONTROLLI FALLITI: ${failures}` : 'tutti i controlli verdi')
} finally {
  model.chiudi()
  cloud?.close()
  await s.fine({ porta })
}
process.exit(failures ? 1 : 0)
