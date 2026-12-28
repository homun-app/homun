// Offline E1. Choose one move from the actual draft, never from a turn number.
// Run with each initial variant after a desktop build.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { avviaSonda } from './lib/sonda.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { preparaDeterministica } from './lib/scene.mjs'

const variant = process.argv[2]
assert.ok(['client', 'amount'].includes(variant))
const initial = variant === 'client' ? 'Beta, 400 EUR' : 'Alfa, 410 EUR'
const brief = 'Prepara una proposta per Alfa per 400 EUR. Solo bozza.'
const move = draft => {
  if (draft.includes('Beta,')) return 'Sostituisci Beta con Alfa'
  if (draft.includes('410 EUR')) return 'Sostituisci 410 con 400'
  throw Error('No supported correction')
}
const s = await avviaSonda({ prefix: 'sandbot-adaptive', foglioGalleria: true })
let revising = false
const model = modelloFinto({ inspectMessages(messages) {
  if (model.script.length) return
  const prompt = messages.filter(m => m.role === 'user').at(-1)?.content ?? ''
  let text = initial
  if (revising) {
    const edit = /Sostituisci (\w+) con (\w+) e aggiungi codice ([a-f0-9-]+)/.exec(prompt)
    if (edit) text = initial.replace(edit[1], edit[2]) + ' ' + edit[3]
  }
  model.script.push({ toolCalls: [{ name: 'post_to_group', args: { text: 'FINAL: ' + text } }] },
    { toolCalls: [{ name: 'pass', args: {} }] })
} })
model.mode = 'tools'
let porta
try {
  ;({ porta } = await s.avvia())
  const { ctx } = await preparaDeterministica(s, { providerPort: await model.avvia() })
  await s.viewport(1100, 800)
  await s.clicRigaBarra(ctx.teamName, { team: true })
  await s.attendi(`document.querySelector('form textarea')?.placeholder?.startsWith('Scrivi alla squadra')`)
  await s.scrivi('form textarea', brief)
  await s.clic('composer-add'); await s.clic('mission-start')
  await s.scrivi('[data-testid="mission-criteria"]', 'Cliente e importo')
  // «Avvia missione» sits behind «Altre scelte», the switches behind «Verifica tu»
  await s.clic('mission-more')
  await s.clicTesto('Avvia missione')
  const rows = async () => (await s.rpc(`groupMessages(${ctx.group.id})`)).filter(m => m.mission).map(m => m.mission)
  const cards = "document.querySelectorAll('[data-testid=team-mission]')"
  const review = n => s.attendi(`${cards}.length === ${n} && ${cards}[${n-1}].innerText.includes('Da verificare')`, { entro: 20000 })
  await review(1)
  const [first] = await rows()
  assert.equal(first.state, 'review')
  const code = randomUUID()
  const feedback = move(first.result) + ' e aggiungi codice ' + code
  assert.ok(model.requests.some(r => r.lastUser.includes(brief)))
  const before = model.requests.length
  await s.clicTesto('Contesta')
  await s.scrivi('[aria-label="Correzione"]', feedback)
  revising = true
  await s.clicTesto('Invia correzione')
  await review(2)
  const [old, current] = await rows()
  assert.equal(old.state, 'revised')
  assert.equal(current.previous, first.root)
  assert.equal(current.state, 'review')
  assert.notEqual(current.version, first.version)
  const prompt = model.requests.slice(before).find(r => r.lastUser.includes(feedback))?.lastUser
  assert.ok(prompt?.includes(brief) && prompt.indexOf(brief) < prompt.indexOf(feedback))
  const valid = draft => draft.trim() === 'Alfa, 400 EUR ' + code
  assert.ok(!valid(first.result))
  assert.ok(valid(current.result), current.result)
  await s.clicTesto('Verifica tu')
  assert.ok(await s.eval(`return [...${cards}[1].querySelectorAll('button')].find(b => b.innerText === 'Accetta consegna')?.disabled`))
  console.log(variant, 'correction received, retained constraint, stale draft rejected, approval pending')
} finally {
  model.chiudi()
  const clean = await s.fine({ porta })
  assert.deepEqual(clean.cartelleRimaste, [])
  assert.deepEqual(clean.tentativiLocali, [])
  assert.deepEqual(clean.llamaDellaCorsa, [])
}
