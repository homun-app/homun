// The few tar records a copy needs to cross into the bots' computer: regular files with their
// path, bytes and executable bit. Everything else found in an archive is skipped, never created.
import type { FileHandle } from 'node:fs/promises'

const BLOCK = 512
const padded = (n: number) => Math.ceil(n / BLOCK) * BLOCK

function header(name: Buffer, size: number, mode: number, type: string): Buffer {
  const h = Buffer.alloc(BLOCK)
  name.copy(h, 0, 0, 100)
  h.write(mode.toString(8).padStart(7, '0'), 100)
  h.write('0001750', 108); h.write('0001750', 116)
  h.write(size.toString(8).padStart(11, '0'), 124)
  h.write('00000000000', 136)
  h.write(' '.repeat(8), 148)
  h.write(type, 156)
  h.write('ustar  \0', 257, 'latin1')
  h.write(h.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0') + '\0 ', 148, 'latin1')
  return h
}

const body = (data: Buffer) => [data, Buffer.alloc(padded(data.length) - data.length)]

export function tarFile(path: string, data: Buffer, run: boolean): Buffer[] {
  const name = Buffer.from(path)
  const long = Buffer.concat([name, Buffer.alloc(1)])
  return [...(name.length > 99 ? [header(Buffer.from('././@LongLink'), long.length, 0o644, 'L'), ...body(long)] : []),
    header(name, data.length, run ? 0o755 : 0o644, '0'), ...body(data)]
}
export const tarEnd = Buffer.alloc(BLOCK * 2)

export type TarEntry = { path: string; run: boolean; size: number; read(chunk: (part: Buffer) => Promise<void>): Promise<void> }

/** Reads the archive in place: one file at a time, never the whole of it in memory. */
export async function* tarEntries(file: FileHandle): AsyncGenerator<TarEntry> {
  const at = async (position: number, length: number) => {
    const b = Buffer.alloc(length)
    if ((await file.read(b, 0, length, position)).bytesRead !== length) throw Error('Archive cut short')
    return b
  }
  const word = (b: Buffer) => { const end = b.indexOf(0); return (end < 0 ? b : b.subarray(0, end)).toString('utf8') }
  let position = 0, long = ''
  for (;;) {
    const h = await at(position, BLOCK)
    if (h.every(b => b === 0)) return
    const sum = h.reduce((a, b, i) => a + (i >= 148 && i < 156 ? 32 : b), 0)
    const size = parseInt(word(h.subarray(124, 136)), 8), type = String.fromCharCode(h[156]!)
    if (parseInt(word(h.subarray(148, 156)), 8) !== sum || !Number.isSafeInteger(size) || size < 0) throw Error('Invalid archive')
    const start = position + BLOCK
    position = start + padded(size)
    if (type === 'L') {
      if (size > 64 * 1024) throw Error('Invalid archive')
      long = word(await at(start, size))
      continue
    }
    const path = long || word(h.subarray(0, 100))
    long = ''
    if (type !== '0' && type !== '\0') continue
    yield { path, size, run: (parseInt(word(h.subarray(100, 108)), 8) & 0o100) !== 0, read: async chunk => {
      for (let done = 0; done < size; done += 1024 * 1024) await chunk(await at(start + done, Math.min(1024 * 1024, size - done)))
    } }
  }
}
