import { avviaSonda } from './lib/sonda.mjs'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'

const s = await avviaSonda({ prefix:'sandbot-session' })
let porta
try {
  ;({porta} = await s.avvia())
  const dir = join(s.data,'Logs')
  const wait = async event => {
    for (let n=0; n<150; n++) {
      if (readFileSync(join(dir,'main.log'),'utf8').includes(' ' + event + ' ')) return
      await sleep(100)
    }
    throw Error('Missing ' + event)
  }
  await wait('renderer-ready')
  await wait('daemon-connected')
  // A base element cannot cause a network request. The app policy forbids it.
  await s.eval(`document.dispatchEvent(new SecurityPolicyViolationEvent('securitypolicyviolation',
      {disposition:'enforce', effectiveDirective:'img-src'}))
    for (let i=0;i<20;i++) {
      const base=document.createElement('base')
      base.href='homun://app/PRIVATE-CSP-'+i+'/'
      document.head.append(base)
      if (document.baseURI.includes('PRIVATE-CSP')) throw Error('Base was accepted')
      base.remove()
    }
    return true`)
  await wait('csp-block')
  await s.eval('setTimeout(() => location.reload(), 0); return true')
  await wait('renderer-remounted')
  const result = JSON.parse(execFileSync(process.execPath,['scripts/session-diagnostics.mjs',dir],{encoding:'utf8'}))
  assert.equal(result.engine,'connected')
  assert.equal(result.renderer,'ready')
  assert.equal(result.faults,0)
  const log = readFileSync(join(dir,'main.log'),'utf8')
  assert.equal(log.includes('PRIVATE-CSP'),false)
  assert.equal(log.match(/ csp-block category=base-uri /g)?.length,1)
  assert.deepEqual(result.cspBlocks,['base-uri'])
  console.log('PASS session after reload', result)
} finally {
  const clean = await s.fine({porta})
  assert.deepEqual(clean.cartelleRimaste,[])
  assert.deepEqual(clean.tentativiLocali,[])
  assert.deepEqual(clean.llamaDellaCorsa,[])
}
