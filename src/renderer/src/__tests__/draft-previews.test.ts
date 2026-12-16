import { strToU8, zipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import type { PDFDocumentProxy } from 'unpdf/pdfjs'
import { kindOf, initialView } from '../../../shared/preview-formats'
import { symbols } from '../lib/preview/outline'
import { sections } from '../lib/preview/sections'
import { findPage } from '../lib/preview/media'
import { archive } from '../../../shared/sheets/archive'

function word(content: string) {
  const zip = zipSync({ 'word/document.xml': strToU8(content) })
  return new File([new Uint8Array(zip)], 'notes.docx')
}

describe('Local draft previews', () => {
  it('uses the extension without reading contents or inferring active formats from MIME', () => {
    for (const [name, kind] of Object.entries({
      'a.TsX': 'code',
      'a.DOCX': 'word',
      'a.JPEG': 'image',
      'a.md': 'markdown',
      'a.txt': 'text',
      'a.PDF': 'pdf',
      'a.xlsx': 'sheet',
      'a.csv': 'sheet'
    })) {
      expect(kindOf(new File([], name))).toBe(kind)
    }
    expect(kindOf(new File([], 'a.pdf.svg', { type: 'image/png' }))).toBeUndefined()
    const first = initialView()
    first.history.push(501)
    expect(initialView().history).toEqual([])
  })
  it('streams blocks with absolute starts, preserving line endings as logical breaks', async () => {
    const file = new File(['a\r\nb\rc\n' + 'example\n'.repeat(70000)], 'a.log')
    const stream = sections(file, false, 2)
    const first = await stream.next()
    expect(first.value.lines).toHaveLength(500)
    expect(first.value.lines.slice(0, 3)).toEqual(['b', 'c', 'example'])
    expect(first.value.more).toBe(true)
    expect((await stream.next()).value.lines).toEqual((await sections(file, false, 502).next()).value.lines)
    await expect(sections(file, false, 80000).next()).rejects.toThrow('empty')
  })
  it('preserves UTF-16 and rejects binary text', async () => {
    const file = new File([new Uint8Array([255, 254, 97, 0, 13, 0, 10, 0, 98, 0])], 'a.txt')
    expect((await sections(file, false, 1).next()).value.lines).toEqual(['a', 'b'])
    await expect(sections(new File(['x\0y'], 'bad.md'), false, 1).next()).rejects.toThrow('encoding')
  })
  it('extracts Word paragraphs, ignores instructions and refuses document types and over-budget archives', async () => {
    const xml =
      '<w:document xmlns:w="urn:word"><w:p><w:t>Uno</w:t><w:tab/><w:t>&amp; due</w:t></w:p><w:p><w:instrText>Ignored</w:instrText><w:t>Tre</w:t></w:p></w:document>'
    expect((await sections(word(xml), true, 1).next()).value.lines).toEqual(['Uno\t& due', 'Tre'])
    await expect(sections(word('<!DOCTYPE doc>' + xml), true, 1).next()).rejects.toThrow('invalid')
    await expect(archive(word(xml), 10)).rejects.toThrow('limit')
  })
  it('parses declarations without executing code and accepts incomplete source', () => {
    expect(symbols('ts', ['throw new Error()', 'export class Order {', ' run() {}', '}'], false)).toEqual([
      { line: 2, label: 'Order' },
      { line: 3, label: 'run' }
    ])
    expect(symbols('js', ['function unfinished('], false)).toEqual([])
    expect(symbols('py', ['def test(x):'], true)).toEqual([{ line: 1, label: 'test' }])
  })
  it('searches PDF pages in either direction, wraps and stops when cancelled', async () => {
    const getPage = vi.fn(async (n: number) => ({
      getTextContent: async () => ({ items: [{ str: 'Invoice' }, { str: String(n) }] }),
      cleanup: vi.fn()
    }))
    const pdf = { numPages: 3, getPage } as unknown as PDFDocumentProxy
    const c = new AbortController()
    expect(await findPage(pdf, 1, 'invoice 3', -1, c.signal)).toBe(3)
    expect(await findPage(pdf, 3, 'Invoice 1', 1, c.signal)).toBe(1)
    expect(await findPage(pdf, 1, 'missing', 0, c.signal)).toBeUndefined()
    c.abort()
    await expect(findPage(pdf, 1, 'Invoice', 1, c.signal)).rejects.toThrow()
    expect(getPage).toHaveBeenCalledTimes(5)
  })
})
