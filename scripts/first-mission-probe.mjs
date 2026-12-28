import assert from 'node:assert/strict'
import { join } from 'node:path'
import { avviaSonda } from './lib/sonda.mjs'
import { waitPidGone } from './lib/primo-avvio.mjs'
import { stopProbeDaemons } from './lib/probe-daemons.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'

// Drive onboarding and team creation through the UI. RPCs only read IDs
// for the fake model, inspect persisted results and request a normal quit.
const s = await avviaSonda({ prefix: 'sandbot-first-mission', envExtra: { USER: 'Demo' } })
const cleanUp = async (probe, porta) => {
  const clean = await probe.fine({ porta })
  assert.deepEqual(clean.cartelleRimaste, [])
  assert.deepEqual(clean.tentativiLocali, [])
  assert.deepEqual(clean.llamaDellaCorsa, [])
}
const prompts = []
const model = modelloFinto({ inspectMessages: messages => prompts.push(JSON.stringify(messages)) })
const shot = async name => {
  if (!process.env.P1_SHOTS) return
  await s.assesta()
  await s.cattura(join(process.env.P1_SHOTS, name + '.png'))
  assert.equal(s.hover().ultima.esito, 'ok', s.hover().ultima.motivo ?? name)
}
const guide = id => s.clic('guide-' + id)
const field = (id, value) => s.scrivi(`[data-testid="guide-${id}-input"]`, value)
let porta
try {
  const port = await model.avvia()
  model.mdText = 'Pronto. private-chat-314'
  ;({ porta } = await s.avvia())
  await s.viewport(1100, 800)
  await s.attendiTestid('guide-step-welcome')
  await field('name', 'Nanna')
  await guide('family-jelly')
  await guide('color-c3')
  await guide('continue')
  await guide('provider-others')
  await guide('other-openai-compatible')
  await field('baseurl', `http://127.0.0.1:${port}/v1`)
  await field('key', 'synthetic-only')
  await guide('key-probe')
  await s.attendiTestid('guide-probe-ok')
  await shot('model')
  await guide('continue')
  // The computer step is optional. This offline journey never prepares a VM.
  await s.attendi('!!document.querySelector("[data-testid=guide-step-computer], [data-testid=guide-step-approvals]")')
  if (await s.eval('return !!document.querySelector("[data-testid=guide-step-computer]")')) {
    await guide('skip')
  }
  await s.attendiTestid('guide-step-approvals')
  await guide('approvals-ask')
  await s.attendi('document.querySelector("[data-testid=guide-continue]").disabled === false')
  await guide('continue')
  await s.attendiTestid('guide-step-ready')
  await guide('continue')
  await s.attendi('!!document.querySelector("aside")')
  await s.attendiTestid('widget-option-posta')
  await shot('prima-chat')
  await s.clic('focus-dismiss')
  await s.clicAria('Nuovo')
  await s.scrivi('#sandbot-new-bot-name', 'Luna')
  await s.scrivi('[data-testid=bot-purpose]', 'Organizza il lavoro della squadra.')
  await shot('nuovo-bot')
  await s.clic('bot-next')
  await s.attendiTestid('shuffle-look')
  await shot('nuovo-bot-aspetto')
  await s.clic('bot-next')
  await s.attendiTestid('bot-role')
  const wizard = 'document.querySelector("[data-testid=new-bot]")'
  assert.equal(await s.eval(`return ${wizard}.querySelector('input:checked').value`), 'auto')
  await shot('nuovo-bot-permessi')
  await s.clicTesto('Accesso completo', wizard, { selector: 'label', esatto: false })
  await s.attendi(`!!${wizard}.querySelector('[role=switch]')`)
  assert.equal(await s.eval(`return ${wizard}.querySelector('[data-testid=bot-next]').disabled`), true)
  await s.clicTesto('Approva per me', wizard, { selector: 'label', esatto: false })
  await s.clicTesto('Indietro', wizard)
  await s.attendiTestid('shuffle-look')
  await s.clicTesto('Indietro', wizard)
  await s.attendiTestid('bot-purpose')
  assert.equal(await s.eval("return document.querySelector('[data-testid=bot-purpose]').value"), 'Organizza il lavoro della squadra.')
  await s.dueFrame()
  await s.eval("document.querySelector('#sandbot-new-bot-name').focus()")
  for (const type of ['keyDown', 'keyUp']) await s.tasto({ type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  await s.attendiTestid('shuffle-look')
  await s.clic('bot-next')
  await s.attendiTestid('bot-role')
  await s.clic('bot-next')
  await s.attendiTesto('private-chat-314')
  const agents = await s.rpc('listAgents()')
  assert.equal(agents.length, 2)
  const member = agents.find(a => a.name === 'Nanna')
  model.mode = 'tools'
  const call = (name, args) => ({ toolCalls: [{ name, args }] })
  model.script.push(call('find_tools', { group: 'bots' }),
    call('create_group', { name: 'Alfa', description: 'Solo bozze', memberIds: [member.id] }),
    { text: 'Squadra pronta.' })
  await s.invia('Crea il team Alfa con Nanna e te come coordinatrice, solo bozze.')
  await s.attendiTesto('Squadra pronta.')
  const groups = await s.rpc('listGroups()')
  assert.equal(groups.length, 1)
  if (!await s.eval(`return !!document.querySelector('aside nav')?.getClientRects().length`)) await s.clicAria('Apri la barra', { esatto: false })
  await s.clicRigaBarra('Alfa', { team: true })
  await s.attendi(`document.querySelector('form textarea')?.placeholder?.startsWith('Scrivi alla squadra')`)
  await s.scrivi('form textarea', 'Bozza Alfa, 10 ore a 40 euro. Nessun invio.')
  await s.clic('composer-add'); await s.clic('mission-start')
  await s.scrivi('[data-testid="mission-criteria"]', 'Indica il totale in euro')
  // the sources sit behind «Altre scelte»; the switches and «Accetta consegna» behind «Verifica tu»; the ledger behind «Dettagli»
  await s.clic('mission-more')
  await s.scrivi('[data-testid="mission-source"]', 'Brief A')
  await s.scrivi('[data-testid="mission-excerpt"]', '10 ore a 40 euro')
  assert.ok(prompts.some(p => p.includes('private-chat-314')))
  prompts.length = 0
  model.requests.length = 0
  model.script.push(call('post_to_group', { text: 'FINAL: Totale 400 €. «10 ore a 40 euro» [Brief A].' }), call('pass', {}))
  await s.clicTesto('Avvia missione')
  await s.attendiTesto('Da verificare')
  await s.clicTesto('Verifica tu')
  assert.ok(await s.eval(`return [...document.querySelectorAll('button')].find(x => x.innerText === 'Accetta consegna').disabled`))
  await s.clic('mission-details')
  await s.attendiTesto('Costo non disponibile')
  await s.clicTesto('Consuntivo')
  await s.attendiTesto('Chiamate senza prezzo: 2')
  await s.attendiTesto('Nessun token registrato')
  await s.attendi(`document.querySelector('[data-testid="mission-costs"]')?.innerText.includes('127.0.0.1 · finto · Chiamate: 2')`)
  assert.ok(await s.eval(`return !!document.querySelector('[data-testid="mission-costs"] span[title^="custom_"]')`))
  await shot('review')
  await s.clicAria('Indica il totale in euro')
  await s.clicTesto('Accetta consegna')
  await s.attendiTesto('Consegna accettata')
  const delivery = async probe => {
    const rows = await probe.rpc(`groupMessages(${groups[0].id})`)
    assert.equal(rows.length, 2)
    const mission = rows[0].mission
    assert.equal(mission.state, 'accepted')
    assert.equal(mission.version, rows[1].id)
    assert.equal(mission.result, 'Totale 400 €. «10 ore a 40 euro» [Brief A].')
    assert.equal(mission.calls, 2)
    assert.equal(mission.unknown, 2)
    assert.equal(mission.cost, null)
    return mission
  }
  const accepted = await delivery(s)
  assert.equal(model.requests.length, 2)
  assert.ok(prompts.every(p => !p.includes('private-chat-314')))
  assert.ok(prompts.some(p => p.includes('Indica il totale in euro')))
  for (const request of model.requests) {
    assert.ok(request.tools.includes('post_to_group'))
    for (const tool of ['memory', 'search_history', 'read_history', 'send_to_agent', 'spawn_subagent']) {
      assert.ok(!request.tools.includes(tool), tool)
    }
  }

  await s.eval('return await window.sandbot.testEmitQuit()', 3000).catch(() => undefined)
  assert.ok(await waitPidGone(s.pid))
  assert.equal((await stopProbeDaemons(s.prefix)).left, 0)
  // Reuse the original HOME, test data and fake key stores for both processes.
  const back = await avviaSonda({ prefix: 'sandbot-reopen-mission', envExtra: s.env })
  let debug
  try {
    debug = await back.avvia()
    await back.viewport(1100, 800)
    await back.attendi('!!document.querySelector("aside")')
    if (!await back.eval(`return !!document.querySelector('[data-testid="team-mission"]')`)) {
      if (!await back.eval(`return !!document.querySelector('aside nav')?.getClientRects().length`)) await back.clicAria('Apri la barra', { esatto: false })
      await back.clicRigaBarra('Alfa', { team: true })
    }
    await back.attendiTesto('Consegna accettata')
    assert.deepEqual(await delivery(back), accepted)
    assert.equal(model.requests.length, 2)
    if (process.env.P1_SHOTS) {
      await back.tema('scuro')
      await back.assesta()
      await back.cattura(join(process.env.P1_SHOTS, 'reopened.png'))
      assert.equal(back.hover().ultima.esito, 'ok', back.hover().ultima.motivo ?? 'reopened')
    }
  } finally {
    await cleanUp(back, debug?.porta)
  }
  console.log('Same profile, accepted delivery recovered, two unpriced calls, no replay')
} catch (e) {
  console.error(await s.eval('return document.body.innerText.slice(-650)').catch(() => 'no page'))
  throw e
} finally {
  model.chiudi()
  await cleanUp(s, porta)
}
console.log('First mission OK')
