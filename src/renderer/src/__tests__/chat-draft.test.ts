import { describe, expect, it } from 'vitest'
import { fitsDraft, prepareDraft, splitDraft } from '../../../shared/chat-draft'

describe('individual chat drafts', () => {
  it('checks individual and cumulative limits before reading', () => {
    const full = { size: 5000000 }
    expect(fitsDraft([full, full])).toBe(true)
    for (const files of [[full, full, { size: 1 }], [{ size: 0 }], [{ size: 5000001 }], Array(9).fill({ size: 1 })])
      expect(fitsDraft(files)).toBe(false)
  })
  it('keeps extracted data separate from image bytes, preserving order and quoting names', () => {
    const docs = [{ name: 'a"\n.txt', text: '1' }, { name: 'b.md', text: '2' }]
    const image = { name: 'c.png', size: 1, image: 'AA==' }
    const result = prepareDraft('Test', [...docs.map(d => ({ ...d, size: 1 })), image])
    expect(splitDraft(result.text)).toEqual({ prompt: 'Test', docs })
    expect(splitDraft(result.text.slice(0, -1))).toBeUndefined()
    expect(result.images).toEqual(['AA=='])
    expect(JSON.parse(result.text.slice(result.text.indexOf('[')))).toEqual(docs)
    expect(prepareDraft('Other', [image]).text).toBe('Other')
    expect(prepareDraft('Other', [])).toEqual({ text: 'Other', images: undefined })
  })
})
