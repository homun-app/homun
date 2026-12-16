import { MiB, SheetError } from './model'

type Part = { offset: number; length: number; compression: number; flags: number }

// Only read workbook metadata, the selected worksheet and referenced strings.
// The declared expanded size is untrusted. Charge bytes as they are decoded.
export async function archive(file: File, expandedLimit = Infinity) {
  const tail = new DataView(await file.slice(-65557).arrayBuffer())
  let cursor = tail.byteLength - 22
  while (cursor >= 0 && tail.getUint32(cursor, true) !== 0x06054b50) cursor--
  if (cursor < 0) throw new SheetError('invalid')
  const count = tail.getUint16(cursor + 10, true)
  const length = tail.getUint32(cursor + 12, true)
  const start = tail.getUint32(cursor + 16, true)
  if (count > 10000 || length > 4 * MiB || start + length > file.size) throw new SheetError('limit')
  const dir = new DataView(await file.slice(start, start + length).arrayBuffer())
  const entries = new Map<string, Part>()
  let expanded = 0
  cursor = 0
  for (let i = 0; i < count; i++) {
    if (dir.getUint32(cursor, true) !== 0x02014b50) throw new SheetError('invalid')
    expanded += dir.getUint32(cursor + 24, true)
    if (expanded > expandedLimit) throw new SheetError('limit')
    const n = dir.getUint16(cursor + 28, true)
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, cursor + 46, n))
    if (entries.has(name)) throw new SheetError('invalid')
    entries.set(name, {
      offset: dir.getUint32(cursor + 42, true),
      length: dir.getUint32(cursor + 20, true),
      compression: dir.getUint16(cursor + 10, true),
      flags: dir.getUint16(cursor + 8, true)
    })
    cursor += 46 + n + dir.getUint16(cursor + 30, true) + dir.getUint16(cursor + 32, true)
  }
  return async function* part(name: string, maxBytes = 2 * MiB) {
    const item = entries.get(name)
    if (!item || item.flags & 1 || ![0, 8].includes(item.compression)) throw new SheetError('invalid')
    const header = new DataView(await file.slice(item.offset, item.offset + 30).arrayBuffer())
    if (header.getUint32(0, true) !== 0x04034b50) throw new SheetError('invalid')
    const pos = item.offset + 30 + header.getUint16(26, true) + header.getUint16(28, true)
    if (pos + item.length > start) throw new SheetError('invalid')
    const raw = file.slice(pos, pos + item.length).stream()
    const stream = item.compression === 8 ? raw.pipeThrough(new DecompressionStream('deflate-raw')) : raw
    const reader = stream.getReader()
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let size = 0
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > maxBytes) throw new SheetError('limit')
        yield decoder.decode(value, { stream: true })
      }
      yield decoder.decode()
    } finally {
      await reader.cancel().catch(() => {})
    }
  }
}
