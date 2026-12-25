// Match the literal query in the original UTF-16 offsets, even for Greek
// final sigma or characters whose lowercase expands to multiple code points.
export function excerpt(text: string, query: string): string | null {
  const term = query.trim().replace(/\s+/gu, ' ')
  if (!term || term.length > 120) return null
  const body = text.trim().replace(/\s+/gu, ' ')
  const match = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu').exec(body)
  if (!match) return null
  const end = match.index + match[0].length
  const left = Array.from(body.slice(Math.max(0, match.index - 74), match.index)).slice(-36).join('')
  const right = Array.from(body.slice(end, end + 98)).slice(0, 48).join('')
  return (left.length < match.index ? '…' : '') + left + match[0] + right + (end + right.length < body.length ? '…' : '')
}
