// Run after a desktop build with node scripts/draft-save-probe.mjs.
// The send route is live inside the synthetic profile, but only reaches a
// local stdio recorder. A Save wired to Send must fail this probe.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { avviaSonda } from './lib/sonda.mjs'
import { preparaDeterministica } from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'
import { waitPidGone } from './lib/primo-avvio.mjs'
import { stopProbeDaemons } from './lib/probe-daemons.mjs'

const model = modelloFinto()
const local = ollamaFinto()
const prefix = 'sandbot-draft-save-' + process.pid
const original = 'Prima versione Alfa'
const recipient = 'demo@example.invalid'
const subject = 'Offerta'
const tool = 'mcp__ufficio__send_email'
const clean = async (probe, porta) => {
  const result = await probe.fine({ porta })
  assert.deepEqual(result.cartelleRimaste, [])
  assert.deepEqual(result.tentativiLocali, [])
  assert.deepEqual(result.llamaDellaCorsa, [])
  assert.doesNotMatch(probe.appLog(), /eccezione non catturata|uncaught exception/i)
}

let s, porta, db
try {
  const providerPort = await model.avvia()
  const url = await local.avvia()
  s = await avviaSonda({ prefix, envExtra: {
    SANDBOT_TEST_GALLERIA: '1', SANDBOT_TEST_LOCAL_LLM_URLS: 'ollama=' + url,
    ...(process.env.SANDBOT_ENGRAMMA_DIR && { SANDBOT_ENGRAMMA_DIR: process.env.SANDBOT_ENGRAMMA_DIR })
  } })
  ;({ porta } = await s.avvia())
  await s.viewport(1360, 840)
  await s.attendiTestid('guide-view', { entro: 25000 })
  const { ctx } = await preparaDeterministica(s, { providerPort })
  const agent = (await s.rpc('listAgents()')).find(a => a.name === ctx.mainName).id
  const calls = join(s.data, 'office.jsonl')
  writeFileSync(calls, '', { flag: 'wx' })
  const config = {
    id: 'srv-ufficio', name: 'ufficio', transport: 'stdio', command: process.execPath,
    args: [join(import.meta.dirname, 'fake-ufficio-mcp.mjs'), calls], enabled: true, enabledFor: ['*']
  }
  await s.rpc(`mcpSave(${JSON.stringify(config)})`)
  const connected = await s.rpc("mcpTest('srv-ufficio')")
  assert.ok(connected.ok && connected.tools.some(name => name.includes('send_email')))

  // Seed the pending decision only. Both edits use the actual desktop buttons.
  assert.equal(s.db, join(s.tmp, 'data', 'data', 'sandbot.db'))
  db = new DatabaseSync(s.db)
  db.exec('PRAGMA busy_timeout=5000')
  const args = { to: recipient, subject, body: original }
  const message = { type: 'draft', channel: 'email', ...args, via: { tool, args },
    fieldMap: { to: 'to', subject: 'subject', body: 'body' } }
  const stamp = Date.now()
  const requestRoot = Number(db.prepare(`INSERT INTO entries(agent_id,kind,role,content,created_at)
    VALUES(?,'message','user','Prepara una bozza per Alfa',?)`).run(agent, stamp).lastInsertRowid)
  const call = { id: 'draft-alfa', name: 'draft_external', arguments: JSON.stringify(message) }
  const id = Number(db.prepare(`INSERT INTO entries(agent_id,kind,role,content,meta,created_at)
    VALUES(?,'send-message','assistant','Bozza Alfa',?,?)`).run(agent, JSON.stringify({ status: 'pending', requestRoot, call, message }), stamp).lastInsertRowid)
  db.prepare(`INSERT INTO approvals(id,agent_id,tool,input,status,created_at,entry_id)
    VALUES(?,?,'draft_external','{}','pending',?,?)`).run('draft:' + id, agent, stamp, id)

  const noSend = () => assert.equal(readFileSync(calls, 'utf8'), '', 'unexpected office tool call')
  const verify = async (probe, body) => {
    noSend()
    const rows = await probe.rpc(`getEntries(${JSON.stringify(agent)},${id - 1})`)
    const meta = rows.find(row => row.id === id).meta
    assert.equal(meta.status, 'pending')
    assert.ok(!meta.dispatchPending)
    assert.equal(meta.requestRoot, requestRoot)
    assert.equal(db.prepare('SELECT 1 FROM effect_receipts WHERE root=?').get(requestRoot), undefined)
    assert.deepEqual(meta.message, { ...message, body, via: { tool, args: { ...args, body } } })
    assert.equal(db.prepare('SELECT status FROM approvals WHERE id=? AND entry_id=?').get('draft:' + id, id)?.status, 'pending')
  }
  const edit = async (card, before, after) => {
    const scope = `document.querySelector('[data-testid="${card}"]')`
    const selector = `[data-testid="${card}"] textarea`
    const editor = `${scope}?.querySelector('textarea')`
    const button = label => `[...(${scope}?.querySelectorAll('button') ?? [])].find(b=>b.textContent.trim()===${JSON.stringify(label)})`
    await s.attendi(`${button('Invia')}?.disabled === false`)
    await s.clicTesto('Modifica', scope)
    await s.attendi(`${editor}?.value === ${JSON.stringify(before)}`)
    await s.scrivi(selector, '   ')
    await s.attendi(`${button('Salva')}?.disabled === true`)
    await s.scrivi(selector, after)
    await s.attendi(`${button('Salva')}?.disabled === false`)
    db.exec(`CREATE TRIGGER reject_edit BEFORE UPDATE ON entries WHEN OLD.id=${id} BEGIN SELECT RAISE(IGNORE); END`)
    try {
      await s.clicTesto('Salva', scope)
      await s.attendi('document.body.innerText.includes("Operazione non riuscita")')
      assert.equal(await s.eval(`return ${editor}?.value`), after)
      await verify(s, before)
    } finally { db.exec('DROP TRIGGER reject_edit') }
    await s.clicTesto('Salva', scope)
    await s.attendi(`!${editor} && ${scope}?.innerText.includes(${JSON.stringify(after)})`)
    await verify(s, after)
    if (process.env.P1_SHOTS) {
      await s.assesta()
      await s.cattura(join(process.env.P1_SHOTS, card + '.png'))
      assert.equal(s.hover().ultima.esito, 'ok')
    }
    console.log(card, 'retry saved, pending, zero calls')
  }
  await verify(s, original)
  await s.clic('sidebar-approvals')
  await edit('approvals-center-card', original, 'Seconda versione Alfa')
  await s.clic('approvals-center-close')
  await s.clicRigaBarra(ctx.botName)
  await s.attendi('document.body.innerText.includes("Musei: alla GAM")')
  await s.clicRigaBarra(ctx.mainName)
  await s.attendiTestid('draft-card')
  await s.tema('scuro')
  await edit('draft-card', 'Seconda versione Alfa', 'Terza versione Alfa')

  await s.eval('return await window.sandbot.testEmitQuit()', 3000).catch(() => undefined)
  assert.ok(await waitPidGone(s.pid))
  assert.equal((await stopProbeDaemons(prefix)).left, 0)
  const back = await avviaSonda({ prefix: 'sandbot-reopen-draft-' + process.pid, envExtra: s.env })
  let debug
  try {
    debug = await back.avvia()
    await back.attendiTestid('sidebar-approvals')
    await back.clic('sidebar-approvals')
    await back.attendiTestid('approval-draft-edit')
    await back.clic('approval-draft-edit')
    await back.attendi(`document.querySelector('[data-testid=approvals-center-card] textarea')?.value === 'Terza versione Alfa'`)
    await verify(back, 'Terza versione Alfa')
    console.log('reopened the same pending draft, zero calls')
  } finally { await clean(back, debug?.porta) }
  noSend()
} finally {
  db?.close()
  model.chiudi()
  try { if (s) await clean(s, porta) } finally { await local.chiudi() }
}
