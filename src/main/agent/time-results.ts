// Display aid only. Never infer a date, availability or price from this excerpt.
export function requestedMinutes(text: string): number | undefined {
  const match = /\b(?:alle|dalle|ore|around|at|from|by)\s+(\d{1,2})(?:[:.](\d{2}))?\b(?:\s*(am|pm|di sera|del pomeriggio))?/i.exec(text)
  if (!match) return
  const hour = Number(match[1]), minute = Number(match[2] ?? 0)
  if (hour > 23 || minute > 59 || (match[3] && hour > 12)) return
  return (match[3] ? hour % 12 + (match[3].toLowerCase() === 'am' ? 0 : 12) : hour) * 60 + minute
}

export const clockLabel = (minutes: number) => [Math.floor(minutes/60), minutes%60].map(n => String(n).padStart(2, '0')).join(':')

/** The time a search form is set to, when it states one and none is within an hour of the one asked. */
export function otherTime(facts: string[], minutes: number): string | undefined {
  const set = facts.map(f => /(?:^|\s)(([01]?\d|2[0-3]):([0-5]\d))$/.exec(f.trim())).filter(m => m !== null)
  if (set.some(m => Math.abs(Number(m[2]) * 60 + Number(m[3]) - minutes) <= 60)) return
  return set[0]?.[1]
}

/**
 * The options of the page around the requested time, each one whole. A piece cut
 * around one time showed an arrival without its departure, and was read as a departure.
 */
export function timeExcerpt(snapshot: string, minutes: number): string {
  const lines = snapshot.split('\n').filter(l => l.trim() && !/https?:|\/url:/.test(l))
  const indent = lines.map(l => l.search(/\S/))
  const clocks = (from: number, to: number) => [...lines.slice(from, to).join('\n').matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g)].map(m => Number(m[1])*60 + Number(m[2]))
  // One option tells departure and arrival, at times with the duration written as a time too
  const single = (from: number, to: number) => {
    const all = [...new Set(clocks(from, to))]
    return all.length <= 2 || (all.length === 3 && all.some(d => { const [a, b] = all.filter(v => v !== d); return (b! - a! + 1440) % 1440 === d }))
  }
  const near = (value: number) => Math.abs(value - minutes)
  const blocks = new Map<string, { from: number; to: number; first: number; best: number }>()
  for (let i = 0; i < lines.length; i++) {
    if (!clocks(i, i+1).some(v => near(v) <= 60)) continue
    // Grow to the largest block that still tells one option: a few times, never a whole list
    let from = i, to = i+1
    while (to < lines.length && indent[to]! > indent[from]!) to++
    for (;;) {
      let parent = from-1
      while (parent >= 0 && indent[parent]! >= indent[from]!) parent--
      if (parent < 0) break
      let end = parent+1
      while (end < lines.length && indent[end]! > indent[parent]!) end++
      if (end-parent > 120 || !single(parent, end)) break
      from = parent
      to = end
    }
    // Pages without nesting put the price on the lines after the time
    if (to === from+1) while (to < lines.length && to < from+16 && !clocks(to, to+1).length) to++
    const times = clocks(from, to)
    blocks.set(from+'-'+to, { from, to, first: near(times[0]!), best: Math.min(...times.map(near)) })
  }
  const all = [...blocks.values()], starting = all.filter(b => b.first <= 60)
  const picked: typeof all = []
  let room = 4000
  const text = (b: { from: number; to: number }) => lines.slice(b.from, b.to)
    // Icons, separators and empty wrappers only take room
    .filter(l => /[\p{L}\d]/u.test(l.replace(/^\s*- [\w/]+/, '').replace(/\[[^\]]*\]/g, '')))
    .map(l => l.slice(Math.min(l.search(/\S/), indent[b.from]!)).trimEnd()).join('\n')
  for (const b of (starting.length ? starting : all).sort((a, b) => a.best - b.best).slice(0, 4)) {
    const size = text(b).length
    if (picked.length && size > room) continue
    room -= size
    picked.push(b)
  }
  if (!picked.length) return ''
  const shown = picked.sort((a, b) => a.from - b.from).map(b => text(b)).join('\n…\n').slice(0, 4000)
  return starting.length ? shown
    : 'No option here starts around the requested time: it appears only as the second time of an option, usually the arrival. Set the time in the search or load later results.\n' + shown
}
