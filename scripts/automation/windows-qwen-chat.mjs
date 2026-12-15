import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, readdirSync, linkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openDesktopChat } from './desktop-turn.mjs'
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
  const name = 'Qwen Windows'
  const bot = await s.rpc(`createAgent(${quote(name)}, "Rispondi in italiano con il solo risultato richiesto. Usa send_to_user per la risposta finale. Non usare altri strumenti.")`)
  const id = quote(bot.id)
  const dir = join(profile, 'data', 'models')
  mkdirSync(dir, { recursive: true })
  linkSync(join(staged, files[0]), join(dir, files[0]))
  const status = await s.rpc('localModelStatus()')
  assert.equal(status.state, 'ready')
  assert.equal(status.model.id, 'qwen3.5-4b')
  await s.rpc(`updateAgent(${id}, {providerId: 'homun-local', model: 'qwen3.5-4b'})`)
  let guide = await s.rpc('onboardingState()')
  if (guide.needed && !guide.state) guide = await s.attendi('(async()=>{const x=await window.sandbot.onboardingState();return x.state && x})()')
  for (let i = 0; guide.guideOpen && i < 8; i++) {
    await s.rpc(`onboardingAdvance(${quote(guide.state.step)}, 'skipped')`)
    guide = await s.rpc('onboardingState()')
  }
  await openDesktopChat(s, bot.id, name)
  // Each variant starts in a separate profile with a fresh llama-server.
  const variant = process.argv.includes('--compact') ? 'compact' : 'baseline'
  const trace = join(profile, 'data', 'llm-trace.jsonl')
  const rows = []
  for (const task of cases) {
    const before = await usage(s)
    const cold = !(await s.rpc('localModelStatus()')).server.running
    console.log('Starting Qwen chat case', task.id, {cold})
    await s.eval(`const area=document.querySelector('form textarea');area.focus();
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(area,${quote(task.prompt)});
      area.dispatchEvent(new Event('input',{bubbles:true}))`)
    await s.attendi(`document.querySelector('form textarea').value===${quote(task.prompt)}`)
    const start = performance.now()
    await s.eval("document.querySelector('form textarea').form.requestSubmit()")
    const result = await s.attendi(`(async()=>{
      const entries=await window.sandbot.getEntries(${id})
      const u=entries.find(e=>e.kind==='message' && e.role==='user' && e.content.includes(${quote(task.prompt)}))
      if(!u) return false
      const turn=entries.filter(e=>e.id>u.id)
      const final=turn.find(e=>e.kind==='send-message' && e.role==='assistant' && e.meta?.final===true)
      if(!final?.content) return false
      const normalize=x=>x.replace(/[\x60*_]/g,'').replace(/\\s+/g,' ').trim()
      const answer=normalize(final.content)
      const bubbles=[...document.querySelectorAll('main [data-testid="message-copy"]')]
        .map(b=>b.closest('.group')?.firstElementChild).filter(b=>b?.getClientRects().length)
      if(!answer || !bubbles.some(b=>normalize(b.innerText).includes(answer))) return false
      return { answer:final.content, tools:turn.filter(e=>e.kind==='tool-result').length }
    })()`, { entro: 300000, motivo:'Visible final reply for '+task.id })
    const duration = elapsed(start)
    const after = await usage(s)
    const records = readFileSync(trace, 'utf8').trim().split('\n').map(line => JSON.parse(line))
    assert.equal(records.length, after.calls)
    const { firstTokenMs, totalMs, systemBytes, toolsBytes, toolsCount, reasoningFirstMs } = records[before.calls]
    const row = { variant, firstTokenMs, reasoningFirst: reasoningFirstMs != null,
      totalMs, systemBytes, toolsBytes, toolsCount, task:task.id, cold, ms:duration, calls:after.calls-before.calls,
      input:after.input-before.input, output:after.output-before.output, tools:result.tools, correct:task.check(result.answer) }
    console.log('Qwen chat metrics', JSON.stringify(row))
    rows.push(row)
    if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY,
      '| ' + [variant, row.task, cold ? 'cold':'warm', row.ms, firstTokenMs ?? "n/a", totalMs, systemBytes, toolsBytes, row.calls, row.input, row.output, row.tools, row.correct].join(' | ') + ' |\n', {flag:'a'})
    assert.ok(row.calls > 0 && row.output > 0 && (await s.rpc('localModelStatus()')).server.running, 'No measured local generation')
  }
  assert.deepEqual(rows.map(r => r.cold), [true, false, false])
  assert.equal(rows.length, 3)
  // Compare only the matched cold task. Warm turns include conversation history.
  const baseline = join(process.env.RUNNER_TEMP, 'qwen-baseline.json')
  const first = rows[0]
  if (variant === 'baseline') {
    writeFileSync(baseline, JSON.stringify(first))
  } else {
    const original = JSON.parse(readFileSync(baseline, 'utf8'))
    assert.equal(first.task, original.task)
    assert.equal(first.toolsCount, original.toolsCount)
    assert.ok(first.input > 0 && first.input < original.input, 'Initial context did not shrink')
    console.log('Qwen cold comparison', JSON.stringify({
      fewerInputTokens: original.input - first.input,
      visibleMsSaved: original.ms - first.ms,
      firstDeltaMsSaved: original.firstTokenMs == null || first.firstTokenMs == null
        ? null : original.firstTokenMs - first.firstTokenMs
    }))
  }
  assert.ok(rows.every(r=>r.correct), 'Incorrect Qwen response, see per-case results')
}
