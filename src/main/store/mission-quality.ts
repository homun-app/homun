import type { MissionSource, QualityCheck } from '../../shared/types/groups'

// Narrow a shared calculation only for a complete one-to-one set of
// standalone quote/product lines. Any ambiguity keeps the global check.
function citedLines(draft: string, sources: MissionSource[], products: RegExp) {
  const groups = new Map<string, MissionSource[]>()
  for (const source of sources) {
    const numbers = source.excerpt?.match(/\d+/g)
    if (numbers?.length !== 2) continue
    const key = numbers.join(':')
    const group = groups.get(key) ?? []
    group.push(source)
    groups.set(key, group)
  }
  const lines = new Map<MissionSource, number>()
  for (const [key, group] of groups) {
    if (group.length < 2 || new Set(group.map(s => s.criterion)).size !== group.length) continue
    const matches = []
    for (const match of draft.matchAll(products)) {
      if (match[1] + ':' + match[2] === key) matches.push(match)
      if (matches.length > group.length) break
    }
    if (matches.length !== group.length) continue
    const assigned = new Map<MissionSource, number>()
    for (const source of group) {
      const label = '[' + source.citation + ']'
      const quote = '«' + source.excerpt + '» ' + label
      if (source.criterion === null || /[+−-]\d|\d[.,]\d/.test(source.excerpt!) ||
          sources.some(s => s !== source && s.citation === source.citation) ||
          draft.indexOf(label) !== draft.lastIndexOf(label)) break
      const start = draft.indexOf(quote)
      if (start < 0) break
      const left = draft.lastIndexOf('\n', start) + 1
      const right = draft.indexOf('\n', start)
      const line = draft.slice(left, right < 0 ? undefined : right).trim()
      const match = matches.find(m => m.index >= left && (right < 0 || m.index < right))
      if (!match || (line !== quote + ' ' + match[0] && line !== match[0] + ' ' + quote)) break
      assigned.set(source, match.index)
    }
    if (assigned.size === group.length) assigned.forEach((index, source) => lines.set(source, index))
  }
  return lines
}

// Only attribute a simple product to a criterion when its two integer
// operands match that criterion's exact quote. Never execute draft text.
export function productErrors(text: string, sources: MissionSource[]): QualityCheck[] {
  const findings = new Map<number, QualityCheck>()
  const draft = text.normalize('NFC')
  const products = /(?<![\p{L}\d.,+−-])(\d{1,8})[ \t]{0,4}(?:\p{L}{1,15}[ \t]{1,4})?[×x*][ \t]{0,4}(\d{1,8})[ \t]{0,4}(?:€|\p{L}{1,15})?[ \t]{0,4}=[ \t]{0,4}(\d{1,16})(?!\d|[.,]\d)/gu
  const lines = citedLines(draft, sources, products)
  for (const source of sources) {
    const { criterion, excerpt, citation } = source
    const assigned = lines.get(source)
    if (criterion === null || !excerpt || findings.has(criterion)) continue
    const quote = '«' + excerpt + '» [' + citation + ']'
    const numbers = excerpt.match(/\d+/g)
    if (!draft.includes(quote) || numbers?.length !== 2 || /[+−-]\d|\d[.,]\d/.test(excerpt)) continue
    for (const match of draft.matchAll(products)) {
      if (assigned !== undefined && match.index !== assigned) continue
      const [evidence, a, b, total] = match
      if (a !== numbers[0] || b !== numbers[1]) continue
      // Never compare only the leading digits of a grouped number, or
      // an isolated fragment of a larger arithmetic expression.
      const before = draft.slice(Math.max(0, match.index - 24), match.index)
      const after = draft.slice(match.index + evidence.length, match.index + evidence.length + 24)
      if (/\d[ \t]*[+−*/×-][ \t]*$/u.test(before) ||
          /^(?:[\p{Zs}'’]\d|[ \t]*[+−*/×-][ \t]*\d)/u.test(after)) continue
      const expected = BigInt(a!) * BigInt(b!)
      if (expected !== BigInt(total!)) {
        findings.set(criterion, { criterion, evidence, status: 'issue', reason: a + ' × ' + b + ' = ' + expected })
        break
      }
    }
  }
  return [...findings.values()]
}

export function parseQuality(text: string, draft: string, count: number): QualityCheck[] {
  if (text.length > 12000) throw Error('Oversized review')
  const rows = JSON.parse(text)
  if (!Array.isArray(rows) || rows.length !== count) throw Error('Incomplete review')
  return rows.map(({ criterion, status, evidence, reason }, index) => {
    if (criterion !== index || !['issue', 'supported', 'uncertain'].includes(status) ||
      typeof reason !== 'string' || !reason.trim() || reason.length > 400 ||
      typeof evidence !== 'string' || evidence.length > 300 || !draft.includes(evidence) ||
      (status !== 'uncertain' && !evidence.trim())) throw Error('Invalid review evidence')
    return { criterion, status, evidence, reason }
  })
}
