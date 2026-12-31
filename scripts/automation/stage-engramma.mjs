// Disposable workspaces only. The generated inventory describes this build;
// distribution requires a separate reviewed pin and provenance.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, writeFileSync, realpathSync, mkdirSync, existsSync, renameSync, mkdtempSync, rmSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { verifyBinary } from './artifact-verify.mjs'
import { engrammaPin } from './engramma-pin.mjs'

const { version, commit } = engrammaPin()
const target = { 'darwin-arm64':'darwin-arm64', 'win32-x64':'win32-x64-msvc', 'linux-x64':'linux-x64-gnu' }[process.platform+'-'+process.arch]
assert(target && process.env.HOMUN_STAGE_PREVIEW === '1')
if (process.platform === 'linux') assert(process.report.getReport().header.glibcVersionRuntime)
const workspace = realpathSync(process.cwd())
const allowed = process.env.HOMUN_BUILD_ROOT
if (allowed) assert.equal(workspace, realpathSync(join(allowed,'work')))
else {
  assert.equal(process.env.GITHUB_ACTIONS,'true')
  assert.equal(workspace,realpathSync(process.env.GITHUB_WORKSPACE))
}
const source = realpathSync(resolve(process.argv[2]))
const git = (...args) => execFileSync('git',args,{cwd:source,encoding:'utf8',env:{...process.env,GIT_OPTIONAL_LOCKS:'0'}}).trim()
assert.equal(git('rev-parse','HEAD'),commit)
git('diff-index','--quiet','HEAD','--')
const crate=join(source,'crates','engramma-node')
assert.equal(realpathSync(crate),crate)
assert.equal(JSON.parse(readFileSync(join(crate,'package.json'))).version,version)
const vendor=join(workspace,'vendor')
mkdirSync(vendor,{recursive:true})
assert.equal(realpathSync(vendor),vendor)
const dest=join(vendor,'engramma')
const prior=join(workspace,'engramma-before-preview')
assert(!existsSync(prior))
const stage=mkdtempSync(join(vendor,'.engramma-'))
const binary='engramma.'+target+'.node'
const lock={module:'engramma-node',version,commit,schema:24,target,files:{},sizes:{}}
try {
  for (const name of [binary,'index.js','index.d.ts','package.json']) {
    const file=join(crate,name)
    assert(lstatSync(file).isFile())
    const bytes=name==='package.json'?Buffer.from('{"type":"commonjs"}\n'):readFileSync(file)
    assert(bytes.length)
    if(name===binary)verifyBinary(bytes,target)
    lock.files[name]=createHash('sha256').update(bytes).digest('hex')
    lock.sizes[name]=bytes.length
    writeFileSync(join(stage,name),bytes,{flag:'wx'})
  }
  writeFileSync(join(stage,'engramma.lock.json'),JSON.stringify(lock,null,2)+'\n')
  // Load in a separate process to release Windows DLL handles before rename.
  execFileSync(process.execPath,['-e',`
    const assert=require('node:assert/strict'), m=require('./index.js')
    assert.deepEqual(m.buildInfo(),{version:'${version}',commit:'${commit.slice(0,7)}',schema:24})
    assert.equal(typeof m.preflight,'function')
    assert(require.cache[require.resolve('./${binary}')])
  `],{cwd:stage,stdio:'inherit',timeout:30000})
  if(existsSync(dest)) {
    assert(lstatSync(dest).isDirectory())
    renameSync(dest,prior)
  }
  try { renameSync(stage,dest) }
  catch(e) { if(existsSync(prior)) renameSync(prior,dest); throw e }
  console.log('Staged',target,version,commit,lock.files[binary])
} finally { rmSync(stage,{recursive:true,force:true}) }
