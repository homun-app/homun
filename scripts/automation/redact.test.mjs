import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {mkdirSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
test('reject host paths in UTF-8 and UTF-16 addon data',t=>{
  const cwd=mkdtempSync(join(tmpdir(),'homun-paths-'))
  t.after(()=>rmSync(cwd,{recursive:true,force:true}))
  const folder=join(cwd,'vendor/engramma')
  mkdirSync(folder,{recursive:true})
  writeFileSync(join(folder,'engramma.lock.json'),JSON.stringify({target:'fixture'}))
  for(const [text,enc,status] of [['/src/main.rs','utf8',0],['/Users/test/path','utf8',1],['C:\\Users\\demo','utf16le',1],[cwd,'utf8',1]]){
    writeFileSync(join(folder,'engramma.fixture.node'),Buffer.from(text,enc))
    const result=spawnSync(process.execPath,[join(import.meta.dirname,'redact.mjs')],{cwd,encoding:'utf8'})
    assert.equal(result.status,status)
    if(status)assert.match(result.stderr,/Local build path in addon/)
  }
})
