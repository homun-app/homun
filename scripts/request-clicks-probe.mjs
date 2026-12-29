// Run after a desktop build with node scripts/request-clicks-probe.mjs.
// «To approve» with real pointer clicks: a request that arrives never takes the place of the one being read,
// and a double click on «Send» sends one draft only. The route reaches a local recorder, never a real service.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as pause } from 'node:timers/promises'
import { avviaSonda, ROOT } from './lib/sonda.mjs'
import { preparaDeterministica } from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'

const SHOTS = join(ROOT, 'docs', 'catture', 'request-clicks')
mkdirSync(SHOTS, { recursive: true })
const model = modelloFinto(), local = ollamaFinto()
const card = "document.querySelector('[data-testid=approvals-center-card]')"
let s, porta, db
try {
  const providerPort = await model.avvia()
  s = await avviaSonda({ prefix: 'sandbot-request-clicks-' + process.pid, envExtra: { SANDBOT_TEST_GALLERIA: '1', SANDBOT_TEST_LOCAL_LLM_URLS: 'ollama=' + await local.avvia() } })
  ;({ porta } = await s.avvia())
  await s.viewport(1360, 840)
  await s.attendiTestid('guide-view', { entro: 25000 })
  const { ctx } = await preparaDeterministica(s, { providerPort })
  const agent = (await s.rpc('listAgents()')).find(a => a.name === ctx.mainName).id
  const calls = join(s.data, 'office.jsonl')
  writeFileSync(calls, '', { flag: 'wx' })
  await s.rpc(`mcpSave(${JSON.stringify({ id: 'srv-ufficio', name: 'ufficio', transport: 'stdio', command: process.execPath, args: [join(import.meta.dirname, 'fake-ufficio-mcp.mjs'), calls], enabled: true, enabledFor: ['*'] })})`)
  assert.ok((await s.rpc("mcpTest('srv-ufficio')")).ok)
  db = new DatabaseSync(s.db)
  db.exec('PRAGMA busy_timeout=5000')
  const start = Date.now()
  // the drafts are written with the connection as it is now, or sending asks to look at it first
  const { draftRevision } = JSON.parse(db.prepare("SELECT value FROM settings WHERE key='mcp.servers'").get().value).find(x => x.id === 'srv-ufficio')
  const draftBinding = { agent, tool: 'mcp__ufficio__send_email', server: 'srv-ufficio', revision: draftRevision, credentials: createHash('sha256').update('null').digest('hex') }
  const draft = (name, at, extra = {}) => {
    const args = { to: `${name}@example.invalid`, subject: `Offerta ${name}`, body: `Testo per ${name}` }
    const message = { type: 'draft', channel: 'email', ...args, via: { tool: 'mcp__ufficio__send_email', args }, fieldMap: { to: 'to', subject: 'subject', body: 'body' } }
    const requestRoot = Number(db.prepare("INSERT INTO entries(agent_id,kind,role,content,created_at) VALUES(?,'message','user',?,?)").run(agent, `Bozza ${name}`, start + at).lastInsertRowid)
    const call = { id: 'draft-' + name, name: 'draft_external', arguments: JSON.stringify(message) }
    const id = Number(db.prepare("INSERT INTO entries(agent_id,kind,role,content,meta,created_at) VALUES(?,'send-message','assistant',?,?,?)")
      .run(agent, `Bozza ${name}`, JSON.stringify({ status: 'pending', requestRoot, call, message, draftBinding, ...extra }), start + at).lastInsertRowid)
    db.prepare("INSERT INTO approvals(id,agent_id,tool,input,status,created_at,entry_id) VALUES(?,?,'draft_external','{}','pending',?,?)").run('draft:' + id, agent, start + at, id)
    return 'draft:' + id
  }
  const open = () => s.eval(`return ${card}?.dataset.approvalId ?? null`)
  const sent = () => readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean).length
  const doubleClick = async testid => {
    const at = await s.centro(`document.querySelector('[data-testid="${testid}"]')`)
    assert.ok(at, testid)
    for (const clickCount of [1, 2]) {
      for (const type of ['mousePressed', 'mouseReleased']) await s.mouse({ type, x: at.x, y: at.y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount })
      await pause(120)
    }
  }

  const alfa = draft('alfa', 1000), beta = draft('beta', 2000)
  await s.clic('sidebar-approvals')
  await s.attendi(`${card}?.dataset.approvalId === ${JSON.stringify(alfa)}`)

  // a more urgent one arrives while the first is being read
  const urgent = draft('urgente', 3000, { squadAlwaysAsk: true })
  await s.rpc("createAgent('Arrivo', 'Finto')")
  await s.attendi(`!!document.querySelector('[data-testid=approvals-next-row][data-id="${urgent}"]') || document.querySelectorAll('[data-testid=approvals-next-row]').length === 2 || ${card}?.dataset.approvalId === ${JSON.stringify(urgent)}`, { entro: 15000 })
  assert.equal(await open(), alfa, 'the request being read was replaced')
  for (const [name, dark] of [['chiaro', false], ['scuro', true]]) {
    await s.eval(`document.documentElement.classList.toggle('dark', ${dark}); return true`)
    await s.assesta()
    await s.cattura(join(SHOTS, name + '.png'))
  }
  console.log('OK  the request being read stays open when a more urgent one arrives')

  await pause(900)
  await doubleClick('approval-draft-send')
  await s.attendi(`${card}?.dataset.approvalId === ${JSON.stringify(urgent)}`, { entro: 15000 })
  await pause(1500)
  assert.equal(sent(), 1, 'a double click must send one draft')
  assert.equal(await open(), urgent)
  for (const id of [urgent, beta]) assert.equal(db.prepare('SELECT status FROM approvals WHERE id=?').get(id).status, 'pending')
  console.log('OK  a double click sends one draft, the next one waits')

  // later the same button works
  await doubleClick('approval-draft-send')
  await s.attendi(`${card}?.dataset.approvalId === ${JSON.stringify(beta)}`, { entro: 15000 })
  await pause(1500)
  assert.equal(sent(), 2)
  console.log('OK  the next one is sent only when it is clicked')
} finally {
  db?.close()
  model.chiudi()
  try {
    if (s) {
      const end = await s.fine({ porta })
      assert.deepEqual([end.cartelleRimaste, end.tentativiLocali, end.llamaDellaCorsa], [[], [], []])
    }
  } finally { await local.chiudi() }
}
