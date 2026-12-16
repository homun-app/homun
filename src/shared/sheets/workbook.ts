import { SaxesParser } from 'saxes'
import { archive } from './archive'
import { MiB, SheetError, type SheetRow } from './model'

function parser() {
  const xml = new SaxesParser({ xmlns: true })
  xml.on('doctype', () => {
    throw new SheetError('invalid')
  })
  return xml
}

type Source = Awaited<ReturnType<typeof archive>>
type ExcelRow = SheetRow & { shared: number[] }

async function sheets(part: Source) {
  const paths = new Map<string, string>()
  const list: { name: string; path: string }[] = []
  const links = parser()
  links.on('opentag', ({ local, attributes: a }) => {
    if (local !== 'Relationship' || a.TargetMode?.value === 'External' || !a.Type?.value.endsWith('/worksheet')) return
    const target = a.Target.value
    paths.set(a.Id.value, target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, ''))
  })
  for await (const chunk of part('xl/_rels/workbook.xml.rels')) links.write(chunk)
  links.close()
  const book = parser()
  book.on('opentag', ({ local, attributes: a }) => {
    if (local !== 'sheet' || (a.state && a.state.value !== 'visible')) return
    const ref = Object.values(a).find((attr) => attr.local === 'id')
    const path = ref && paths.get(ref.value)
    if (path) list.push({ name: a.name.value, path })
  })
  for await (const chunk of part('xl/workbook.xml')) book.write(chunk)
  book.close()
  return list
}

function colIndex(ref: string) {
  const letters = ref.match(/^([A-Z]+)\d+$/)?.[1]
  if (!letters) throw new SheetError('invalid')
  let index = 0
  for (const c of letters) index = index * 26 + c.charCodeAt(0) - 64
  return index - 1
}

async function* worksheet(part: Source, path: string, start: number) {
  const xml = parser()
  let row: ExcelRow | undefined,
    id = 0,
    col = -1,
    type = '',
    value = '',
    capture = false,
    first = true
  let batch: ExcelRow[] = []
  xml.on('opentag', ({ local, attributes: a }) => {
    if (local === 'row') {
      const next = Number(a.r?.value ?? id + 1)
      if (!Number.isInteger(next) || next <= id || next > 1048576) throw new SheetError('invalid')
      id = next
      if (!first && id < start) return
      row = { id, values: [], shared: [] }
      first = false
      col = -1
    } else if (row && local === 'c') {
      col = a.r ? colIndex(a.r.value) : col + 1
      if (col >= 512) throw new SheetError('limit')
      type = a.t?.value ?? ''
      value = ''
    } else if (row && (local === 'v' || (local === 't' && type === 'inlineStr'))) capture = true
  })
  xml.on('text', (text) => {
    if (capture) value += text
    if (value.length > 65536) throw new SheetError('limit')
  })
  xml.on('closetag', ({ local }) => {
    if (local === 'v' || local === 't') capture = false
    if (!row) return
    if (local === 'c') {
      if (type === 's' && value) row.shared.push(col)
      row.values[col] = type === 'b' && value ? (value === '1' ? 'TRUE' : 'FALSE') : value
    } else if (local === 'row') {
      batch.push(row)
      row = undefined
    }
  })
  for await (const chunk of part(path, 1024 * MiB)) {
    xml.write(chunk)
    yield* batch
    batch = []
  }
  xml.close()
}

async function resolveStrings(part: Source, rows: ExcelRow[]) {
  const wanted = new Map<number, [ExcelRow, number][]>()
  for (const row of rows)
    for (const col of row.shared) {
      const key = Number(row.values[col])
      const cells = wanted.get(key) ?? []
      cells.push([row, col])
      wanted.set(key, cells)
    }
  if (!wanted.size) return
  const xml = parser()
  let index = 0,
    value = '',
    capture = false,
    size = 0
  xml.on('opentag', ({ local }) => {
    if (local === 't') capture = wanted.has(index)
  })
  xml.on('text', (text) => {
    if (capture) value += text
    if (value.length > 65536) throw new SheetError('limit')
  })
  xml.on('closetag', ({ local }) => {
    if (local === 't') capture = false
    if (local !== 'si') return
    for (const [row, col] of wanted.get(index) ?? []) {
      size += value.length
      if (size > 16 * MiB) throw new SheetError('limit')
      row.values[col] = value
    }
    wanted.delete(index++)
    value = ''
  })
  for await (const chunk of part('xl/sharedStrings.xml', 512 * MiB)) {
    xml.write(chunk)
    if (!wanted.size) return
  }
  throw new SheetError('invalid')
}

export async function workbook(file: File, tab: number, start: number) {
  const part = await archive(file)
  const list = await sheets(part)
  if (!list[tab]) throw new SheetError('invalid')
  return {
    names: list.map((s) => s.name),
    rows: worksheet(part, list[tab].path, start),
    resolve: async (rows: SheetRow[]) => resolveStrings(part, rows as ExcelRow[])
  }
}
