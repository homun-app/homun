import { readBlocks } from '../../../../shared/sheets/blocks'
import { SheetError, type SheetRequest, type Reply } from '../../../../shared/sheets/model'

let stream: ReturnType<typeof readBlocks> | undefined
function reply(message: Reply) {
  self.postMessage(message)
}

self.onmessage = async ({ data }: MessageEvent<SheetRequest | 'next'>) => {
  try {
    if (data !== 'next') stream = readBlocks(data)
    const next = await stream?.next()
    if (next && !next.done) reply({ block: next.value })
    else reply({ issue: 'empty' })
  } catch (e) {
    reply({ issue: e instanceof SheetError ? e.issue : 'invalid' })
  }
}
