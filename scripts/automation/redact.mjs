import {readFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {homedir} from 'node:os'
import assert from 'node:assert/strict'
const dir=resolve('vendor/engramma')
const lock=JSON.parse(readFileSync(join(dir,'engramma.lock.json')))
const blob=readFileSync(join(dir,'engramma.'+lock.target+'.node'))
const deny=[homedir(),process.cwd(),process.env.CARGO_HOME,process.env.RUSTUP_HOME,
  '/Users/','/Volumes/','/home/runner/','/home/runneradmin/','C:\\Users\\','C:/Users/','D:\\a\\'].filter(Boolean)
for(const name of new Set(deny)){
  for(const encoding of ['utf8','utf16le']){
    assert(!blob.includes(Buffer.from(name,encoding)),'Local build path in addon')
  }
}
console.log('No checked host prefix found in',lock.target)
