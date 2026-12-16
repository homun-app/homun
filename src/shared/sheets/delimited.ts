import { MiB, SheetError, type SheetRow } from './model'

// Preserve quoted newlines and escaped quotes even when the pair spans two reads.
export async function* records(chunks: AsyncIterable<string>): AsyncGenerator<string> {
  let quoted = false,
    skipLF = false,
    pending = ''
  for await (const chunk of chunks) {
    let start = 0
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk[i]
      if (skipLF) {
        skipLF = false
        if (c === '\n') {
          start = i + 1
          continue
        }
      }
      if (c === '"') quoted = !quoted
      if (!quoted && (c === '\n' || c === '\r')) {
        yield pending + chunk.slice(start, i)
        pending = ''
        start = i + 1
        skipLF = c === '\r'
      }
    }
    pending += chunk.slice(start)
    if (pending.length > MiB) throw new SheetError('limit')
  }
  if (quoted) throw new SheetError('invalid')
  if (pending) yield pending
}

export function splitRecord(line: string, separator: string): string[] {
  const fields: string[] = []
  let value = '',
    quoted = false,
    closed = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (quoted) {
      if (c !== '"') value += c
      else if (line[i + 1] === '"') {
        value += '"'
        i++
      } else {
        quoted = false
        closed = true
      }
    } else if (c === separator) {
      fields.push(value)
      if (fields.length >= 512) throw new SheetError('limit')
      value = ''
      closed = false
    } else if (c === '"' && !value && !closed) quoted = true
    else if (!closed) value += c
    else if (c !== ' ' && c !== '\t') throw new SheetError('invalid')
  }
  if (quoted) throw new SheetError('invalid')
  return [...fields, value]
}

function delimiter(line: string): string {
  let best = ',',
    count = 0
  for (const sep of [';', ',', '\t', '|']) {
    try {
      const width = splitRecord(line, sep).length
      if (width > count) {
        best = sep
        count = width
      }
    } catch {
      /* An alternative delimiter may make this a valid record. */
    }
  }
  return best
}

export async function* decoded(file: File) {
  const bom = new Uint8Array(await file.slice(0, 2).arrayBuffer())
  const encoding =
    bom[0] === 255 && bom[1] === 254 ? 'utf-16le' : bom[0] === 254 && bom[1] === 255 ? 'utf-16be' : 'utf-8'
  const reader = file
    .stream()
    .pipeThrough(new TextDecoderStream(encoding, { fatal: true }))
    .getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return
      if (value.includes('\0')) throw new SheetError('encoding')
      yield value
    }
  } catch {
    throw new SheetError('encoding')
  } finally {
    await reader.cancel().catch(() => {})
  }
}

export async function* delimited(file: File, options: { separator: string }): AsyncGenerator<SheetRow> {
  let id = 0
  for await (const record of records(decoded(file))) {
    id++
    if (id === 1 && /^sep=[;,|\t]$/i.test(record)) {
      options.separator ||= record[4]
      continue
    }
    options.separator ||= delimiter(record)
    yield { id, values: splitRecord(record, options.separator) }
  }
}
