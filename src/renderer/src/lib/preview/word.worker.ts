import type { SectionRequest } from '../../../../shared/preview-formats'
import mammoth from 'mammoth/mammoth.browser.min.js'
import { archive } from '../../../../shared/sheets/archive'
import { MiB, SheetError } from '../../../../shared/sheets/model'

self.onmessage = async ({ data: { file } }: MessageEvent<SectionRequest>) => {
  try {
    // Refuse oversized archives before converting embedded content to HTML.
    const part = await archive(file, 80 * MiB)
    for await (const chunk of part('word/document.xml', 16 * MiB)) void chunk
    const { value } = await mammoth.convertToHtml(
      { arrayBuffer: await file.arrayBuffer() },
      { externalFileAccess: false, includeEmbeddedStyleMap: false }
    )
    if (!value.trim()) throw new SheetError('empty')
    self.postMessage({ lines: [], html: value, partial: false, more: false })
  } catch (e) {
    self.postMessage({ issue: e instanceof SheetError ? e.issue : 'invalid' })
  }
}
