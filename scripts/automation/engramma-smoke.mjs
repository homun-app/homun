// Exercise the native binding across processes. No embeddings, network or user profile.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const vendor = resolve(import.meta.dirname, '../../vendor/engramma')
const expected = JSON.parse(readFileSync(join(vendor, 'engramma.lock.json'), 'utf8')).version
const modulePath = resolve(process.env.SANDBOT_ENGRAMMA_DIR || vendor, 'index.js')
const { Engine, version } = createRequire(import.meta.url)(modulePath)
assert.equal(version(), expected)
const body = 'Homun · memoria locale #1'
const root = mkdtempSync(join(tmpdir(), 'homun memory #'))
try {
  const options = { root, actor: 'homun', embedder: 'none' }
  const engine = await Engine.open(options)
  let id
  try {
    const cell = await engine.cell('bot-smoke', { actor: 'homun:bot-smoke' })
    const note = await cell.put({ body, source: 'smoke', confidence: 'stated' })
    id = note.id
    assert.ok(id)
  } finally {
    await engine.close()
  }
  execFileSync(process.execPath, ['-e', `
    const { Engine } = require(process.argv[1])
    const assert = require('node:assert/strict')
    async function read() {
      const engine = await Engine.open(JSON.parse(process.argv[2]))
      try {
        const cell = await engine.cell('bot-smoke', { actor: 'homun:bot-smoke' })
        assert.equal((await cell.get(process.argv[3])).body, process.argv[4])
      } finally {
        await engine.close()
      }
    }
    read().catch(e => { console.error(e); process.exitCode = 1 })
  `, modulePath, JSON.stringify(options), id, body], { timeout: 30000, stdio: 'inherit' })
  console.log('Engramma', version(), process.platform, process.arch, 'write, close and cross-process read OK')
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 3 })
}
