import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { captureChat, previewArgs, recoverySnapshot, resumePreview } from './windows-upgrade.mjs'

test('restrict replacement to the isolated preview directory', () => {
  const root = 'synthetic runner'
  const dir = join(root, 'Homun Preview')
  assert.deepEqual(previewArgs(dir, root), ['/S','/currentuser','/D=' + dir])
  for (const path of [root, join(root,'Homun'), dir + '"', dir + '/..']) {
    assert.throws(() => previewArgs(path, root))
  }
  assert.throws(() => previewArgs(dir, undefined))
})

test('detect missing, duplicated, reordered or altered chat turns across upgrades', () => {
  const chat = [1,2].flatMap(i => [
    { id:2*i, role:'user', kind:'message', content:'Caffè ' + i },
    { id:2*i+1, role:'assistant', kind:'send-message', meta:{final:true}, content:'東京' }
  ])
  const snapshot = captureChat(chat)
  assert.throws(() => captureChat(chat.slice(1)))
  assert.notEqual(captureChat([...chat, ...chat]), snapshot)
  assert.notEqual(captureChat(chat.toReversed()), snapshot)
  assert.equal(captureChat([...chat,{kind:'notice'}]), snapshot)
  chat[0].content = 'altered'
  assert.notEqual(captureChat(chat), snapshot)
})

test('validate the full synthetic profile on the old build and both new launches', async () => {
  const chat = [1,2].flatMap(i => [
    { id:2*i, role:'user', kind:'message', content:'Caffè ' + i },
    { id:2*i+1, role:'assistant', kind:'send-message', meta:{final:true}, content:'東京' }
  ])
  const session = (current, body, more = false) => ({
    rpc: async call => {
      if (call === 'updaterStatus()') return {current}
      if (call === 'getEntries("bot")') return chat
      if (call === 'listAgentFolders("bot")') return []
      assert.equal(call, 'memoryList("bot", { owner: \'bot\' })')
      return { notes:[{id:'one',body}], more }
    }
  })
  const snapshot = s => recoverySnapshot(s, 'bot')
  const digest = await snapshot(session('a','ok'))
  await assert.rejects(snapshot(session('a','ok',true)), /Incomplete/)
  for (const corruptAt of [1,2,3,0]) {
    const events = []
    let count = 0, version = 'a'
    const result = resumePreview({
      from:'a', to:'b', digest, snapshot,
      launch() {
        events.push(version)
        return session(version, ++count === corruptAt ? 'changed' : 'ok')
      },
      shutdown() { events.push('stop') },
      replace() { events.push('replace'); version = 'b' }
    })
    if (corruptAt) {
      await assert.rejects(result, /data changed/)
      assert.equal(count, corruptAt)
      if (corruptAt === 1) assert.deepEqual(events, ['a'])
    } else {
      assert.equal(await snapshot(await result), digest)
      assert.deepEqual(events, ['a','stop','replace','b','stop','b'])
    }
  }
})
