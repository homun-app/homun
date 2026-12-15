// Prova mirata di scripts/prepare-wasm.mjs (W1), isolata da vitest:
//   node --test scripts/automation/prepare-wasm.test.mjs
// Lo script viene copiato in una radice temporanea con spazi e # nel percorso,
// con moduli fittizi al posto dei vendor reali: verifica i due wasm, l'idempotenza e la pulizia.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Stessa variabile della suite (src/test-tmp.ts), riletta qui per non importare dipendenze.
const BASE = process.env.SANDBOT_TEST_TMP_BASE ?? realpathSync(tmpdir())
const WASM = [['web-tree-sitter', 'web-tree-sitter.wasm'], ['tree-sitter-bash', 'tree-sitter-bash.wasm']]
const script = join(import.meta.dirname, '..', 'prepare-wasm.mjs')

test('prepare-wasm copia i due wasm da una radice con spazi e #, ed è idempotente', (t) => {
  const holder = mkdtempSync(join(BASE, 'sandbot-w1-'))
  t.after(() => {
    rmSync(holder, { recursive: true, force: true })
    assert.equal(existsSync(holder), false)
  })
  const root = join(holder, 'radice con spazi # beta')
  mkdirSync(join(root, 'scripts'), { recursive: true })
  copyFileSync(script, join(root, 'scripts', 'prepare-wasm.mjs'))
  for (const [pkg, file] of WASM) {
    mkdirSync(join(root, 'node_modules', pkg), { recursive: true })
    writeFileSync(join(root, 'node_modules', pkg, file), `wasm finto di ${pkg}`)
  }
  const run = () => spawnSync(process.execPath, [join(root, 'scripts', 'prepare-wasm.mjs')], { cwd: holder, encoding: 'utf8' })
  for (const volta of [1, 2]) {
    const { status, stdout, stderr } = run()
    assert.equal(status, 0, `run ${volta}: ${stderr || stdout}`)
    for (const [pkg, file] of WASM) assert.equal(readFileSync(join(root, 'vendor', file), 'utf8'), `wasm finto di ${pkg}`)
  }
  assert.deepEqual(readdirSync(join(root, 'vendor')).sort(), WASM.map(([, file]) => file).sort(), 'vendor/ contiene solo i due wasm')
  assert.deepEqual(readdirSync(holder), ['radice con spazi # beta'], 'nessuna cartella stray con %20 o %23 accanto alla radice')
})
