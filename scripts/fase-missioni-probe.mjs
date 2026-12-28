import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { missionLatency } from './lib/mission-latency.mjs'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { avviaSonda } from './lib/sonda.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { preparaDeterministica } from './lib/scene.mjs'

const s = await avviaSonda({ prefix: 'sandbot-missioni', foglioGalleria: true })
const model = modelloFinto()
const shot = async name => {
  if (!process.env.P1_SHOTS) return
  await s.assesta()
  await s.cattura(join(process.env.P1_SHOTS, name + '.png'))
  assert.equal(s.hover().ultima.esito, 'ok', s.hover().ultima.motivo ?? name)
}
const answer = text => {
  model.mode = 'tools'
  model.script.push({ toolCalls: [{ name: 'post_to_group', args: { text: 'FINAL: ' + text } }] }, { toolCalls: [{ name: 'pass', args: {} }] })
}
let porta
try {
  ;({ porta } = await s.avvia())
  const { ctx } = await preparaDeterministica(s, { providerPort: await model.avvia() })
  await s.viewport(1100, 800)
  await s.clicRigaBarra(ctx.teamName, { team: true })
  await s.attendi(`document.querySelector('form textarea')?.placeholder?.startsWith('Scrivi alla squadra')`)
  await s.scrivi('form textarea', 'Prepara una proposta per Alfa. Brief A, 10 ore a 40 euro. Solo bozza.')
  await s.clic('composer-add'); await s.clic('mission-start')
  await s.attendiTestid('mission-criteria')
  // the sources, the plan and «Avvia missione» sit behind «Altre scelte»
  await s.clic('mission-more')
  await s.scrivi('[data-testid="mission-criteria"]', 'Indica il totale in euro\nCita il brief di partenza')
  await s.scrivi('[data-testid="mission-source"]', 'Brief A')
  await s.scrivi('[data-testid="mission-excerpt"]', '10 ore a 40 euro')
  const target = async (i, index) => s.eval(`
    const select = document.querySelector('[data-testid="mission-target-${i}"]')
    select.value = String(${index})
    select.dispatchEvent(new Event('change', {bubbles:true}))
    return true`)
  await target(0, 0)
  const original = 'local-only-513\n10 ore a 40 euro'
  const selectDocument = async text => s.eval(`
    const input = document.querySelector('[data-testid="mission-document"] input')
    const files = new DataTransfer()
    files.items.add(new File([${JSON.stringify(text)}], 'Originale-A.txt', {type:'text/plain'}))
    input.files = files.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
    return true`)
  await selectDocument(original)
  await s.attendi("document.body.innerText.includes('Estratto trovato')")
  await s.clicTesto('Aggiungi fonte')
  await s.attendiTestid('mission-source-1')
  await s.scrivi('[data-testid="mission-source-1"]', 'Contratto B')
  await s.attendiTestid('mission-target-1')
  await target(1, 1)
  await s.scrivi('[data-testid="mission-excerpt-1"]', 'Solo bozza')
  await s.clicTesto('Fine')
  const plan = '[data-testid="mission-plan"]'
  await s.scrivi(plan, 'Leggi il brief e calcola il totale.')
  await s.clicAria('Consenti turni agli altri membri attuali della squadra')
  await shot('brief')
  model.requests.length = 0
  answer('Bozza per Alfa. 10 ore × 40 € = 410 €. «10 ore a 40 euro» [Brief A].')
  const proposal = missionLatency(text => text.includes('10 ore × 40 € = 400 €') &&
    text.includes('«10 ore a 40 euro» [Brief A]') && text.includes('«Solo bozza» [Contratto B]'))
  const observe = async observer => {
    const row = (await s.rpc(`groupMessages(${ctx.group.id})`)).filter(m => m.mission).at(-1)
    let acceptance
    if (row.mission.state === 'accepted') {
      const profile = new DatabaseSync(s.db, { readOnly:true })
      try {
        acceptance = profile.prepare(`SELECT r.root, r.version, r.reviewed_at AS at
          FROM mission_reviews r JOIN team_missions m ON m.root=r.root AND m.approved_message=r.version
          WHERE r.root=? AND r.decision='accepted' AND m.state='accepted'`).get(row.id)
      } finally { profile.close() }
    }
    return observer.observe(row, Date.now(), acceptance)
  }
  await s.clicTesto('Avvia missione')
  await s.attendiTestid('team-mission')
  const last = `[...document.querySelectorAll('[data-testid="team-mission"]')].at(-1)`
  const review = () => s.attendi(`${last}?.innerText.includes('Da verificare')`, { entro: 20000, motivo: 'consegna verificabile' })
  await s.attendi(`${last}?.innerText.includes('Manca la citazione')`, { entro: 20000 })
  const incomplete = await observe(proposal)
  assert.equal(incomplete.state, 'incomplete')
  assert.equal(incomplete.validMs, null)
  assert.ok(await s.eval(`return !${last}.innerText.includes('Accetta consegna')`))
  // «Verifica tu» opens the switches and the proofs of every row
  await s.clicTesto('Verifica tu')
  await s.clicTesto('Vai al prossimo criterio')
  assert.equal(await s.eval("return document.activeElement.getAttribute('aria-label')"), 'Indica il totale in euro')
  await s.clicAria('Indica il totale in euro')
  assert.ok(await s.eval(`return ${last}.innerText.includes('Criteri da correggere 1/2')`))
  await s.clicAria('Correggi il criterio Indica il totale in euro')
  await s.attendiTesto('Criteri da correggere 2/2')
  await s.clicAria('Correggi il criterio Indica il totale in euro')
  await s.attendiTesto('Criteri da correggere 1/2')
  await s.clicAria('Indica il totale in euro')
  const coverage = i => s.eval(`return ${last}.querySelector('[data-testid="mission-coverage-${i}"]').innerText`)
  assert.match(await coverage(0), /Riferimenti presenti 1\/1/)
  assert.match(await coverage(1), /Riferimenti presenti 0\/1[\s\S]*Manca la citazione/)
  assert.ok(await s.eval(`return ${last}.innerText.includes('Criteri confermati 1/2')`))
  await shot('missing')
  assert.ok(model.requests.some(r => r.lastUser.includes('Cita il brief')))
  assert.ok(model.requests.some(r => r.lastUser.includes('calcola il totale')))
  await s.attendiTestid('mission-plan')
  assert.equal(await s.eval(`return document.querySelector('${plan}').value`), 'Leggi il brief e calcola il totale.')
  await s.scrivi(plan, 'Controlla la fonte prima della consegna.')
  await s.scrivi('[aria-label="Correzione"]', 'Aggiungi il riferimento al brief.')
  model.script.length = 0
  answer('Bozza per Alfa. 10 ore × 40 € = 400 €. «10 ore a 40 euro» [Brief A]. «Solo bozza» [Contratto B].')
  await s.clicTesto('Invia correzione')
  await s.attendi(`document.querySelectorAll('[data-testid="team-mission"]').length === 2`)
  await review()
  assert.ok((await observe(proposal)).validMs > incomplete.firstResponseMs)
  assert.ok(model.requests.some(r => r.lastUser.includes('Aggiungi il riferimento')))
  await s.clicTesto('Verifica tu', last)
  await s.eval(`${last}.scrollIntoView({block:'center'}); return true`)
  assert.ok(await s.eval(`return [...${last}.querySelectorAll('[role="switch"]')].length === 3 && [...${last}.querySelectorAll('[role="switch"]')].every(x => x.getAttribute('aria-checked') === 'false')`))
  await s.clicAria('Indica il totale in euro')
  assert.ok(await s.eval(`return [...${last}.querySelectorAll('button')].find(x => x.innerText === 'Accetta consegna')?.disabled`))
  await s.clicAria('Cita il brief di partenza')
  const blocked = () => s.eval(`return [...${last}.querySelectorAll('button')].find(x => x.innerText === 'Accetta consegna')?.disabled`)
  assert.ok(await blocked())
  await selectDocument(original + '!')
  await s.attendi("document.body.innerText.includes('Il file è diverso')")
  assert.ok(await blocked())
  await shot('changed')
  await selectDocument(original)
  await s.attendi("document.body.innerText.includes('Versione originale confermata')")
  assert.ok(await blocked())
  await s.attendiTesto('Valori rimossi o modificati')
  await s.eval(`${last}.querySelector('[data-testid="mission-diff"]').scrollIntoView({block:'center'});return true`)
  assert.ok(await s.eval(`return ${last}.querySelector('del')?.textContent === '410' && ${last}.querySelector('ins')?.textContent === '400'`))
  await shot('compare')
  await s.clicTesto('Chiudi confronto')
  assert.ok(await blocked())
  await s.clicTesto('Confronta versioni')
  await s.clicAria('Ho controllato le differenze')
  assert.equal(await blocked(), false)
  assert.ok(model.requests.every(r => !r.lastUser.includes('local-only-513') && !r.lastUser.includes('Originale-A.txt')))
  assert.match(await coverage(1), /Riferimenti presenti 1\/1/)
  assert.ok(await s.eval(`return ${last}.innerText.includes('Criteri confermati 2/2')`))
  assert.ok(model.requests.some(r => r.lastUser.includes('missingEvidence') && r.lastUser.includes('[Contratto B]')))
  await shot('review')
  await s.tema('scuro')
  await shot('dark')
  await s.clicTesto('Accetta consegna')
  await s.attendiTesto('Consegna accettata')
  const accepted = await observe(proposal)
  assert.ok(accepted.closedMs >= accepted.validMs && accepted.closedMs !== null)
  const messages = await s.rpc(`groupMessages(${ctx.group.id})`)
  const missions = messages.filter(m => m.mission).map(m => m.mission)
  assert.deepEqual(missions[1].revisionTargets, [1])
  assert.ok(model.requests.some(r => r.lastUser.includes('revisionTargets')))
  assert.deepEqual(missions.map(m => m.sources.map(source => source.criterion)), [[0, 1], [0, 1]])
  assert.ok(model.requests.some(r => r.lastUser.includes('«Solo bozza» [Contratto B]')))
  assert.deepEqual(missions.map(m => m.excerpt), ['10 ore a 40 euro', '10 ore a 40 euro'])
  assert.ok(model.requests.some(r => r.lastUser.includes('«10 ore a 40 euro» [Brief A]')))
  assert.deepEqual(missions.map(m => m.plan), ['Leggi il brief e calcola il totale.', 'Controlla la fonte prima della consegna.'])
  assert.deepEqual(missions.map(m => m.specialistCount), [0, 0])
  assert.deepEqual(missions[0].reviewedCriteria, [true, false])
  assert.ok(model.requests.some(r => r.lastUser.includes('userChecked')))
  assert.deepEqual(missions.map(m => m.state), ['revised', 'accepted'])
  await s.viewport(900, 760)
  const read = name => readFileSync(new URL('../eval/fixtures/listini/' + name, import.meta.url), 'utf8').trim()
  const expected = JSON.parse(read('atteso.json'))['dopo.csv']
  await s.scrivi('form textarea', 'Listino Beta. Classifica ogni SKU per variazione e segnala aumenti sopra il 5%.\nPrima\n' +
    read('prima.csv') + '\nDopo\n' + read('dopo.csv'))
  await s.clic('composer-add'); await s.clic('mission-start')
  await s.clic('mission-more')
  await s.scrivi('[data-testid="mission-criteria"]', 'Soglia strettamente superiore al 5%\nSegnala le basi a zero')
  model.script.length = 0
  answer('{"above":["A"],"atLimit":["B"],"unchanged":["C"],"added":["D"],"removed":["E"],"zeroBase":["F"],"ambiguous":[]}')
  const price = missionLatency(text => {
    assert.deepEqual(JSON.parse(text), expected)
    return true
  })
  await s.clicTesto('Avvia missione')
  await s.attendi(`document.querySelectorAll('[data-testid="team-mission"]').length === 3`)
  await review()
  const open = await observe(price)
  assert.ok(open.validMs !== null && open.closedMs === null)
  await s.clicTesto('Contesta')
  await s.attendiTesto('Criteri da correggere 2/2')
  await s.clicAria('Correggi il criterio Segnala le basi a zero')
  await s.attendiTesto('Criteri da correggere 1/2')
  await shot('selective')
  await s.clicTesto('Indietro')
  await s.clicTesto('Verifica tu', last)
  await s.attendiTesto('Accetta consegna')
  assert.ok(await s.eval(`return ${last}.innerText.includes("Verifica manuale")`))
  const data = await s.rpc(`groupMessages(${ctx.group.id})`)
  const lastResult = data.filter(m => m.mission).at(-1).mission
  assert.deepEqual(JSON.parse(lastResult.result), expected)
  assert.ok(model.requests.some(r => r.lastUser.includes('A,Carta,106.00') && r.lastUser.includes('F,Campione,0.00')))
  assert.equal(lastResult.plan, null)
  assert.equal(lastResult.citation, null)
  assert.ok(lastResult.calls > 0)
  assert.ok(await s.eval(`return [...document.querySelectorAll('[data-testid="team-mission"]')].every(x => x.scrollWidth <= x.clientWidth+1)`))
  await s.scrivi('form textarea', 'Prepara la sintesi della riunione del team.')
  await s.clic('composer-add'); await s.clic('mission-start')
  await s.clic('mission-more')
  await s.scrivi('[data-testid="mission-criteria"]', 'Elenca le decisioni')
  await shot('request')
  model.requests.length = 0
  model.script.length = 0
  model.script.push({ text: '1. Leggi il verbale. 2. Elenca le decisioni.' })
  await s.clicTesto('Chiedi un piano')
  await s.attendi(`${last}?.innerText.includes('Piano da confermare')`, { entro: 20000 })
  assert.equal(model.requests.length, 1)
  assert.deepEqual(model.requests[0].tools, [])
  // the plan is read as steps; «Modifica» opens the field
  await s.clicTesto('Modifica')
  assert.equal(await s.eval(`return document.querySelector('${plan}').value`), '1. Leggi il verbale. 2. Elenca le decisioni.')
  await s.eval(`${last}.scrollIntoView({block:'center'}); return true`)
  await shot('proposal')
  await s.scrivi(plan, 'Leggi il verbale e separa le decisioni dalle proposte.')
  const provider = (await s.rpc('listProviders()')).find(p => p.id === 'finto')
  const endpoint = baseUrl => s.rpc(`saveProvider(${JSON.stringify({ ...provider, baseUrl })})`)
  const pending = (await s.rpc(`groupMessages(${ctx.group.id})`)).filter(m => m.mission).at(-1).mission
  const confirm = { action: 'confirm-plan', root: pending.root, plan: 'Read the minutes' }
  await endpoint(provider.baseUrl + '/other')
  const refusal = await s.eval(`try {
    await window.sandbot.groupMission(${ctx.group.id}, ${JSON.stringify(confirm)})
    return ''
  } catch (error) { return String(error) }`)
  assert.match(refusal, /Mission model changed/)
  assert.equal(model.requests.length, 1)
  await endpoint(provider.baseUrl)
  const coordinator = (await s.rpc('listAgents()')).find(a => a.id === ctx.mainBot.id)
  const changeModel = patch => s.rpc(`updateAgent(${JSON.stringify(coordinator.id)}, ${JSON.stringify(patch)})`)
  await changeModel({ providerId: 'offline-unavailable', model: 'changed' })
  await s.clicTesto('Avvia')
  await s.attendi(`${last}?.innerText.includes('Ripristina il modello originale')`)
  assert.equal(model.requests.length, 1)
  assert.equal(await s.eval(`return document.querySelector('${plan}').value`), 'Leggi il verbale e separa le decisioni dalle proposte.')
  await s.eval(`${last}.scrollIntoView({block:'center'}); return true`)
  await shot('changed-model')
  await changeModel({ providerId: coordinator.providerId ?? null, model: coordinator.model ?? null })
  answer('Decisione confermata. Proposta ancora aperta.')
  await s.clicTesto('Avvia')
  await review()
  assert.ok(model.requests.slice(1).some(r => r.lastUser.includes('separa le decisioni')))
  const planned = (await s.rpc(`groupMessages(${ctx.group.id})`)).filter(m => m.mission).at(-1).mission
  assert.equal(planned.plan, 'Leggi il verbale e separa le decisioni dalle proposte.')
  assert.ok(planned.calls >= 2)
  console.log('Planning, user edit and execution OK')
  // A correct quotation cannot establish a correct conclusion.
  const calculation = missionLatency(text => text.includes('10 ore × 40 € = 400 €') &&
    text.includes('«10 ore a 40 euro» [Brief Alfa]'))
  await s.scrivi('form textarea', 'Prepara una proposta per Alfa. Solo bozza.')
  await s.clic('composer-add'); await s.clic('mission-start')
  await s.scrivi('[data-testid="mission-criteria"]', 'Calcola il compenso')
  await s.clic('mission-more')
  await s.scrivi('[data-testid="mission-source"]', 'Brief Alfa')
  await s.scrivi('[data-testid="mission-excerpt"]', '10 ore a 40 euro')
  await target(0, 0)
  model.script.length = 0
  answer('10 ore × 40 € = 410 €. «10 ore a 40 euro» [Brief Alfa].')
  await s.clicTesto('Avvia missione')
  await s.attendi(`document.querySelectorAll('[data-testid="team-mission"]').length === 5`)
  await review()
  const wrong = await observe(calculation)
  assert.ok(wrong.reviewMs !== null && wrong.validMs === null)
  const clickLast = text => s.eval(`const b = [...${last}.querySelectorAll('button')].find(x => x.innerText === ${JSON.stringify(text)})
    if (!b || b.disabled) throw Error('Action unavailable')
    b.click(); return true`)
  const calls = model.requests.length
  await clickLast('Verifica tu')
  await clickLast('Verifica bozza in locale')
  await s.attendi(`${last}.innerText.includes('Conclusione da correggere')`, { entro: 20000 })
  assert.equal(model.requests.length, calls)
  assert.ok(await blocked())
  assert.match(await coverage(0), /Riferimenti presenti 1\/1/)
  assert.ok(await s.eval(`return ${last}.innerText.includes('10 × 40 = 400')`))
  await s.eval(`${last}.scrollIntoView({block:'center'});return true`)
  await shot('quality-dark')
  await s.tema('chiaro')
  await shot('quality')
  await clickLast('Contesta')
  model.script.length = 0
  answer('10 ore × 40 € = 400 €. «10 ore a 40 euro» [Brief Alfa].')
  await clickLast('Invia correzione')
  await s.attendi(`document.querySelectorAll('[data-testid="team-mission"]').length === 6`)
  await review()
  assert.ok((await observe(calculation)).validMs > wrong.reviewMs)
  assert.ok(model.requests.some(r => r.lastUser.includes('flaggedCriteria')))
  await clickLast('Verifica tu')
  await clickLast('Verifica bozza in locale')
  await s.attendi(`${last}.innerText.includes('Controllo limitato')`, { entro: 20000 })
  assert.ok(await blocked())
  assert.ok(await s.eval(`return !${last}.innerText.includes('Conclusione da correggere')`))
  await s.clicAria('Calcola il compenso')
  await clickLast('Accetta consegna')
  await s.attendi(`${last}.innerText.includes('Consegna accettata')`)
  const corrected = await observe(calculation)
  assert.ok(corrected.closedMs !== null && corrected.closedMs >= corrected.validMs)
  // cost, delegations and the ledger sit behind «Dettagli»
  await s.eval(`${last}.querySelector('[data-testid="mission-details"]').click(); return true`)
  const ledger = `${last}.querySelector('[data-testid="mission-ledger"]')`
  await s.eval(`${ledger}.click();return true`)
  await s.attendi(`${ledger}.getAttribute('aria-expanded') === 'true'`)
  assert.equal(await s.eval(`return new Set([...${last}.querySelector('[data-testid="mission-costs"]').innerText.matchAll(/^#(\\d+) ·/gm)].map(m => m[1])).size`), 2)
  await s.eval(`${ledger}.scrollIntoView({block:'center'});return true`)
  assert.ok(await s.eval(`return ${last}.innerText.includes('Chiamate senza prezzo: 4')`))
  await shot('ledger')
  await s.tema('scuro')
  await shot('ledger-dark')
  // Seed only reviewer output in the disposable profile. Exercise real UI decisions and RPCs.
  await s.viewport(1100, 800)
  for (const [i, mode] of ['model', 'failed'].entries()) {
    const criterion = 'Verifica il mese ' + (i + 1)
    await s.scrivi('form textarea', 'Controlla la scadenza prevista per giugno.')
    await s.clic('composer-add'); await s.clic('mission-start')
    await s.clic('mission-more')
    await s.scrivi('[data-testid="mission-criteria"]', criterion)
    model.script.length = 0
    answer('Consegna prevista a giugno.')
    await s.clicTesto('Avvia missione')
    await s.attendi(`document.querySelectorAll('[data-testid="team-mission"]').length === ${7+i}`)
    await review()
    const current = async () => (await s.rpc(`groupMessages(${ctx.group.id})`)).filter(m => m.mission).at(-1).mission
    const { root, version } = await current()
    const checks = i ? [] : [{ criterion: 0, status: 'issue', evidence: 'giugno', reason: 'La data prevista è luglio.' }]
    const profile = new (await import('node:sqlite')).DatabaseSync(s.db)
    try {
      profile.prepare('INSERT INTO mission_quality(root,version,report) VALUES(?,?,?)').run(root, version, JSON.stringify({mode, checks}))
    } finally { profile.close() }
    await s.clicRigaBarra(ctx.mainName)
    await s.attendi('!document.querySelector(\'[data-testid="team-mission"]\')')
    await s.clicRigaBarra(ctx.teamName, { team: true })
    const label = i ? 'Verifica manualmente' : 'Contesta il giudizio'
    await s.attendiTesto(label)
    const count = model.requests.length
    await clickLast(label)
    await s.scrivi('textarea[aria-label="Passaggio della bozza"]', 'luglio')
    await s.attendiTesto('Passaggio assente in questa versione.')
    // «Accetta consegna» is not there before «Verifica tu»: it must never be there and enabled
    assert.notEqual(await blocked(), false)
    await s.scrivi('textarea[aria-label="Passaggio della bozza"]', 'giugno')
    await s.scrivi('textarea[aria-label="Motivo della decisione"]', 'Il brief indica giugno.')
    await s.eval(`${last}.querySelector('textarea').scrollIntoView({block:'center'});return true`)
    await shot('decision-' + mode)
    await clickLast('Registra decisione')
    // the decision is kept with the proofs, which «Verifica tu» opens
    await s.attendi(`!${last}.querySelector('textarea')`)
    await clickLast('Verifica tu')
    await s.attendiTesto(i ? 'Verifica manuale registrata' : 'Giudizio contestato')
    assert.ok(await blocked())
    await s.clicAria(criterion)
    await clickLast('Accetta consegna')
    await s.attendi(`${last}.innerText.includes('Consegna accettata')`)
    assert.equal((await current()).decisions[0].kind, i ? 'manual' : 'dispute')
    assert.equal(model.requests.length, count)
    await s.tema('chiaro')
  }
  console.log('Disputed and failed checks require evidence before a separate confirmation')
  console.log('Independent calculation and human decision OK')
  console.log('Mission latency ms', JSON.stringify({proposal:accepted,price:open,calculation:corrected}))
  console.log('P1 OK', missions.map(m => ({ state: m.state, calls: m.calls })))
} catch (e) {
  console.error(await s.eval('return document.body.innerText.slice(-650)').catch(() => 'no page'))
  console.error(model.requests.map(r => [r.lastUser.slice(0, 60), r.tools?.includes('post_to_group')]))
  throw e
} finally {
  model.chiudi()
  const clean = await s.fine({ porta })
  assert.deepEqual(clean.cartelleRimaste, [])
  assert.deepEqual(clean.tentativiLocali, [])
  assert.deepEqual(clean.llamaDellaCorsa, [])
}
