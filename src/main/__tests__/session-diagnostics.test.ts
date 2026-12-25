import { it, expect } from 'vitest'
import { mkdtempSync, rmSync, appendFileSync, readFileSync, renameSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../test-tmp'
import { createLifecycleLog, withSession } from '../lifecycle-log'
import { createRendererWatchdog } from '../renderer-watchdog'

const createSessionLog = (...args: Parameters<typeof createLifecycleLog>) => withSession(createLifecycleLog(...args))

it('separates the lock owner across rotation, denied launches, crashes and recovery', () => {
  const dir = mkdtempSync(join(TEST_TMP_BASE, 'homun-PRIVATE-'))
  const file = join(dir,'main.log')
  const report = () => {
    const raw = execFileSync(process.execPath,['scripts/session-diagnostics.mjs',dir],{encoding:'utf8'})
    expect(raw).not.toContain('PRIVATE')
    expect(raw).not.toContain('session=')
    return JSON.parse(raw)
  }
  try {
    let ms = 0
    const ui = createSessionLog(dir,{now:()=>ms})
    const start = (log: typeof ui) => log.line('boot',{pid:12,version:'1',mode:'ui'})
    start(ui)
    ui.line('lock')
    ui.line('renderer-ready',{ms:1})
    ui.line('daemon-connect-failed',{ms:5,reason:'PRIVATE\n/Users/test/PRIVATE?auth=PRIVATE'})
    ui.line('render-process-gone',{reason:'PRIVATE',exit:1,ms:9})
    const watch = createRendererWatchdog(ui,{reload(){},recreate(){}},{setTimeout:()=>1,clearTimeout(){}})
    watch.onDidFinishLoad()
    ms=10
    watch.onRenderProcessGone()
    expect(readFileSync(file,'utf8')).not.toContain('PRIVATE')
    renameSync(file,file+'.1')
    const other = createSessionLog(dir)
    start(other)
    other.line('lock-denied')
    other.line('renderer-ready',{ms:11})
    ui.line('window-snapshot',{bounds:'PRIVATE'})
    ui.line('daemon-connected',{ms:21,took:3})
    expect(report()).toEqual({renderer:'unconfirmed',faults:1,connectionsFailed:1,engine:'reconnected',
      failure:'unavailable',steps:[{action:'reload',reason:'render-process-gone',ms:10}]})
    ms=30
    watch.onDidFailLoad(true)
    ms=40
    watch.onRenderProcessGone()
    expect(report().steps.map((s:{action:string})=>s.action)).toEqual(['reload','recreate','stop'])
    ui.line('renderer-remounted',{ms:45,frame:0})
    expect(report().renderer).toBe('mounted-without-frame')
    ui.line('renderer-remounted',{ms:50})
    expect(report().renderer).toBe('recovered')
    ui.line('did-fail-load',{code:-3,main:true,desc:'PRIVATE',ms:60})
    const ready = readFileSync(file,'utf8').split('\n').find(l=>l.includes('renderer-remounted ms=50'))!
    appendFileSync(file,ready)
    expect(report().renderer).toBe('unconfirmed')
    expect(report().skipped.partial).toBe(1)
    appendFileSync(file,' PRIVATE\n')
    const next = createSessionLog(dir)
    start(next)
    next.line('lock')
    expect(report()).toMatchObject({skipped:{malformed:1},renderer:'unknown',engine:'unknown',faults:0,connectionsFailed:0,steps:[]})
  } finally { rmSync(dir,{recursive:true,force:true}) }
})

it('bounds large lines, pending launches and duplicate watchdog events across rotation', () => {
  const dir = mkdtempSync(join(TEST_TMP_BASE,'homun-log-size-'))
  const file = join(dir,'main.log')
  const owner = createSessionLog(dir)
  try {
    owner.line('boot',{pid:12,version:'1',mode:'ui'})
    owner.line('lock')
    owner.line('render-process-gone',{ms:1})
    appendFileSync(file, 'PRIVATE'.repeat(2_000_000) + '\n')
    renameSync(file,file+'.1')
    for (let i=0;i<50;i++) createSessionLog(dir).line('boot',{pid:i,version:'1',mode:'ui'})
    for (let i=0;i<7;i++) owner.line('renderer-watchdog',{step:'reload',reason:'render-process-gone',ms:2})
    const report = () => {
      const raw = execFileSync(process.execPath,['--max-old-space-size=32','scripts/session-diagnostics.mjs',dir],{encoding:'utf8'})
      expect(raw).not.toContain('PRIVATE')
      expect(raw.length).toBeLessThan(800)
      return JSON.parse(raw)
    }
    expect(report()).toMatchObject({renderer:'unconfirmed',faults:1,skipped:{oversized:1,evicted:18,extraSteps:4}})
    owner.line('renderer-remounted',{ms:10})
    appendFileSync(file,'incomplete PRIVATE')
    expect(report()).toMatchObject({renderer:'recovered',skipped:{oversized:1,partial:1}})
    // A further rotation can remove the only lock evidence.
    rmSync(file+'.1')
    expect(report().session).toBe('unknown')
  } finally { rmSync(dir,{recursive:true,force:true}) }
})

it('limits enforced CSP categories to the owner across rotation', async () => {
  const { firstCspBlock, cspCategory } = await import('../../shared/csp-diagnostics')
  const first = firstCspBlock()
  expect(first('PRIVATE')).toBe(false)
  expect(cspCategory('PRIVATE')).toBe('other')
  expect(first('connect-src')).toBe(true)
  expect(first('connect-src')).toBe(false)
  const dir = mkdtempSync(join(TEST_TMP_BASE,'csp-'))
  try {
    const owner = createSessionLog(dir)
    owner.line('boot',{pid:1,mode:'ui'})
    owner.line('lock')
    owner.line('csp-block',{category:'connect-src'})
    renameSync(join(dir,'main.log'),join(dir,'main.log.1'))
    const second = createSessionLog(dir)
    second.line('boot',{pid:2,mode:'ui'})
    second.line('lock-denied')
    second.line('csp-block',{category:'img-src'})
    owner.line('csp-block',{category:'PRIVATE'})
    owner.line('csp-block',{category:'connect-src'})
    owner.line('csp-block',{category:'script-src-elem'})
    const raw = execFileSync(process.execPath,['scripts/session-diagnostics.mjs',dir],{encoding:'utf8'})
    expect(raw).not.toContain('PRIVATE')
    expect(JSON.parse(raw)).toMatchObject({ cspBlocks:['connect-src','script-src-elem'], skipped:{malformed:1} })
  } finally { rmSync(dir,{recursive:true,force:true}) }
})

it('recognizes only the exact configured startup failure and never stores its text', () => {
  const events: unknown[] = []
  const log = withSession({ sinceBoot: () => 0, line: (_, fields) => events.push(fields) }, 'PRIVATE timeout')
  log.line('daemon-connect-failed', { reason: 'PRIVATE timeout' })
  log.line('daemon-activate-failed', { reason: 'PRIVATE timeout /path' })
  expect(events).toMatchObject([{ reason: 'startup-timeout' }, { reason: 'unavailable' }])
  expect(JSON.stringify(events)).not.toContain('PRIVATE')
})
