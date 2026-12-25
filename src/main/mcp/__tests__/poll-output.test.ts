import { describe, expect, it } from 'vitest'
import { pollOutput } from '../poll-output'

describe('MCP poll result selection', () => {
  const rows = { items: [{ id: 'one' }] }
  it.each(['', 'Found one item'])('reads the dataset alongside %j', text => {
    expect(JSON.parse(pollOutput(text, rows, 'items[].id'))).toEqual(rows)
  })
  it('keeps the existing JSON dataset even when empty', () => {
    const original = ' { "items": [] } '
    expect(pollOutput(original, rows, 'items[].id')).toBe(original)
  })
  it('preserves explicit structuredContent paths', () => {
    expect(JSON.parse(pollOutput('', rows, 'structuredContent.items[].id'))).toEqual({ structuredContent: rows })
  })
  it.each([undefined, null, false, 1, 'data', []])('does not treat invalid structured values as rows (%j)', value => {
    expect(pollOutput('Summary', value, 'items[].id')).toBe('Summary')
  })
})
