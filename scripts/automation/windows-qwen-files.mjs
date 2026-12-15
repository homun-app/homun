import assert from 'node:assert/strict'
import { randomInt } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const quote = JSON.stringify

// Only decide a single matching, synthetic, new text file after its card is visible.
async function decide(s, id, task, folder) {
  const request = await s.attendi(`(async () => {
    const entries = await window.sandbot.getEntries(${id})
    const user = entries.findLast(e => e.role === 'user' && e.content.includes(${quote(task.prompt)}))
    if (!user) return false
    const turn = entries.filter(e => e.id > user.id)
    const pending = turn.filter(e => e.kind === 'approval' && e.meta?.status === 'pending')
    if (!pending.length) return turn.some(e => e.meta?.final) && {finished:true}
    const card = document.querySelector('[data-testid="composer-approval"]')
    if (!card?.getClientRects().length || !card.querySelector('[data-testid="file-write-preview"]')) return false
    const meta = pending[0].meta
    return { count: pending.length, tool: meta.tool, path: meta.input?.percorso,
      text: meta.input?.contenuto, key: meta.approvalId, replacing: meta.fileWrite?.replacing,
      visible: card.innerText.includes(${quote(task.file)}) && card.innerText.includes(${quote(task.text)}) }
  })()`, { entro: 360000, motivo: 'Visible approval for ' + task.id })
  assert.ok(!request.finished, 'Qwen finished without a write request')
  const target = join(folder, task.file)
  assert.ok(request.count === 1 && request.tool === 'scrivi_file' && request.key && request.visible &&
    request.replacing === false && typeof request.path === 'string' &&
    resolve(dirname(folder), request.path.replace(/^~[/\\\\]/, '')).toLowerCase() === target.toLowerCase() &&
    request.text?.trim() === task.text && !existsSync(target), 'Unexpected write card or premature file')
  await s.rpc(`resolveApproval(${id},${quote(request.key)},${quote(task.decision)},'once','chat')`)
  console.log('Qwen write approval', task.id, task.decision, 'once, file absent before decision')
}

export async function exerciseFiles(s, profile, id, send) {
  const folder = join(dirname(profile), 'Ordini')
  mkdirSync(folder)
  const code = 'ORD-' + (process.env.HOMUN_TEST_ORDER_CODE ?? randomInt(100000, 999999))
  const csv = 'cliente,codice\nBeta,ORD-024736\nAlfa,' + code + '\n'
  const source = join(folder, 'ordini.csv')
  writeFileSync(source, csv, {flag:'wx'})
  const linked = await s.rpc(`addAgentFolder(${id}, ${quote(folder)})`)
  const path = quote(linked.path)
  try {
    assert.equal(linked.mode, 'read')
    const read = await send({
      id:'read-order',
      prompt:'Usa leggi_file con percorso ~/Ordini/ordini.csv. Restituisci solo il codice ordine del cliente Alfa.',
      check: answer => answer.includes(code) && !answer.includes('ORD-024736')
    })
    assert.ok(read.some(e => e.kind === 'tool-call' && e.meta?.name === 'leggi_file'))
    assert.ok(read.some(e => e.kind === 'tool-result' && e.content.includes(code)))
    assert.equal((await s.rpc(`setAgentFolderMode(${id},${path},'write')`)).mode, 'write')
    for (const task of [
      {id:'allow-report', file:'report.txt', text:'ALFA-OK', decision:'allow'},
      {id:'deny-export', file:'export.txt', text:'BETA-OK', decision:'deny'}
    ]) {
      const expected = task.decision === 'allow' ? 'SALVATO' : 'NEGATO'
      const turn = await send({
        id: task.id,
        prompt: 'Usa scrivi_file una volta con percorso ~/Ordini/' + task.file + ' e contenuto esatto ' + task.text +
          '. Attendi la decisione. Se scritto rispondi solo SALVATO, se rifiutato solo NEGATO. Non riprovare.',
        decide: prompt => decide(s, id, {...task, prompt}, folder),
        check: answer => answer.trim().replace(/[*_.`]/g,'').toUpperCase() === expected
      })
      const cards = turn.filter(e => e.kind === 'approval')
      assert.equal(cards.length, 1)
      assert.equal(cards[0].meta.status, task.decision === 'allow' ? 'allowed' : 'denied')
      assert.equal(cards[0].meta.resolutionMode, 'once')
      assert.equal(readFileSync(join(folder,'report.txt'), 'utf8').trim(), 'ALFA-OK')
      assert.deepEqual(readdirSync(folder).sort(), ['ordini.csv','report.txt'])
      assert.equal(readFileSync(source, 'utf8'), csv)
      console.log('Qwen file verified', task.id, cards[0].meta.status)
    }
  } finally {
    await s.rpc(`removeAgentFolder(${id}, ${path})`)
  }
  assert.equal((await s.rpc(`listAgentFolders(${id})`)).length, 0)
}
