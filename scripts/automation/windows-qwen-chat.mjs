import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, readdirSync, linkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openDesktopChat } from './desktop-turn.mjs'
import { measureReuse } from './qwen-reuse.mjs'
import { exerciseFiles } from './windows-qwen-files.mjs'
import { cases } from './windows-qwen-cases.mjs'

const quote = JSON.stringify
const elapsed = start => Math.round(performance.now() - start)
const usage = async s => {
  const rows = await s.rpc('usageSummary()')
  assert.ok(rows.every(r => r.providerKind === 'homun-local' && r.model === 'qwen3.5-4b'), 'Unexpected provider')
  return rows.reduce((totals, r) => ({ calls: totals.calls + r.calls, input: totals.input + r.input,
    output: totals.output + r.output }), { calls: 0, input: 0, output: 0 })
}

export async function verifyQwenChat(s, profile) {
  const staged = join(process.env.RUNNER_TEMP, 'homun-qwen-chat')
  const files = readdirSync(staged)
  assert.equal(files.length, 1)
  assert.ok(files[0].endsWith('.gguf'))
  // Create both bots before the model is available to avoid introduction turns.
  const bots = []
  for (const name of ['Alba', 'Bruno']) {
    const bot = await s.rpc(`createAgent(${quote(name)}, "Rispondi in italiano con il solo risultato richiesto. Per i file usa solo leggi_file o scrivi_file come richiesto. Non usare altri strumenti.")`)
    bots.push({ id: quote(bot.id), rawId: bot.id, name })
  }
  let id = bots[0].id
  const dir = join(profile, 'data', 'models')
  mkdirSync(dir, { recursive: true })
  linkSync(join(staged, files[0]), join(dir, files[0]))
  const status = await s.rpc('localModelStatus()')
  assert.equal(status.state, 'ready')
  assert.equal(status.model.id, 'qwen3.5-4b')
  for (const bot of bots) await s.rpc(`updateAgent(${bot.id}, {providerId: 'homun-local', model: 'qwen3.5-4b'})`)
  let guide = await s.rpc('onboardingState()')
  if (guide.needed && !guide.state) guide = await s.attendi('(async()=>{const x=await window.sandbot.onboardingState();return x.state && x})()')
  for (let i = 0; guide.guideOpen && i < 8; i++) {
    await s.rpc(`onboardingAdvance(${quote(guide.state.step)}, 'skipped')`)
    guide = await s.rpc('onboardingState()')
  }
  await openDesktopChat(s, bots[0].rawId, bots[0].name)
  // Each variant starts in a separate profile with a fresh llama-server.
  const variant = process.argv.includes('--compact-tools') ? 'compact' : 'baseline'
  const trace = join(profile, 'data', 'llm-trace.jsonl')
  const rows = []
  async function send(task) {
    const before = await usage(s)
    const cold = !(await s.rpc('localModelStatus()')).server.running
    console.log('Starting Qwen chat case', task.id, {cold})
    await s.eval(`const area=document.querySelector('form textarea');area.focus();
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(area,${quote(task.prompt)});
      area.dispatchEvent(new Event('input',{bubbles:true}))`)
    await s.attendi(`document.querySelector('form textarea').value===${quote(task.prompt)}`)
    const start = performance.now()
    await s.eval("document.querySelector('form textarea').form.requestSubmit()")
    if (task.decide) await task.decide(task.prompt)
    const result = await s.attendi(`(async()=>{
      const entries=await window.sandbot.getEntries(${id})
      const u=entries.find(e=>e.kind==='message' && e.role==='user' && e.content.includes(${quote(task.prompt)}))
      if(!u) return false
      const turn=entries.filter(e=>e.id>u.id)
      const final=turn.find(e=>e.kind==='send-message' && e.role==='assistant' && e.meta?.final===true)
      if(!final?.content) {
        const error=turn.find(e=>e.kind==='notice' && ['notice.modelNotResponding','notice.modelError'].includes(e.meta?.ui?.id))
        return error ? {failure:error.meta.ui.id} : false
      }
      const normalize=x=>x.replace(/[\x60*_]/g,'').replace(/\\s+/g,' ').trim()
      const answer=normalize(final.content)
      const bubbles=[...document.querySelectorAll('main [data-testid="message-copy"]')]
        .map(b=>b.closest('.group')?.firstElementChild).filter(b=>b?.getClientRects().length)
      if(!answer || !bubbles.some(b=>normalize(b.innerText).includes(answer))) return false
      return { answer:final.content, tools:turn.filter(e=>e.kind==='tool-result').length }
    })()`, { entro: 480000, motivo:'Visible final reply for '+task.id })
    if (result.failure) throw Error(task.id + ': ' + result.failure + ' after ' + elapsed(start) + ' ms')
    const duration = elapsed(start)
    const after = await usage(s)
    const records = readFileSync(trace, 'utf8').trim().split('\n').map(line => JSON.parse(line))
    assert.equal(records.length, after.calls)
    const { firstTokenMs, totalMs, systemBytes, toolsBytes, toolsCount, reasoningFirstMs } = records[before.calls]
    const reuse = measureReuse(records.slice(before.calls))
    const row = { variant, firstInput: records[before.calls].usage?.input, firstCached: records[before.calls].usage?.cacheRead, cached: reuse.skipped ? null : reuse.cached, ratio: reuse.skipped ? null : reuse.ratio,
      firstTokenMs, reasoningFirst: reasoningFirstMs != null,
      totalMs, systemBytes, toolsBytes, toolsCount, task:task.id, cold, ms:duration, calls:after.calls-before.calls,
      input:after.input-before.input, output:after.output-before.output, tools:result.tools, correct:task.check(result.answer) }
    console.log('Qwen chat metrics', JSON.stringify(row))
    rows.push(row)
    if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY,
      '| ' + [variant, row.task, cold ? 'cold':'warm', row.ms, firstTokenMs ?? "n/a", totalMs, systemBytes, toolsBytes, row.calls, row.input, row.cached ?? "n/a", row.output, row.tools, row.correct].join(' | ') + ' |\n', {flag:'a'})
    assert.ok(row.calls > 0 && row.output > 0 && (await s.rpc('localModelStatus()')).server.running, 'No measured local generation')
    const entries = await s.rpc(`getEntries(${id})`)
    const user = entries.findLast(e => e.role === 'user' && e.content.includes(task.prompt))
    return entries.filter(e => e.id > user.id)
  }
  await send(cases[0])
  id = bots[1].id
  await openDesktopChat(s, bots[1].rawId, bots[1].name)
  assert.ok(!(await s.rpc(`getEntries(${id})`)).some(e => e.role === 'user'))
  await send(cases[1])
  await send(cases[2])
  assert.deepEqual(rows.map(r => r.cold), [true, false, false])
  await exerciseFiles(s, profile, id, send)
  const baseline = join(process.env.RUNNER_TEMP, 'qwen-tools.json')
  if (variant === 'baseline') {
    writeFileSync(baseline, JSON.stringify(rows))
  } else {
    const original = JSON.parse(readFileSync(baseline, 'utf8'))
    assert.deepEqual(rows.map(r => r.task), original.map(r => r.task))
    for (const [i, row] of rows.entries()) {
      const previous = original[i]
      assert.equal(row.toolsCount, previous.toolsCount)
      assert.ok(row.toolsBytes < previous.toolsBytes, 'Expected smaller tool index')
      console.log('Qwen tools comparison', JSON.stringify({
        task: row.task, fewerFirstInputTokens: previous.firstInput - row.firstInput,
        fewerInputTokens: previous.input - row.input,
        visibleMsSaved: previous.ms - row.ms,
        firstDeltaMsSaved: previous.firstTokenMs == null || row.firstTokenMs == null
          ? null : previous.firstTokenMs - row.firstTokenMs
      }))
    }
    assert.ok(rows[0].firstInput < original[0].firstInput, 'Expected fewer cold input tokens')
    assert.ok(rows[0].systemBytes < original[0].systemBytes, 'Expected shorter group instructions')
  }
  assert.ok(rows.every(r=>r.correct), 'Incorrect Qwen response, see per-case results')
}
