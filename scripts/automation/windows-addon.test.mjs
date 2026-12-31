import { test } from 'node:test'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, mkdirSync, rmSync, writeFileSync, linkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { verifyAddon } from './windows-addon.mjs'

const native = 'engramma.win32-x64-msvc.node'
const manifest = 'engramma.lock.json'
const pin = { version: '1.2.3-beta.4', commit: 'a'.repeat(40) }
const changes = [
  ['foreign target', (_,lock) => { lock.target = 'linux-x64-gnu' }],
  ['wrong commit', (_,lock) => { lock.commit = 'b'.repeat(40) }],
  ['wrong version', (_,lock) => { lock.version = '1.2.3-beta.3' }],
  ['schema drift', (_,lock) => { lock.schema++ }],
  ['extra binary', dir => writeFileSync(join(dir,'other.node'),'x')],
  ['missing types', dir => rmSync(join(dir,'index.d.ts'))],
  ['truncated binary', dir => writeFileSync(join(dir,native),'x')],
  ['modified loader', dir => writeFileSync(join(dir,'index.js'),'xyz')],
  ['manifest without hashes', (_,lock) => { delete lock.files[native] }],
  ['shared reference', (dir,_,src) => { rmSync(join(dir,native)); linkSync(join(src,native),join(dir,native)) }],
  ['replaced manifest', (_,lock) => { lock.extra = 'not staged' }]
]
for (const [label, mutate] of changes) test('rejects ' + label, t => {
  const parent = mkdtempSync(join(tmpdir(), 'homun node #'))
  t.after(() => rmSync(parent, { recursive:true, force:true }))
  const src = join(parent,'source'), copy = join(parent,'installed')
  mkdirSync(src)
  const lock = {target:'win32-x64-msvc',...pin,schema:24,files:{},sizes:{}}
  for (const name of [native,'index.js','index.d.ts','package.json']) {
    const data = name === 'package.json' ? '{"type":"commonjs"}' : 'abc'
    writeFileSync(join(src,name),data)
    lock.files[name] = createHash('sha256').update(data).digest('hex')
    lock.sizes[name] = data.length
  }
  writeFileSync(join(src,manifest),JSON.stringify(lock))
  cpSync(src,copy,{recursive:true})
  verifyAddon(src,copy,pin)
  mutate(copy,lock,src)
  writeFileSync(join(copy,manifest),JSON.stringify(lock))
  assert.throws(() => verifyAddon(src,copy,pin))
})
