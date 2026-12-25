import { expect, it } from 'vitest'
import type { EngrammaSearchHit } from '../engine'
import { contextHits } from '../memory-store'

function hit(snippet: string, semanticRank?: number, support = 'strong'): EngrammaSearchHit {
  return {
    id: snippet, cell: 'bot-a', title: '', snippet, score: 1, support,
    noteType: 'note', tags: [], updatedAt: '', status: 'active',
    explain: { lists: [semanticRank ? 'vector' : 'text'], matchedTerms: [], semanticRank }
  }
}

it('keeps multiple strong paraphrases and corroborated hits beyond a weak vector result', () => {
  const first = hit('first', 1), second = hit('second', 2)
  const weak = hit('weak', 3, 'weak'), distant = hit('distant', 4)
  const lexical = hit('additional', 5)
  lexical.explain!.matchedTerms = ['shipment']
  const all = [first, second, weak, distant, lexical]
  expect(contextHits(all, 'shipment status')).toEqual([first, second, lexical])
  expect(contextHits([weak, second], 'shipment')).toEqual([second])
  expect(contextHits([weak, distant], 'shipment')).toEqual([distant])
  expect(all).toHaveLength(5)
})

it('rejects a lone connective while preserving identifiers and non-Latin characters', () => {
  const unrelated = hit('La parete è avorio')
  const code = hit('Progetto Q'), number = hit('Piano 7'), short = hit('Codice RV')
  const ideogram = hit('水')
  expect(contextHits([unrelated], 'Chi è disponibile?')).toEqual([])
  for (const [query, item] of [['Stato Q', code], ['livello 7', number], ['cerca RV', short], ['cerca 水', ideogram]] as const) {
    expect(contextHits([item], query)).toEqual([item])
  }
})

it('keeps older engine results without explanations and excludes core notes', () => {
  const legacy = { ...hit('legacy'), explain: undefined }
  expect(contextHits([legacy, { ...legacy, tags: ['core'] }], 'unrelated terms')).toEqual([legacy])
})
