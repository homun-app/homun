// Display aid only. Never infer a date, availability or price from this excerpt.
export function requestedMinutes(text: string): number | undefined {
  const match = /\b(?:alle|dalle|ore|around|at|from|by)\s+(\d{1,2})(?:[:.](\d{2}))?\b(?:\s*(am|pm|di sera|del pomeriggio))?/i.exec(text)
  if (!match) return
  const hour = Number(match[1]), minute = Number(match[2] ?? 0)
  if (hour > 23 || minute > 59 || (match[3] && hour > 12)) return
  return (match[3] ? hour % 12 + (match[3].toLowerCase() === 'am' ? 0 : 12) : hour) * 60 + minute
}

export function timeExcerpt(snapshot: string, minutes: number): string {
  const lines = snapshot.split('\n')
  const rows: {line: number; delta: number}[] = []
  for (const [line, value] of lines.entries()) {
    if (/https?:|\/url:/.test(value)) continue
    const match = /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(value)
    if (!match) continue
    const delta = Math.abs(Number(match[1])*60 + Number(match[2]) - minutes)
    if (delta <= 60) rows.push({line,delta})
  }
  const picked = new Set<number>()
  for (const {line} of rows.sort((a,b) => a.delta - b.delta).slice(0,4)) {
    for (let i=Math.max(0,line-2); i<Math.min(lines.length,line+16); i++) picked.add(i)
  }
  const ordered = [...picked].sort((a,b) => a-b)
  return ordered.map((i,n) => (n && ordered[n-1] !== i-1 ? '…\n' : '')+lines[i]!.trimEnd()).join('\n').slice(0,4000)
}
