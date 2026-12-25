import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { fauxProvider } from '@earendil-works/pi-ai'
import { TEST_TMP_BASE } from '../../test-tmp'
import { reviewWithConfiguredModel } from '../../main/agent/auto-review'
import { drainMissionCall } from '../../main/agent/call-usage'
import { piCacheEntryFor, streamPi } from '../../main/agent/llm-pi'
import { db, modelUsageSummary, setDataDir, setSetting } from '../../main/store/db'

const provider = { id: 'judge', name: 'Offline', kind: 'ollama' as const, enabled: true,
  baseUrl: 'http://127.0.0.1:9', apiKey: '' }
const model = 'fixture:cloud'
const usage = { input: 1000, output: 500, cacheRead: 200, cacheWrite: 100, cost: { total: 0 } }
function price(input?: number) {
  setSetting('providers.modelPrices', input === undefined ? {} : {
    [provider.id]: { [model]: { input, output: 3, cacheRead: 0.5, cacheWrite: 4 } }
  })
}
const costs = () => db().prepare("SELECT cost_usd FROM model_usage WHERE source='review' ORDER BY id").all()
const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-review-pricing-'))
setDataDir(dir)

it('prices each personal review at dispatch and keeps failed attempts separate', async () => {
  let calls = 0
  const stream = vi.spyOn(piCacheEntryFor(provider).models, 'streamSimple').mockImplementation((async function* () {
    calls++
    if (calls === 1) price(4) // in flight, before the second structured decision request
    if (calls === 4) {
      yield { type: 'error', reason: 'error', error: { errorMessage: 'invalid request', usage } }
      return
    }
    if (calls > 1) yield { type: 'toolcall_end', contentIndex: 0, toolCall: {
      id: 'check', name: 'report_decision', arguments: { decision: 'ask', basis: 'request' }
    } }
    yield { type: 'done', reason: 'stop', message: { usage } }
  }) as never)
  try {
    setSetting('providers', [provider])
    setSetting('autoReview', { providerId: provider.id, model })
    const review = () => reviewWithConfiguredModel({
      tool: 'run-command', args: { command: 'ls' }, neverAuto: false, untrustedTurn: false
    }, 'en', 'auto')
    price(2)
    expect((await review())?.outcome).toMatchObject({ ok: true, decision: 'ask' })
    price()
    expect((await review())?.outcome.ok).toBe(true)
    price(6)
    expect((await review())?.outcome.ok).toBe(false)
    expect(calls).toBe(4)
    expect(costs()).toEqual([0.004, 0.006, null, 0.008].map(cost_usd => ({ cost_usd })))
    expect(modelUsageSummary(undefined, undefined, 'source')).toMatchObject([
      { source: 'review', calls: 4, input: 4000, output: 2000, costPartial: true }
    ])

    for (const abort of [false, true]) {
      const controller = new AbortController()
      let attempts = 0
      const transport = streamPi({
        async *streamSimple() {
          if (++attempts === 1) {
            yield { type: 'error', reason: 'error', error: { errorMessage: '503 unavailable',
              usage: abort ? undefined : { ...usage, cost: { total: 0.02 } } } }
            if (abort) queueMicrotask(() => controller.abort())
            return
          }
          yield { type: 'done', reason: 'stop', message: { usage: { ...usage, cost: { total: 0.03 } } } }
        }
      } as never, { ...fauxProvider().getModel(), api: 'mistral-conversations' } as never,
      { fromCatalog: true, local: false }, [{ role: 'user', content: 'Test' }], [], controller.signal)
      const result = drainMissionCall({ agentId: null, providerId: 'offline', providerKind: 'mistral',
        model: 'test', source: 'review' }, transport)
      if (abort) await expect(result).rejects.toThrow()
      else await result
      expect(attempts).toBe(abort ? 1 : 2)
    }
    price(80)
    expect(costs()).toEqual([0.004, 0.006, null, 0.008, 0.02, 0.03, null].map(cost_usd => ({ cost_usd })))
  } finally {
    stream.mockRestore()
    db().close()
    rmSync(dir, { recursive: true, force: true })
  }
})
