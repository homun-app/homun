import type { MissionSource } from '../../shared/types/groups'

// The coordinator returns free text. Only literal references have a reliable
// criterion mapping. Other edits need a person to judge their scope.
export function compareDelivery(before: string, after: string, sources: MissionSource[],
  checks: boolean[], targets: number[] | null) {
  const normalize = (s: string) => s.normalize('NFC').replace(/\r\n?/g, '\n')
  const oldText = normalize(before)
  const newText = normalize(after)
  const preserved = checks.flatMap((checked, i) =>
    (targets ? !targets.includes(i) : checked) ? [i] : [])
  const changedEvidence = new Set<number>()
  let oldRest = oldText
  let newRest = newText
  for (const source of sources) {
    const { criterion, citation, excerpt } = source
    const marker = '[' + citation + ']'
    const quote = excerpt ? '«' + excerpt + '» ' + marker : marker
    if (criterion !== null && preserved.includes(criterion)) {
      if (oldText.includes(quote) && !newText.includes(quote)) changedEvidence.add(criterion)
    } else if (criterion !== null && targets?.includes(criterion)) {
      // A shared label cannot be attributed to just the requested criterion.
      if (sources.some(s => s.citation === citation && (s.criterion === null || preserved.includes(s.criterion)))) continue
      // Ignore only the literal requested evidence, never its surrounding claim.
      for (const part of [quote, marker]) {
        oldRest = oldRest.replaceAll(part, ' ')
        newRest = newRest.replaceAll(part, ' ')
      }
    }
  }
  const numbers = (s: string) => s.match(/[+−-]?\d+(?:[.,:/-]\d+)*%?/g) ?? []
  const counts = new Map<string, number>()
  for (const value of numbers(newRest)) counts.set(value, (counts.get(value) ?? 0) + 1)
  const removed = new Set<string>()
  for (const value of numbers(oldRest)) {
    const count = counts.get(value) ?? 0
    if (count) counts.set(value, count - 1)
    else if (removed.size < 8) removed.add(value)
  }
  const comparable = (s: string) => s.replace(/[ \t]+/g, ' ').trim()
  const needsReview = preserved.length > 0 && (changedEvidence.size > 0 || comparable(oldRest) !== comparable(newRest))
  return { before, unchanged: oldText === newText, preserved, changedEvidence: [...changedEvidence],
    removedNumbers: [...removed], needsReview }
}
