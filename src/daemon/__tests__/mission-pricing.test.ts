import { it, expect, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../test-tmp'
import { createAgent, db, setDataDir, setSetting, updateAgent } from '../../main/store/db'
import { createGroup } from '../../main/store/groups'
import { missionCommand, teamMissions } from '../../main/store/missions'
import { inMission } from '../../main/store/mission-context'
import { llmStream } from '../../main/agent/llm'
import { piCacheEntryFor } from '../../main/agent/llm-pi'
import { summarizeWithLlm } from '../../main/agent/compaction'
import { drainMissionCall } from '../../main/agent/call-usage'
import type { ModelPriceMap } from '../../shared/types'

it('prices mission compaction and the turn separately with the saved cache rates', async () => {
  const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-pricing-'))
  setDataDir(dir)
  const provider = { id: 'price-test', name: 'Test', kind: 'ollama' as const, enabled: true, baseUrl: 'http://127.0.0.1:9', apiKey: '' }
  const model = 'alfa:cloud'
  const prices = { [provider.id]: { [model]: { input: 2, output: 3, cacheRead: 0.5, cacheWrite: 4 } } }
  const stream = vi.spyOn(piCacheEntryFor(provider).models, 'streamSimple').mockImplementation((async function* () {
    yield { type: 'text_delta', delta: 'Alfa' }
    yield { type: 'done', reason: 'stop', message: { usage: {
      input: 1000, output: 500, cacheRead: 200, cacheWrite: 100, cost: { total: 0 }
    } } }
  }) as never)
  try {
    setSetting('providers', [provider])
    setSetting('providers.modelPrices', prices)
    const lead = createAgent('Ada', 'Coordinator').id
    updateAgent(lead, { providerId: provider.id, model })
    const { id } = createGroup('Studio', '', lead, [], lead)
    const root = missionCommand(id, { action: 'start', objective: 'Alfa', criteria: ['Price'] })
    const request = (modelPrices?: ModelPriceMap) => llmStream(provider, model, [{ role: 'user', content: 'Alfa' }],
      [], new AbortController().signal, { modelPrices })
    expect((await request().drain()).usage?.costUsd).toBeNull()
    await inMission(root, async () => {
      expect((await request({}).drain()).usage?.costUsd).toBeNull()
      await drainMissionCall({ agentId: lead, providerId: provider.id, providerKind: provider.kind, model, source: 'turn' }, request(prices))
      expect(await summarizeWithLlm(provider, model, 'Brief', text => text, lead)).toBe('Alfa')
    })
    setSetting('providers.modelPrices', {})
    const info = teamMissions(id).get(root)!
    expect(info.charges.map(c => c.source)).toEqual(['turn', 'compaction'])
    for (const charge of info.charges) {
      expect(charge).toMatchObject({ calls: 1, cost: 0.004, unknown: 0, cacheRead: 200, cacheWrite: 100 })
    }
    expect(info).toMatchObject({ calls: 2, cost: 0.008, unknown: 0 })
  } finally {
    stream.mockRestore()
    db().close()
    rmSync(dir, { recursive: true, force: true })
  }
})
