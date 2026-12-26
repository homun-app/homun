import { describe, expect, it } from 'vitest'
import { keepEnds, keepEndLines } from '../keep-ends'

describe('keepEnds', () => {
  it('leaves a text within the limit alone', () => {
    expect(keepEnds('abc', 3)).toBe('abc')
  })

  it('keeps the start and the end, and says how much is missing', () => {
    const out = keepEnds('START' + 'x'.repeat(5_000) + 'fatal error\n[exit 1]', 1_000)
    expect(out.length).toBeLessThanOrEqual(1_000)
    expect(out.startsWith('START')).toBe(true)
    expect(out.endsWith('fatal error\n[exit 1]')).toBe(true)
    const missing = Number(/\[(\d+) characters left out\]/.exec(out)?.[1])
    expect(missing).toBe(5_025 - (out.length - `\n[${missing} characters left out]\n`.length))
  })

  it('does not split an emoji at either cut', () => {
    for (const max of [200, 201, 202, 203]) expect(keepEnds('🚀'.repeat(500), max).isWellFormed()).toBe(true)
  })
})

describe('keepEndLines', () => {
  it('keeps the last lines of a long output, where the failure is', () => {
    const { text, trimmed } = keepEndLines([...Array(500).keys()].map((n) => `line ${n}`).join('\n'), 100)
    expect(trimmed).toBe(true)
    expect(text.split('\n')).toHaveLength(101)
    expect(text).toContain('line 0\n')
    expect(text).toContain('[400 lines left out]')
    expect(text.endsWith('line 499')).toBe(true)
  })

  it('leaves a short output alone', () => {
    expect(keepEndLines('a\nb', 2)).toEqual({ text: 'a\nb', trimmed: false })
  })
})
