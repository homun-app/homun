import assert from 'node:assert/strict'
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
  await s.attendi(`document.querySelector('form textarea')?.placeholder?.startsWith('Scrivi al team')`)
  await s.scrivi('form textarea', 'Prepara una proposta per Alfa. Brief A, 10 ore a 40 euro. Solo bozza.')
  await s.clic('mission-start')
  await s.attendiTestid('mission-criteria')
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
  await s.clicAria('Consenti turni agli altri membri attuali del team')
  await shot('brief')
  model.requests.length = 0
  answer('Bozza per Alfa. 10 ore × 40 € = 400 €. «10 ore a 40 euro» [Brief A].')
  const started = Date.now()
  await s.clicTesto('Avvia missione')
  await s.attendiTestid('team-mission')
  const last = `[...document.querySelectorAll('[data-testid="team-mission"]')].at(-1)`
  const review = () => s.attendi(`${last}?.innerText.includes('Da verificare')`, { entro: 20000, motivo: 'consegna verificabile' })
  await s.attendi(`${last}?.innerText.includes('Manca la citazione')`, { entro: 20000 })
  assert.ok(await s.eval(`return !${last}.innerText.includes('Accetta consegna')`))
  await s.clicAria('Indica il totale in euro')
  const coverage = i => s.eval(`return ${last}.querySelector('[data-testid="mission-coverage-${i}"]').innerText`)
  assert.match(await coverage(0), /Riferimenti presenti 1\/1/)
  assert.match(await coverage(1), /Riferimenti presenti 0\/1[\s\S]*Manca la citazione/)
  assert.ok(await s.eval(`return ${last}.innerText.includes('Criteri confermati 1/2')`))
  await shot('missing')
  const proposalMs = Date.now() - started
  assert.ok(model.requests.some(r => r.lastUser.includes('Cita il brief')))
  assert.ok(model.requests.some(r => r.lastUser.includes('calcola il totale')))
  await s.attendiTestid('mission-plan')
  assert.equal(await s.eval(`return document.querySelector('${plan}').value`), 'Leggi il brief e calcola il totale.')
  await s.scrivi(plan, 'Controlla la fonte prima della consegna.')
  await s.scrivi('[aria-label="Correzione"]', 'Aggiungi il riferimento al brief.')
  model.script.length = 0
  answer('Bozza per Alfa. Fonte «10 ore a 40 euro» [Brief A]. «Solo bozza» [Contratto B]. 10 ore × 40 € = 400 €.')
  await s.clicTesto('Invia correzione')
  await s.attendi(`document.querySelectorAll('[data-testid="team-mission"]').length === 2`)
  await review()
  assert.ok(model.requests.some(r => r.lastUser.includes('Aggiungi il riferimento')))
  await s.eval(`${last}.scrollIntoView({block:'center'}); return true`)
  assert.ok(await s.eval(`return [...${last}.querySelectorAll('[role="switch"]')].length === 2 && [...${last}.querySelectorAll('[role="switch"]')].every(x => x.getAttribute('aria-checked') === 'false')`))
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
  const messages = await s.rpc(`groupMessages(${ctx.group.id})`)
  const missions = messages.filter(m => m.mission).map(m => m.mission)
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
  await s.clic('mission-start')
  await s.scrivi('[data-testid="mission-criteria"]', 'Soglia strettamente superiore al 5%\nSegnala le basi a zero')
  model.script.length = 0
  answer('{"above":["A"],"atLimit":["B"],"unchanged":["C"],"added":["D"],"removed":["E"],"zeroBase":["F"],"ambiguous":[]}')
  const listStart = Date.now()
  await s.clicTesto('Avvia missione')
  await s.attendi(`document.querySelectorAll('[data-testid="team-mission"]').length === 3`)
  await review()
  assert.ok(await s.eval(`return ${last}.innerText.includes("Verifica manuale")`))
  const priceMs = Date.now() - listStart
  const data = await s.rpc(`groupMessages(${ctx.group.id})`)
  const lastResult = data.filter(m => m.mission).at(-1).mission
  assert.deepEqual(JSON.parse(lastResult.result), expected)
  assert.ok(model.requests.some(r => r.lastUser.includes('A,Carta,106.00') && r.lastUser.includes('F,Campione,0.00')))
  assert.equal(lastResult.plan, null)
  assert.equal(lastResult.citation, null)
  assert.ok(lastResult.calls > 0)
  assert.ok(await s.eval(`return [...document.querySelectorAll('[data-testid="team-mission"]')].every(x => x.scrollWidth <= x.clientWidth+1)`))
  await s.scrivi('form textarea', 'Prepara la sintesi della riunione del team.')
  await s.clic('mission-start')
  await s.scrivi('[data-testid="mission-criteria"]', 'Elenca le decisioni')
  await shot('request')
  model.requests.length = 0
  model.script.length = 0
  model.script.push({ text: '1. Leggi il verbale. 2. Elenca le decisioni.' })
  await s.clicTesto('Chiedi un piano')
  await s.attendi(`${last}?.innerText.includes('Piano da confermare')`, { entro: 20000 })
  assert.equal(model.requests.length, 1)
  assert.deepEqual(model.requests[0].tools, [])
  assert.equal(await s.eval(`return document.querySelector('${plan}').value`), '1. Leggi il verbale. 2. Elenca le decisioni.')
  await s.eval(`${last}.scrollIntoView({block:'center'}); return true`)
  await shot('proposal')
  await s.scrivi(plan, 'Leggi il verbale e separa le decisioni dalle proposte.')
  answer('Decisione confermata. Proposta ancora aperta.')
  await s.clicTesto('Conferma e avvia')
  await review()
  assert.ok(model.requests.slice(1).some(r => r.lastUser.includes('separa le decisioni')))
  const planned = (await s.rpc(`groupMessages(${ctx.group.id})`)).filter(m => m.mission).at(-1).mission
  assert.equal(planned.plan, 'Leggi il verbale e separa le decisioni dalle proposte.')
  assert.ok(planned.calls >= 2)
  console.log('Planning, user edit and execution OK')
  console.log('First draft ms', { proposalMs, priceMs })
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
