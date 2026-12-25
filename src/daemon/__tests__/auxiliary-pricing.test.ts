import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { TEST_TMP_BASE } from '../../test-tmp'
import { piCacheEntryFor } from '../../main/agent/llm-pi'
import {
  appendEntry, createAgent, db, getEntries, listRoutines, modelUsageSummary,
  setDataDir, setSetting, updateAgent
} from '../../main/store/db'
import { createApiContext } from '../api/context'
import { miscMethods } from '../api/misc'
import { routinesMethods } from '../api/routines'
import { JobWorker } from '../worker'

it('prices quick questions and suggestions without saving messages or scheduling work', async () => {
  const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-aux-pricing-'))
  setDataDir(dir)
  const provider = { id: 'aux', name: 'Offline', kind: 'ollama' as const, enabled: true,
    baseUrl: 'http://127.0.0.1:9', apiKey: '' }
  const model = 'fixture:cloud'
  const suggestion = { title: 'Alfa', schedule: '0 9 * * *', description: 'Report' }
  const stream = vi.spyOn(piCacheEntryFor(provider).models, 'streamSimple').mockImplementation((async function* () {
    yield { type: 'text_delta', delta: JSON.stringify([suggestion]) }
    yield { type: 'done', reason: 'stop', message: { usage: {
      input: 1000, output: 500, cacheRead: 200, cacheWrite: 100, cost: { total: 0 }
    } } }
  }) as never)
  try {
    setSetting('providers', [provider])
    const agentId = createAgent('Alfa').id
    updateAgent(agentId, { providerId: provider.id, model })
    const worker = new JobWorker(db(), { now: Date.now, runJob: vi.fn() }, () => {})
    const ctx = createApiContext(() => {}, worker)
    const ask = miscMethods(ctx).quickask!
    const suggest = routinesMethods(ctx)['routines:suggest']!
    expect(await suggest([agentId])).toEqual([])
    expect(stream).not.toHaveBeenCalled()
    appendEntry({ agentId, kind: 'message', role: 'user', content: 'Weekly report' })
    const before = getEntries(agentId)
    for (const input of [2, 4, null]) {
      setSetting('providers.modelPrices', input === null ? {} : {
        [provider.id]: { [model]: { input, output: 3, cacheRead: 0.5, cacheWrite: 4 } }
      })
      expect(await ask([agentId, 'When?'])).toBe(JSON.stringify([suggestion]))
      expect(await suggest([agentId])).toEqual([suggestion])
    }
    expect(stream).toHaveBeenCalledTimes(6)
    expect(getEntries(agentId)).toEqual(before)
    expect(listRoutines(agentId)).toEqual([])
    const totals = modelUsageSummary(undefined, undefined, 'source')
    expect(totals.map(row => row.source).sort()).toEqual(['quick-ask', 'routine-suggest'])
    for (const row of totals) {
      expect(row).toMatchObject({ calls: 3, input: 3000, output: 1500, cacheRead: 600, cacheWrite: 300, costPartial: true })
      const costs = db().prepare('SELECT cost_usd FROM model_usage WHERE agent_id=? AND source=? ORDER BY id').all(agentId, row.source)
      expect(costs).toEqual([{ cost_usd: 0.004 }, { cost_usd: 0.006 }, { cost_usd: null }])
    }
  } finally {
    stream.mockRestore()
    db().close()
    rmSync(dir, { recursive: true, force: true })
  }
})
