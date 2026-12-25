import assert from 'node:assert/strict'
import { join } from 'node:path'
import { avviaSonda } from './lib/sonda.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { preparaDeterministica } from './lib/scene.mjs'

const s = await avviaSonda({ prefix: 'sandbot-reassign', foglioGalleria: true })
const model = modelloFinto()
let porta
try {
  ;({ porta } = await s.avvia())
  const { ctx } = await preparaDeterministica(s, { providerPort: await model.avvia() })
  const [, first, next] = ctx.others
  await s.rpc(`saveProvider({ id:'homun-local', name:'Locale', kind:'homun-local', baseUrl:'', enabled:true })`)
  await s.rpc(`updateAgent(${JSON.stringify(next.id)}, {providerId:'homun-local',model:'qwen3.5-4b'})`)
  await s.viewport(1100, 800)
  await s.clicRigaBarra(ctx.teamName, { team: true })
  await s.attendi("document.querySelector('form textarea')?.placeholder?.startsWith('Scrivi al team')")
  model.mode = 'tools'
  model.script.push({toolCalls:[{name:'post_to_group',args:{text:'@' + first.name + ' verifica il totale di 40 + 2.'}}]}, {toolCalls:[{name:'pass',args:{}}]})
  await s.scrivi('form textarea', 'Controlla il totale della proposta.')
  await s.clic('mission-start')
  await s.scrivi('[data-testid="mission-criteria"]', 'Calcola il totale')
  await s.scrivi('[data-testid="mission-source"]', 'Proposta A')
  await s.scrivi('[data-testid="mission-excerpt"]', '40 + 2')
  await s.clicTesto('Avvia missione')
  await s.attendiTestid('mission-reassign')
  const current = async () => (await s.rpc(`groupMessages(${ctx.group.id})`)).filter(m => m.mission).at(-1).mission
  const before = await current()
  assert.deepEqual(before.blockedAssignment.replacements, [next.id])
  const button = 'document.querySelector(\'[data-testid="mission-reassign"]\')'
  await s.eval(`${button}.scrollIntoView({block:'center'});return true`)
  const key = async (key, code, modifiers = 0) => {
    for (const type of ['keyDown','keyUp']) await s.tasto({type,key,code:key,windowsVirtualKeyCode:code,modifiers})
  }
  const { x, y } = await s.centro(`document.querySelector('[data-testid="mission-ledger"]')`)
  for (const type of ['mousePressed','mouseReleased']) await s.mouse({type,x,y,button:'left',clickCount:1})
  await s.attendi(`document.querySelector('[data-testid="mission-ledger"]').getAttribute('aria-expanded') === 'true'`)
  await key('Tab',9,8)
  assert.ok(await s.eval(`return document.activeElement === ${button}`))
  const shot = async name => {
    if (!process.env.P1_SHOTS) return
    await s.assesta()
    await s.cattura(join(process.env.P1_SHOTS, name + '.png'))
    assert.equal(s.hover().ultima.esito, 'ok')
  }
  await shot('light')
  await s.tema('scuro')
  await shot('dark')
  assert.ok(await s.eval(`return document.activeElement === ${button}`))
  for (const type of ['rawKeyDown','keyUp']) await s.tasto({type,key:' ',code:'Space',windowsVirtualKeyCode:32})
  // No integrated model is installed in this profile. A second denial must stay blocked.
  await s.attendiTesto('Nessun altro specialista autorizzato con il modello integrato.')
  const after = await current()
  assert.equal(after.root, before.root)
  assert.deepEqual(after.sources, before.sources)
  assert.equal(after.result, null)
  assert.equal(after.calls, before.calls)
  assert.equal(after.blockedAssignment.from, next.id)
  assert.deepEqual(after.delegations.map(d => d.status), ['denied','denied'])
  await shot('blocked')
  console.log('PASS keyboard reassignment, unavailable local model, same mission and sources')
} catch (e) {
  console.error(await s.eval('return document.body.innerText.slice(-950)').catch(() => 'no page'))
  throw e
} finally {
  model.chiudi()
  const clean = await s.fine({ porta })
  assert.deepEqual(clean.cartelleRimaste, [])
  assert.deepEqual(clean.tentativiLocali, [])
  assert.deepEqual(clean.llamaDellaCorsa, [])
}
