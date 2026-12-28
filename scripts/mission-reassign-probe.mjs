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
  await s.attendi("document.querySelector('form textarea')?.placeholder?.startsWith('Scrivi alla squadra')")
  model.mode = 'tools'
  model.script.push({toolCalls:[{name:'post_to_group',args:{text:'@' + first.name + ' verifica il totale di 40 + 2.'}}]}, {toolCalls:[{name:'pass',args:{}}]})
  await s.scrivi('form textarea', 'Controlla il totale della proposta.')
  await s.clic('composer-add'); await s.clic('mission-start')
  await s.scrivi('[data-testid="mission-criteria"]', 'Calcola il totale')
  // the sources sit behind «Altre scelte», the ledger behind «Dettagli»
  await s.clic('mission-more')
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
  await s.clic('mission-details')
  const { x, y } = await s.centro(`document.querySelector('[data-testid="mission-ledger"]')`)
  for (const type of ['mousePressed','mouseReleased']) await s.mouse({type,x,y,button:'left',clickCount:1})
  await s.attendi(`document.querySelector('[data-testid="mission-ledger"]').getAttribute('aria-expanded') === 'true'`)
  // the line that opens «Dettagli» comes between the ledger and the reassignment
  await key('Tab',9,8)
  assert.ok(await s.eval(`return document.activeElement?.textContent?.trim() === 'Dettagli'`))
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
  // No integrated model is installed in this profile, so the second specialist is denied too.
  // Since 4b011a420 the coordinator then finishes alone instead of leaving the mission stuck.
  await s.attendi(`(await window.sandbot.groupMessages(${ctx.group.id})).some(m => m.mission?.delegations.length === 2 &&
    m.mission.state !== 'working' && m.mission.calls > ${before.calls})`, { entro: 20_000, motivo: 'coordinator closing turn' })
  const after = await current()
  assert.equal(after.root, before.root)
  assert.deepEqual(after.sources, before.sources)
  assert.deepEqual(after.delegations.map(d => [d.member, d.status]).sort(), [[first.id,'denied'],[next.id,'denied']].sort())
  assert.equal(after.blockedAssignment, undefined)
  assert.deepEqual(after.escalations, [])
  await shot('closing')
  console.log('PASS keyboard reassignment, unavailable local model, coordinator finishes alone on the same mission and sources')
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
