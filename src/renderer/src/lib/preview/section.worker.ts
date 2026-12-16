import { extension, SheetError } from '../../../../shared/sheets/model'
import { kindOf, type SectionRequest } from '../../../../shared/preview-formats'
import { symbols } from './outline'
import { sections } from './sections'

let stream: ReturnType<typeof sections>
let file: File
self.onmessage = async ({ data }: MessageEvent<SectionRequest | 'next'>) => {
  try {
    if (data !== 'next') {
      file = data.file
      stream = sections(file, kindOf(file) === 'word', data.start)
    }
    const result = await stream.next()
    if (result.done) throw new SheetError('empty')
    const block = result.value
    if (kindOf(file) === 'code') block.outline = symbols(extension(file.name), block.lines, block.partial)
    self.postMessage(block)
  } catch (e) {
    self.postMessage({ issue: e instanceof SheetError ? e.issue : 'invalid' })
  }
}
