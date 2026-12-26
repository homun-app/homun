/** The most a single tool result can add to the conversation. */
export const TOOL_RESULT_MAX_CHARS = 50_000

/**
 * Shorten a long text by leaving out its middle. The start says what it is; the
 * end holds the error, the exit code and the closing of an external-data block.
 */
export function keepEnds(text: string, max: number): string {
  if (text.length <= max) return text
  const note = (missing: number): string => `\n[${missing} characters left out]\n`
  // The widest note this text can need, so the result never exceeds the limit
  const room = Math.max(0, max - note(text.length).length)
  let head = Math.ceil(room / 2)
  let tail = text.length - Math.floor(room / 2)
  // Do not cut a surrogate pair in half
  if (isLowSurrogate(text, head)) head--
  if (isLowSurrogate(text, tail)) tail++
  return text.slice(0, head) + note(tail - head) + text.slice(tail)
}

/** The same by lines, for command output. */
export function keepEndLines(text: string, max: number): { text: string; trimmed: boolean } {
  const lines = text.split('\n')
  if (lines.length <= max) return { text, trimmed: false }
  const head = Math.ceil(max / 2)
  const tail = lines.length - Math.floor(max / 2)
  return { text: [...lines.slice(0, head), `[${tail - head} lines left out]`, ...lines.slice(tail)].join('\n'), trimmed: true }
}

const isLowSurrogate = (text: string, at: number): boolean => {
  const code = text.charCodeAt(at)
  return code >= 0xdc00 && code <= 0xdfff
}
