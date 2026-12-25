import { expect, it } from 'vitest'
import { formatWebFetchEvidence, formatWebSearchEvidence } from '../../../shared/agent-message'
import type { TranscriptEntry } from '../../../shared/types'
import { citationGap, requestedSources } from '../web-citations'

it.each(['Cerca sul web fino a tre fonti', 'Cerca online 2-3 fonti', 'Find 2 to 3 web sources',
  'Cerca sul web due o tre fonti', 'Cerca 3 fonti', 'Find three links online',
  'Do not search the web for three sources', 'Find two web sources and three sources online'
])('avoids implicit or ambiguous requirements: %s', request => {
  expect(requestedSources(request)).toBeUndefined()
})

it('only checks extracts when requested', () => {
  expect(requestedSources('Cerchi sul web tre fonti recenti?')).toEqual({ total: 3, quotes: false })
  expect(requestedSources('Find 10 online sources with direct quotes')).toEqual({ total: 10, quotes: true })
})

const goal = { total: 2, quotes: true }
const a = 'https://news.example/2026?id=1'
const b = 'https://news.example/2026?id=2'
const alias = 'https://short.example/item'
function transcript() {
  const rows: TranscriptEntry[] = []
  const add = (kind: TranscriptEntry['kind'], role: TranscriptEntry['role'], content: string, meta: Record<string, unknown>) =>
    rows.push({ id: rows.length + 1, agentId: 'alfa', kind, role, content, meta, createdAt: 0 })
  add('message', 'user', 'Find two web sources with direct quotes', {})
  const read = (url: string, text: string, finalUrl = url, meta = {}, name = 'web_fetch') => {
    const id = String(rows.length)
    add('tool-call', 'assistant', name, { name, id, arguments: JSON.stringify({ url }) })
    add('tool-result', 'system', name === 'web_fetch' ? formatWebFetchEvidence(finalUrl, text, url)
      : formatWebSearchEvidence('query', text), { callId: id, webContent: true, webEvidence: true, finalUrl, ...meta })
  }
  return { rows, read }
}

it('matches only contiguous extracts from the cited page, across separate numbered lines', () => {
  const { rows, read } = transcript()
  read(alias, 'HTTP 200 · 8 ms\nDati: due   giorni', a)
  read(b, 'Trecento persone')
  const answer = '[1] «due giorni»\n[2] «Trecento persone»\n[1] ' + alias + '\n[2] ' + b
  expect(citationGap(goal, answer, rows, 1, 0)).toBeUndefined()
  expect(citationGap(goal, answer.replace(alias, b).replace('[2] ' + b, '[2] ' + a), rows, 1, 0))
    .toEqual({ kind: 'quotes', found: 0, total: 2 })
  for (const quote of ['HTTP 200', 'tre giorni', 'due…giorni', 'due giorni» «due giorni']) {
    expect(citationGap(goal, answer.replace('due giorni', quote), rows, 1, 0)).toEqual({ kind: 'quotes', found: 1, total: 2 })
  }
  expect(citationGap(goal, answer.replace(b, a + '#other'), rows, 1, 0)).toEqual({ kind: 'links', found: 1, total: 2 })
})

it('keeps snippets, unread links and failed pages out of the count', () => {
  const { rows, read } = transcript()
  read(a, 'A')
  read(b, 'B', b, {}, 'web_search')
  read(b, 'B', b, { webError: 'maintenance' })
  read(b, 'B', b, { jsBuilt: true })
  read(b, '[the page ended: 1 characters in total, no segment past offset 5]')
  const answer = '«A» ' + a + '\n«B» ' + b
  expect(citationGap(goal, answer, rows, 1, 0)).toEqual({ kind: 'links', found: 1, total: 2 })
  expect(citationGap(goal, answer, rows, 1, 3)).toEqual({ kind: 'links', found: 0, total: 2 })
})
