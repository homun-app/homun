export type Change = { kind: 'same' | 'added' | 'removed'; text: string }

// Word-level comparison with a bounded table. For a large change, preserve
// the common edges and show the entire replaced middle without truncation.
export function missionDiff(before: string, after: string): Change[] {
  const split = (s: string) => s.normalize('NFC').replace(/\r\n?/g, '\n').match(/«[^»\n]{1,300}» \[[^\]\n]{1,120}\]|[+−-]?\d+(?:[.,:/-]\d+)*%?|[\p{L}\p{M}\p{N}_]+|\s+|./gu) ?? []
  const a = split(before), b = split(after)
  let start = 0, endA = a.length, endB = b.length
  while (start < endA && a[start] === b[start]) start++
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB-- }
  const changes: Change[] = []
  function add(kind: Change['kind'], text: string) {
    if (!text) return
    const last = changes.at(-1)
    if (last?.kind === kind) last.text += text
    else changes.push({kind, text})
  }
  add('same', a.slice(0, start).join(''))
  const n = endA - start, m = endB - start
  if (n && m && (n + 1) * (m + 1) <= 250_000) {
    const width = m + 1
    const lengths = new Uint16Array((n + 1) * width)
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        const k = i * width + j
        lengths[k] = a[start+i] === b[start+j] ? 1 + lengths[k+width+1]! : Math.max(lengths[k+width]!, lengths[k+1]!)
      }
    }
    let i = 0, j = 0
    while (i < n || j < m) {
      const k = i * width + j
      if (i < n && j < m && a[start+i] === b[start+j]) {
        add('same', a[start+i++]!)
        j++
      } else if (j === m || (i < n && lengths[k+width]! >= lengths[k+1]!)) add('removed', a[start+i++]!)
      else add('added', b[start+j++]!)
    }
  } else {
    add('removed', a.slice(start, endA).join(''))
    add('added', b.slice(start, endB).join(''))
  }
  add('same', a.slice(endA).join(''))
  return changes
}
