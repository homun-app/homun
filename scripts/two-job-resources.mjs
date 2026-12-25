// macOS, disposable Electron profile only. Sample resident sets separately.
// The model gate guarantees two live requests during every measured input.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { avviaSonda } from './lib/sonda.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { preparaDeterministica } from './lib/scene.mjs'

const s = await avviaSonda({prefix:'sandbot-two-job'})
const model = modelloFinto()
const rss = pid => {
  assert.ok(Number.isInteger(pid) && pid > 1)
  const value = Number(execFileSync('/bin/ps',['-p',String(pid),'-o','rss='],{encoding:'utf8'}).trim())
  assert.ok(value > 0)
  return value
}
function memory() {
  const {pid} = JSON.parse(readFileSync(join(s.data,'data','daemon.lock'),'utf8'))
  const renderers = execFileSync('/usr/bin/pgrep',['-P',String(s.pid),'-f','type=renderer'],{encoding:'utf8'})
    .trim().split(/\s+/).map(Number)
  return {main:rss(s.pid),daemon:rss(pid),renderers:renderers.map(rss).reduce((a,b)=>a+b),count:renderers.length}
}
const open = async bot => {
  await s.clicRigaBarra(bot.name)
  await s.attendi(`document.querySelector('form textarea')?.placeholder?.includes(${JSON.stringify(bot.name)})`)
}
const typeDraft = async text => {
  await s.eval(`const field = document.querySelector('form textarea')
    window.sample = null
    field.addEventListener('input', () => {
      const t = performance.now()
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (field.isConnected && field.value === ${JSON.stringify(text)}) window.sample = performance.now() - t
      }))
    }, {once:true, capture:true})
    return true`)
  await s.scrivi('form textarea',text)
  await s.attendi('window.sample !== null',{entro:5000,motivo:'two frames with the draft'})
  return s.eval('return window.sample')
}
let porta, release
try {
  ;({porta} = await s.avvia())
  const {ctx} = await preparaDeterministica(s,{providerPort:await model.avvia()})
  const bots = [{id:ctx.mainBot.id,name:ctx.mainName},ctx.others[0]]
  await open(bots[0])
  const idleFrameMs = await typeDraft('Bozza iniziale')
  await s.scrivi('form textarea','')
  await sleep(600)
  const initial = memory()
  model.mode = 'tools'
  model.requests.length = 0
  const wait = new Promise(resolve => { release = resolve })
  for (const [i,bot] of bots.entries()) {
    model.script.push({wait,text:'Risultato locale ' + i})
    // Never retry the submission through the probe's RPC helper.
    await s.eval(`return await window.sandbot.sendMessage(${JSON.stringify(bot.id)},'Prova carico ${i}')`)
    for (let n=0;n<150 && model.requests.length < i+1;n++) await sleep(50)
    assert.equal(model.requests.length,i+1)
    assert.ok(model.requests[i].lastUser.includes('Prova carico ' + i))
  }
  await s.eval(`window.gaps=[]; window.tasks=[]
    let previous = performance.now()
    window.monitor = setInterval(() => {
      const now = performance.now()
      window.gaps.push(Math.max(0,now-previous-20))
      previous=now
    },20)
    window.observer = new PerformanceObserver(events => {
      for (const entry of events.getEntries()) window.tasks.push(entry.duration)
    })
    window.observer.observe({entryTypes:['longtask']})
    return true`)
  const samples = [], frames = [], rpc = []
  for (let i=0;i<6;i++) {
    await open(bots[(i+1)%2])
    frames.push(await typeDraft('Appunti ' + i))
    rpc.push(await s.eval('const t = performance.now(); await window.sandbot.listAgents(); return performance.now()-t'))
    samples.push(memory())
    await sleep(250)
  }
  const renderer = await s.eval(`clearInterval(window.monitor)
    window.observer.disconnect()
    const gaps = window.gaps.sort((a,b)=>a-b)
    return {samples:gaps.length,maxLagMs:Math.max(...gaps),p99LagMs:gaps[Math.ceil(gaps.length*0.99)-1],
      longTasks:window.tasks.length,maxLongTaskMs:Math.max(0,...window.tasks)}`)
  assert.ok(renderer.samples>0)
  assert.equal(model.requests.length,2)
  release()
  for (const [i,bot] of bots.entries()) {
    await s.attendi(`(async () => (await window.sandbot.getEntries(${JSON.stringify(bot.id)}))
      .some(e=>e.kind==='send-message' && e.content==='Risultato locale ${i}'))()`,{entro:15000})
  }
  await sleep(1000)
  const after = memory()
  for (const [i,bot] of bots.entries()) {
    await open(bot)
    await s.attendi(`document.querySelector('form textarea')?.value==='Appunti ${5-i}'`)
    const entries = await s.rpc(`getEntries(${JSON.stringify(bot.id)})`)
    assert.deepEqual(entries.filter(e=>e.kind==='send-message' && e.content.startsWith('Risultato locale '))
      .map(e=>e.content),['Risultato locale '+i])
  }
  assert.equal(model.requests.length,2)
  const peak = Object.fromEntries(Object.keys(initial).map(k=>[k,Math.max(...samples.map(v=>v[k]))]))
  console.log('PASS two jobs',JSON.stringify({idleFrameMs,frames,rpc,renderer,rssKiB:{initial,peak,after}}))
} finally {
  release?.()
  model.chiudi()
  const clean = await s.fine({porta})
  assert.deepEqual(clean.cartelleRimaste,[])
  assert.deepEqual(clean.tentativiLocali,[])
  assert.deepEqual(clean.llamaDellaCorsa,[])
}
