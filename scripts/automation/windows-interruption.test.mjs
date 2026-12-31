import { withVaultCheck } from './windows-vault.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resumePreview, verifyPreview } from './windows-upgrade.mjs'

const DIGEST = 'unchanged digest'
// In-memory fakes only: no disk, process or network. `at` names the 1-based
// call of a callback that fails, once; `current` is the build first launched.
function fake(at = {}, current = 'a') {
  const events = [], sessions = [], calls = { launch: 0, shutdown: 0, replace: 0 }
  let version = current
  async function step(name) {
    events.push(name === 'launch' ? version : name)
    if (at[name] === ++calls[name]) throw new Error(name + ' interrupted')
  }
  const callbacks = {
    launch: async () => {
      await step('launch')
      const built = version
      const session = { data: DIGEST, rpc: async call => { assert.equal(call, 'updaterStatus()'); return { current: built } } }
      sessions.push(session)
      return session
    },
    shutdown: () => step('shutdown'),
    replace: async () => { await step('replace'); version = 'b' },
    snapshot: async session => { events.push('snapshot'); return session.data }
  }
  return { events, sessions, calls, callbacks }
}
const resume = f => resumePreview({ from: 'a', to: 'b', digest: DIGEST, ...f.callbacks })

test('interrupted right after the replacement: no installer retry, the next cold launch verifies the new build', async () => {
  const f = fake({ launch: 2 }) // old build, then first launch of the new build
  await assert.rejects(resume(f), { message: 'launch interrupted' })
  assert.deepEqual(f.events, ['a', 'snapshot', 'shutdown', 'replace', 'b'])
  assert.equal(f.calls.replace, 1)
  const session = await verifyPreview({ version: 'b', digest: DIGEST, ...f.callbacks })
  assert.equal(session, f.sessions.at(-1))
  assert.equal((await session.rpc('updaterStatus()')).current, 'b')
  assert.deepEqual(f.events, ['a', 'snapshot', 'shutdown', 'replace', 'b', 'b', 'snapshot'])
  assert.equal(f.calls.replace, 1)
})

test('shutdown failure before the replacement: the installer never runs', async () => {
  const f = fake({ shutdown: 1 })
  await assert.rejects(resume(f), { message: 'shutdown interrupted' })
  assert.deepEqual(f.events, ['a', 'snapshot', 'shutdown'])
  assert.equal(f.calls.replace, 0)
  // Only the caller retries: the second call replaces exactly once.
  assert.equal(await resume(f), f.sessions.at(-1))
  assert.deepEqual(f.events, ['a', 'snapshot', 'shutdown', 'a', 'snapshot', 'shutdown', 'replace', 'b', 'snapshot', 'shutdown', 'b', 'snapshot'])
  assert.equal(f.calls.replace, 1)
})

test('replacement failure: rejected once, with no retry and no launch of an unknown build', async () => {
  const f = fake({ replace: 1 })
  await assert.rejects(resume(f), { message: 'replace interrupted' })
  assert.deepEqual(f.events, ['a', 'snapshot', 'shutdown', 'replace'])
  assert.equal(f.calls.replace, 1)
  assert.equal(f.calls.launch, 1)
})

test('a wrong build is refused before any shutdown or replacement', async () => {
  const f = fake({}, 'c')
  await assert.rejects(resume(f), assert.AssertionError)
  assert.deepEqual(f.events, ['c'])
  assert.deepEqual([f.calls.shutdown, f.calls.replace], [0, 0])
})

test('verifyPreview returns the verified session and rejects a wrong version or a corrupted digest', async () => {
  const f = fake()
  const verify = extra => verifyPreview({ digest: DIGEST, ...f.callbacks, ...extra })
  await assert.rejects(verify({ version: 'b' }), assert.AssertionError)
  assert.deepEqual(f.events, ['a']) // version first: no snapshot of a wrong build
  await assert.rejects(verify({ version: 'a', digest: 'corrupted' }), assert.AssertionError)
  assert.deepEqual(f.events, ['a', 'a', 'snapshot'])
  assert.equal(await verify({ version: 'a' }), f.sessions.at(-1))
  assert.deepEqual(f.events, ['a', 'a', 'snapshot', 'a', 'snapshot'])
})

test('a second cold launch failure does not repeat the successful replacement', async () => {
  const f = fake({ launch: 3 })
  await assert.rejects(resume(f), /launch interrupted/)
  assert.deepEqual(f.events, ['a', 'snapshot', 'shutdown', 'replace', 'b', 'snapshot', 'shutdown', 'b'])
  assert.equal(f.calls.replace, 1)
})

test('vault recovery is required on the old build and both new launches', async () => {
  for (const failAt of [1, 2, 3, 0]) {
    const f = fake()
    let checks = 0
    const vault = {
      async verify(session) {
        assert.equal(session, f.sessions.at(-1))
        if (++checks === failAt) throw Error('missing vault')
      }
    }
    f.callbacks.snapshot = withVaultCheck(vault, f.callbacks.snapshot)
    if (failAt) {
      await assert.rejects(resume(f), /missing vault/)
      assert.equal(f.calls.launch, failAt)
      assert.equal(f.calls.replace, failAt === 1 ? 0 : 1)
      assert.equal(f.events.filter(e => e === 'snapshot').length, failAt - 1)
    } else {
      await resume(f)
      assert.equal(checks, 3)
    }
  }
})
