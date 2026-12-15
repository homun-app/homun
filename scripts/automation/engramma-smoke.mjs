// Exercise the native binding across processes. No embeddings or user profile.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'

const vendor = resolve(import.meta.dirname, '../../vendor/engramma')
const expected = JSON.parse(readFileSync(join(vendor, 'engramma.lock.json'), 'utf8')).version
const body = 'Homun · memoria locale #1'

// Keep native handles out of the parent. Windows can retain file locks until
// the process that loaded the binding exits, even after Engine.close().
if (process.argv[2] === '--child') {
  const { Engine, version } = createRequire(import.meta.url)(resolve(process.env.SANDBOT_ENGRAMMA_DIR || vendor, 'index.js'))
  assert.equal(version(), expected)
  const root = process.cwd()
  assert.match(basename(root), /^homun memory #[A-Za-z0-9]{6}$/)
  const engine = await Engine.open({ root: join(root, 'memory'), actor: 'homun', embedder: 'none' })
  try {
    const cell = await engine.cell('bot-smoke', { actor: 'homun:bot-smoke' })
    if (process.argv[3] === 'write') {
      const note = await cell.put({ body, source: 'smoke', confidence: 'stated' })
      assert.ok(note.id)
      writeFileSync('note-id', note.id, { flag: 'wx' })
    } else {
      assert.equal((await cell.get(readFileSync('note-id', 'utf8'))).body, body)
    }
  } finally {
    await engine.close()
  }
} else {
  const root = mkdtempSync(join(tmpdir(), 'homun memory #'))
  try {
    const env = { ...process.env, SANDBOT_ENGRAMMA_DIR: resolve(process.env.SANDBOT_ENGRAMMA_DIR || vendor) }
    for (const action of ['write', 'read']) {
      execFileSync(process.execPath, [import.meta.filename, '--child', action], {
        cwd: root, env, timeout: 30000, stdio: 'inherit'
      })
    }
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  }
  console.log('Engramma', expected, process.platform, process.arch, 'cross-process read and cleanup OK')
}
