// Opt in only with a disposable local OpenAI-compatible server.
// HOMUN_DRAFT_PORT=... HOMUN_DRAFT_MODEL=... vitest run --config vitest.eval.config.ts eval/fixed-drafts.eval.ts
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { TEST_TMP_BASE } from '../src/test-tmp'
import { setDataDir } from '../src/main/store/db'
import { systemPrompt, withLanguage } from '../src/main/agent/prompts'
import { llmStream } from '../src/main/agent/llm'
import { matchesDraft } from './fixed-drafts'
import { selectDrafts } from './constraint-drafts'

const port = process.env.HOMUN_DRAFT_PORT
it.runIf(port)('checks fixed drafts and records usage even for rejected answers', async () => {
  // HOMUN_DRAFT_SUITE=constraints selects prepared histories only. No compaction call.
  const drafts = selectDrafts(process.env.HOMUN_DRAFT_SUITE)
  const model = process.env.HOMUN_DRAFT_MODEL
  if (!model || !port || !/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) throw Error('Invalid local draft endpoint')
  const root = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-fixed-'))
  try {
    setDataDir(root)
    const provider = { id: 'eval', name: 'Local', kind: 'openai-compatible' as const, enabled: true,
      baseUrl: 'http://127.0.0.1:' + port + '/v1', apiKey: '' }
    const system = withLanguage(systemPrompt({ id: 'agent_eval', name: 'Ada', description: 'Ada, assistente personale.',
      providerId: provider.id, model, status: 'idle', unread: 0, createdAt: 1 }), 'it')
    const manifest = []
    const snapshot = []
    for (const item of drafts) {
      const { id, question, expected } = item
      const history = 'history' in item ? item.history : []
      const rid: number = snapshot.length + 1
      let accepted = false
      let cost: number | null = null
      try {
        const d = await llmStream(provider, model, [{ role: 'system', content: system }, ...history,
          { role: 'user', content: question }], [], AbortSignal.timeout(120000), { maxRetries: 0, temperature: 0 }).drain()
        cost = d.usage?.costUsd ?? null
        accepted = matchesDraft(expected, d.text, d.finishReason, d.toolCalls.length)
        console.info('Draft', JSON.stringify({ id, accepted, finish: d.finishReason, usage: d.usage, text: d.text }))
      } catch {
        console.info('Draft', JSON.stringify({ id, accepted, finish: 'error' }))
      }
      snapshot.push({ id: rid, root: rid, cost_usd: cost })
      manifest.push({ result: id, accepted, stages: [{ kind: 'attempt', root: rid, ids: [rid] }] })
    }
    console.info('Ledger', JSON.stringify({ model, snapshot, manifest }))
    expect(manifest.filter(r => !r.accepted).map(r => r.result)).toEqual([])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
