// Confirm that the installed preview carries exactly the staged Windows binding.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { engrammaPin } from './engramma-pin.mjs'

const names = ['engramma.win32-x64-msvc.node', 'index.d.ts', 'index.js', 'package.json']
const manifest = 'engramma.lock.json'
const expected = [...names, manifest].sort()
export function verifyAddon(source, copy, pin) {
  function inspect(dir) {
    assert.ok(lstatSync(dir).isDirectory(), 'Expected binding directory')
    assert.deepEqual(readdirSync(dir).sort(), expected)
    for (const name of expected) {
      const file = lstatSync(join(dir, name))
      assert.ok(file.isFile() && file.size > 0 && file.nlink === 1, 'Expected independent file ' + name)
    }
    const lock = JSON.parse(readFileSync(join(dir, manifest), 'utf8'))
    assert.equal(lock.target, 'win32-x64-msvc')
    assert.equal(lock.commit, pin.commit)
    assert.equal(lock.schema, 24)
    assert.equal(lock.version, pin.version)
    assert.deepEqual(Object.keys(lock.files).sort(), names)
    assert.deepEqual(Object.keys(lock.sizes).sort(), names)
    for (const name of names) {
      const contents = readFileSync(join(dir, name))
      assert.equal(contents.length, lock.sizes[name])
      assert.equal(createHash('sha256').update(contents).digest('hex'), lock.files[name])
    }
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    assert.equal(pkg.type, 'commonjs')
    return lock
  }
  assert.deepEqual(inspect(source), inspect(copy))
  assert.ok(readFileSync(join(source, manifest)).equals(readFileSync(join(copy, manifest))))
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  assert.equal(process.platform, 'win32')
  assert.equal(process.arch, 'x64')
  assert.equal(process.env.GITHUB_ACTIONS, 'true')
  verifyAddon('vendor/engramma', join(process.env.RUNNER_TEMP, 'Homun Preview', 'resources/vendor/engramma'), engrammaPin())
  const license = join(process.env.RUNNER_TEMP, 'Homun Preview', 'resources/licenses/engramma/LICENSE')
  assert.ok(readFileSync('engine-src/LICENSE').equals(readFileSync(license)))
  console.log('Windows binding and license match the staged inputs')
}
