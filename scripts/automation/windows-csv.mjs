import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// End-to-end test. The loopback model never gets the CSV row in its prompt.
// The tool result stored by the daemon must contain it, even with spaces in the path.
export async function verifyCsv(s, root, agentId, model) {
  const folder = join(root, 'Fixture CSV')
  const file = join(folder, 'listino.csv')
  const row = 'RIGA-' + process.pid + ',106.00'
  const csv = 'SKU,EUR\n' + row + '\n'
  mkdirSync(folder)
  writeFileSync(file, csv, { flag: 'wx' })
  const id = JSON.stringify(agentId)
  const linked = await s.rpc(`addAgentFolder(${id}, ${JSON.stringify(folder)})`)
  try {
    assert.equal(linked.mode, 'read')
    const before = model.requests.length
    model.mode = 'tools'
    model.script.push({ toolCalls: [{ name: 'leggi_file', args: { percorso: join(linked.path, 'listino.csv') } }] },
      { text: 'Controllo CSV concluso.' })
    await s.rpc(`sendMessage(${id}, "Leggi listino.csv dalla cartella collegata.")`)
    await s.attendi(`(async () => {
      const entries = await window.sandbot.getEntries(${id})
      const read = entries.find(e => e.kind === 'tool-result' && e.content.includes(${JSON.stringify(row)}))
      return !!read && entries.some(e => e.id > read.id && e.kind === 'send-message' && e.meta?.final)
    })()`, { entro: 30000, motivo: 'CSV tool result and final reply' })
    assert.ok(model.requests.slice(before).some(r => r.tools.includes('leggi_file')))
    assert.equal(readFileSync(file, 'utf8'), csv)
  } finally {
    await s.rpc(`removeAgentFolder(${id}, ${JSON.stringify(linked.path)})`)
  }
  assert.equal((await s.rpc(`listAgentFolders(${id})`)).length, 0)
  console.log('Read-only CSV verified through desktop chat, folder unlinked')
}
