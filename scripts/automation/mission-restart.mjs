// Exercise a paused job across two actual daemon processes in daemon-smoke.
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { modelloFinto } from '../lib/modello-finto.mjs'

export function restartProbe() {
  const model = modelloFinto()
  const gate = Promise.withResolvers()
  let group, root, firstPid, before
  const bytes = Buffer.from('Prodotto,Prezzo\nA 100→106').toString('base64')
  const objective = 'Listino Beta. A 100→106, B 100→105, C 0→4.'
  const criteria = ['Solo rincari sopra il 5%', 'Segnala le basi a zero']
  const result = 'A +6%. Base zero: C. «A 100→106» [Beta] «C 0→4» [Gamma]'
  return {
    close() { gate.resolve(); model.chiudi() },
    async run(n, client, pid) {
      const rpc = (method, ...params) => client.call(method, params)
      const command = cmd => rpc('groups:mission', group, cmd)
      const status = async id => (await rpc('groups:messages', group)).find(m => m.id === id)?.mission
      const wait = async (probe, label) => {
        const deadline = Date.now() + 15000
        while (Date.now() < deadline) {
          if (await probe()) return
          await sleep(80)
        }
        throw Error('Timeout: ' + label)
      }
      if (n === 1) {
        firstPid = pid
        const agent = await rpc('agents:create', 'Ada', 'Coordinator')
        const port = await model.avvia()
        await rpc('providers:save', { id: 'finto', name: 'Finto', kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:' + port + '/v1', apiKey: 'fixture-only', enabled: true })
        await rpc('agents:update', agent.id, { providerId: 'finto', model: 'finto' })
        group = (await rpc('groups:create', 'Studio', [agent.id], agent.id, '')).id
        // Hold the agent's sole worker slot until the second mission is paused.
        model.mode = 'tools'
        model.script.push({ wait: gate.promise, text: 'Leggi le righe.' })
        const planning = await command({ action: 'propose', objective: 'Prepara un piano', criteria: ['Righe'] })
        await wait(() => model.requests.length === 1, 'planning request')
        const proof = await rpc('groups:document', group, 'listino.csv', bytes, 'Beta', 'A 100→106', 0, 0)
        assert.ok(proof.token)
        root = await command({ action: 'start', objective, criteria, sources: [
          { criterion: 0, citation: 'Beta', excerpt: 'A 100→106', documentToken: proof.token },
          { criterion: 1, citation: 'Gamma', excerpt: 'C 0→4' }
        ] })
        await command({ action: 'pause', root })
        gate.resolve()
        await wait(async () => (await status(planning)).state === 'plan-review', 'free coordinator')
        await command({ action: 'cancel', root: planning })
        before = await status(root)
        assert.equal(before.state, 'paused')
        assert.equal(model.requests.length, 1)
        console.log('Mission paused before daemon shutdown')
      } else {
        assert.notEqual(pid, firstPid)
        assert.deepEqual(await status(root), before)
        assert.equal(model.requests.length, 1)
        model.script.push({ toolCalls: [{ name: 'post_to_group', args: { text: 'FINAL: ' + result } }] },
          { toolCalls: [{ name: 'pass', args: {} }] })
        await command({ action: 'resume', root })
        await wait(async () => (await status(root)).state === 'review', 'resumed result')
        const after = await status(root)
        assert.equal(after.result, result)
        assert.equal(after.citationMissing, false)
        assert.equal(after.excerpt, 'A 100→106')
        assert.equal(after.excerptMissing, false)
        assert.deepEqual(after.criteria, criteria)
        assert.equal(after.document.position, 2)
        assert.deepEqual(after.sources.map(s => s.criterion), [0, 1])
        const proof = await rpc('groups:document', group, 'listino.csv', bytes, 'Beta', 'A 100→106', root, after.version)
        assert.equal(proof.document.sha256, after.document.sha256)
        await command({action:'approve', root, version:after.version, checked:[true,true], documentTokens:[proof.token,null]})
        assert.equal((await status(root)).state, 'accepted')
        assert.ok(model.requests.some(r => r.lastUser.includes(objective)))
        assert.equal((await rpc('groups:messages', group)).filter(m => m.summary && m.text === result).length, 1)
        console.log('Paused mission recovered, explicitly resumed and delivered once')
      }
    }
  }
}
