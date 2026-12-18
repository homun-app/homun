// Local Electron staging. Keep the released dependency pin and installers intact.
import { createHash } from 'node:crypto'
import { cpSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'

const root = resolve(import.meta.dirname, '..')
const source = process.env.ENGRAMMA_NODE_DIR
assert.ok(source && process.platform === 'darwin' && process.arch === 'arm64', 'Set ENGRAMMA_NODE_DIR to the Mac arm64 candidate directory')
const pin = JSON.parse(readFileSync(join(root, 'scripts/he02-module.json'), 'utf8'))
function verify(dir) {
  for (const [file, hash] of Object.entries(pin.files)) {
    assert.equal(createHash('sha256').update(readFileSync(join(dir, file))).digest('hex'), hash, file)
  }
}
verify(source)
execFileSync(join(root, 'node_modules/.bin/electron-vite'), ['build'], {cwd:root,stdio:'inherit'})
const parent = join(root, 'dist')
mkdirSync(parent, {recursive:true})
const app = mkdtempSync(join(parent, 'he02-'))
const moduleDir = join(app, 'vendor/engramma')
cpSync(join(root,'vendor'), join(app,'vendor'), {recursive:true,filter:path=>path!==join(root,'vendor/engramma')})
mkdirSync(moduleDir)
for (const name of Object.keys(pin.files)) copyFileSync(join(source,name),join(moduleDir,name))
verify(moduleDir)
writeFileSync(join(moduleDir,'engramma.lock.json'),JSON.stringify(pin,null,2))
const addon = createRequire(import.meta.url)(moduleDir)
assert.deepEqual(addon.buildInfo(), {version:pin.version,commit:pin.commit.slice(0,7),schema:pin.schema})
cpSync(join(root,'out'), join(app,'out'), {recursive:true})
copyFileSync(join(root,'package.json'),join(app,'package.json'))
symlinkSync(join(root,'node_modules'), join(app,'node_modules'),'dir')
console.log(app)
