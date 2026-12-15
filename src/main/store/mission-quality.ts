import type { MissionSource, QualityCheck } from '../../shared/types/groups'

// Only attribute a simple product to a criterion when its two integer
// operands match that criterion's exact quote. Never execute draft text.
export function productErrors(text: string, sources: MissionSource[]): QualityCheck[] {
  const findings = new Map<number, QualityCheck>()
  const draft = text.normalize('NFC')
  const products = /(?<![\p{L}\d.,+−-])(\d{1,8})[ \t]{0,4}(?:\p{L}{1,15}[ \t]{1,4})?[×x*][ \t]{0,4}(\d{1,8})[ \t]{0,4}(?:€|\p{L}{1,15})?[ \t]{0,4}=[ \t]{0,4}(\d{1,16})(?!\d|[.,]\d)/gu
  for (const { criterion, excerpt, citation } of sources) {
    if (criterion === null || !excerpt || findings.has(criterion)) continue
    const quote = '«' + excerpt + '» [' + citation + ']'
    const numbers = excerpt.match(/\d+/g)
    if (!draft.includes(quote) || numbers?.length !== 2 || /[+−-]\d|\d[.,]\d/.test(excerpt)) continue
    for (const match of draft.matchAll(products)) {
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
