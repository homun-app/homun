import { expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'
import { setDataDir } from '../../store/db'
import { closeMemoryEngine, openMemoryEngine } from '../engine'
import { buildMemorySection, recallMemories, updateMemoryNote, writeMemoryNote } from '../memory-store'
import { indexStoryNote, searchHistory, storyRefOf } from '../history-store'

// Compare the entire returned set, including duplicates. An empty set cannot pass.
function score(actual: string[], expected: string[]) {
  const relevant = new Set(actual.filter(x => expected.includes(x))).size
  return { precision: relevant / actual.length, recall: relevant / expected.length }
}

it('keeps current facts separate from historical evidence and other bots across reopen', async () => {
  const root = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-precision-'))
  const a = 'agent_prec_a', b = 'agent_prec_b'
  const query = 'Orchidea'
  const old = 'Orchidea reparto Ambra', current = 'Orchidea reparto Cobalto', foreign = 'Orchidea reparto Giada'
  const input = { tier: 'core' as const, source: 'test', userTurn: true, contaminated: false }
  try {
    setDataDir(root)
    expect((await openMemoryEngine({ dataDir: root })).available).toBe(true)
    const note = await writeMemoryNote(a, { ...input, content: old })
    await writeMemoryNote(b, { ...input, content: foreign })
    expect(await buildMemorySection(a)).toContain(old)
    await updateMemoryNote(a, { id: note.id.slice(-8), content: current })
    await indexStoryNote(a, 21, 'user', old, 1730000000000)
    await indexStoryNote(a, 22, 'user', current, 1730000100000)
    await indexStoryNote(b, 23, 'user', foreign, 1730000200000)

    for (const phase of ['live', 'reopened']) {
      if (phase === 'reopened') {
        await closeMemoryEngine()
        expect((await openMemoryEngine({ dataDir: root })).available).toBe(true)
      }
      for (const [bot, fact, history] of [[a, current, [21, 22]], [b, foreign, [23]]] as const) {
        const hits = await recallMemories(bot, query)
        const memory = score(hits.map(h => h.snippet), [fact])
        const section = await buildMemorySection(bot)
        expect(section).toContain(fact)
        expect(section).not.toContain('Ambra')
        expect(section).not.toContain(bot === a ? 'Giada' : 'Cobalto')
        const events = await searchHistory(query, bot)
        const story = score(events.map(h => {
          const ref = storyRefOf(h)
          return ref.agentId + '/' + ref.entryId
        }), history.map(id => bot + '/' + id))
        console.info({ phase, bot, memory, story })
        expect(memory).toEqual({ precision: 1, recall: 1 })
        expect(story).toEqual({ precision: 1, recall: 1 })
      }
    }
  } finally {
    await closeMemoryEngine()
    rmSync(root, { recursive: true, force: true })
  }
})
