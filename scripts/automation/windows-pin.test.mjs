import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parsePin } from './engramma-pin.mjs'

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8')
const commit = 'a'.repeat(40)

test('accepts only a full commit and a plain version', () => {
  assert.deepEqual(parsePin(JSON.stringify({ version: '1.2.3-beta.4', commit, other: 1 })), { version: '1.2.3-beta.4', commit })
  for (const bad of [{ version: '1.2.3' }, { commit }, { version: '1.2.3', commit: commit.slice(1) },
    { version: '1.2.3\nx=y', commit }, { version: '1.2.3', commit: commit + '\n' + 'x=y' }]) {
    assert.throws(() => parsePin(JSON.stringify(bad)))
  }
})

test('the Windows runtime follows the pinned llama.cpp release', () => {
  const { tag } = JSON.parse(read('scripts/llama-pin.json'))
  const source = read('scripts/automation/windows-llama.mjs')
  assert.equal(source.match(/const TAG = '([^']+)'/)?.[1], tag)
})
