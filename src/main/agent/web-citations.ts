import type { TranscriptEntry } from '../../shared/types'
import { resumedWeb } from './resume'

const english = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const italian = ['due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove', 'dieci']
const count = new RegExp('\\b(' + [...english, ...italian, '[2-9]', '10'].join('|') + ')\\s+(?:(?:web|online|recenti|recent|different|diverse)\\s+)?(?:fonti|sources)\\b', 'gi')

export function requestedSources(request: string) {
  if (!/\b(web|online|internet)\b/i.test(request) || !/\b(cerc\w*|trova\w*|consult\w*|verifica\w*|research|check|search|find|read)\b/i.test(request)) return
  const hits = [...request.toLowerCase().matchAll(count)]
  if (hits.length !== 1) return
  const prefix = request.slice(0, hits[0]!.index)
  if (/\b(non|senza|not|without|between|tra|fra|massimo|max|maximum|up to|fino a|circa|around)\b|(?:\d|two|three|four|five|six|seven|eight|nine|due|tre|quattro|cinque|sei|sette|otto|nove)\s*(?:to|or|a|o|[-–—])\s*$/i.test(prefix)) return
  const word = hits[0]![1]!
  return { total: Number(word) || Math.max(english.indexOf(word), italian.indexOf(word)) + 2,
    quotes: /\b(citazion[ei] letteral[ei]|citazion[ei] testual[ei]|direct quotes?|exact quotes?|verbatim)\b/i.test(request) }
}

function address(text: string) {
  try {
    const url = new URL(text)
    if (!/^https?:$/.test(url.protocol)) return
    url.hash = ''
    return url.href
  } catch { return }
}

const spaces = (s: string) => s.replace(/\s+/g, ' ').trim()

// Only report gaps. A literal match says nothing about the inference drawn from it.
export function citationGap(goal: { total: number; quotes: boolean }, answer: string, entries: TranscriptEntry[], opening: number, revision: number) {
  const aliases = new Map<string, Set<string>>()
  const pages = new Map<string, string[]>()
  resumedWeb(entries, opening, revision, opening, (raw, final, body) => {
    const url = address(final)
    if (!url || !body.trim()) return
    for (const key of [url, address(raw)]) {
      if (!key) continue
      if (!aliases.has(key)) aliases.set(key, new Set())
      aliases.get(key)!.add(url)
    }
    if (!pages.has(url)) pages.set(url, [])
    pages.get(url)!.push(spaces(body))
  })
  const cited = new Set<string>()
  const matched = new Set<string>()
  const lines = answer.split('\n')
  const numbered = new Map<string, string[]>()
  const markerOf = (line: string) => /^\s*(\[\d+\])/.exec(line)?.[1]
  if (goal.quotes) for (const line of lines) {
    const marker = markerOf(line)
    if (!marker) continue
    if (!numbered.has(marker)) numbered.set(marker, [])
    numbered.get(marker)!.push(line)
  }
  for (const line of lines) {
    const links = line.match(/https?:\/\/[^\s<>"'\])]+/gi) ?? []
    for (const link of links) {
      const key = address(link)
      const targets = key && aliases.get(key)
      if (!targets || targets.size !== 1) continue
      const url = [...targets][0]!
      cited.add(url)
      if (!goal.quotes || links.length !== 1) continue
      const marker = markerOf(line)
      const candidates = marker ? numbered.get(marker)! : [line]
      if (candidates.filter(l => /https?:\/\//i.test(l)).length !== 1) continue
      const extracts = [...candidates.join('\n').matchAll(/«([^»\n]+)»|“([^”\n]+)”|"([^"\n]+)"/g)]
      if (extracts.length !== 1) continue
      const quote = spaces(extracts[0]!.slice(1).find(Boolean)!)
      if (quote && pages.get(url)!.some(body => body.includes(quote))) matched.add(url)
    }
  }
  if (cited.size < goal.total) return { kind: 'links', found: cited.size, total: goal.total }
  if (goal.quotes && matched.size < goal.total) return { kind: 'quotes', found: matched.size, total: goal.total }
}
