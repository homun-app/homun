import { SaxesParser } from 'saxes'
import { archive } from '../../../../shared/sheets/archive'
import { decoded } from '../../../../shared/sheets/delimited'
import { MiB, SheetError } from '../../../../shared/sheets/model'
import type { Section } from '../../../../shared/preview-formats'

async function* lines(file: File) {
  let tail = '',
    skipLF = false
  for await (let chunk of decoded(file)) {
    if (skipLF && chunk.startsWith('\n')) chunk = chunk.slice(1)
    skipLF = chunk.endsWith('\r')
    const rows = (tail + chunk).split(/\r\n?|\n/)
    tail = rows.pop()!
    if (tail.length > MiB) throw new SheetError('limit')
    yield* rows
  }
  yield tail
}

async function* paragraphs(file: File) {
  const part = await archive(file)
  const xml = new SaxesParser({ xmlns: true })
  let text = '',
    reading = false,
    rows: string[] = []
  xml.on('doctype', () => {
    throw new SheetError('invalid')
  })
  xml.on('opentag', ({ local }) => {
    if (local === 't') reading = true
    if (local === 'tab') text += '\t'
    if (local === 'br') text += '\n'
  })
  xml.on('text', (value) => {
    if (reading) text += value
    if (text.length > MiB) throw new SheetError('limit')
  })
  xml.on('closetag', ({ local }) => {
    if (local === 't') reading = false
    if (local === 'p') {
      rows.push(text)
      text = ''
    }
  })
  for await (const chunk of part('word/document.xml', 1024 * MiB)) {
    xml.write(chunk)
    yield* rows
    rows = []
  }
  xml.close()
}

export async function* sections(file: File, word: boolean, start: number): AsyncGenerator<Section> {
  const partial = word || file.size > MiB / 2
  let rows: string[] = [],
    chars = 0,
    n = 0
  for await (const line of word ? paragraphs(file) : lines(file)) {
    if (++n < start) continue
    if (partial && (rows.length === 500 || chars >= 96000)) {
      yield { lines: rows, more: true, partial }
      rows = []
      chars = 0
    }
    if (rows.length >= 20000 || line.length > MiB) throw new SheetError('limit')
    rows.push(line)
    chars += line.length
  }
  if (!rows.length) throw new SheetError('empty')
  yield { lines: rows, more: false, partial }
}
