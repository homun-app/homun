import { delimited } from './delimited'
import { extension, MiB, SheetError, type SheetRow, type SheetBlock, type SheetRequest } from './model'
import { workbook } from './workbook'

export async function* readBlocks({ file, tab, start, separator }: SheetRequest): AsyncGenerator<SheetBlock> {
  const ext = extension(file.name)
  const book = ext === 'xlsx' ? await workbook(file, tab, start) : undefined
  const options = { separator: separator || (ext === 'tsv' ? '\t' : '') }
  const source = book?.rows ?? delimited(file, options)
  const large = file.size > 4 * MiB
  let rows: SheetRow[] = [],
    width = 0,
    chars = 0,
    partial = start > 1
  let header: SheetRow | undefined
  async function block(more: boolean): Promise<SheetBlock> {
    await book?.resolve(rows)
    const result = {
      rows,
      width,
      more,
      partial: partial || more,
      names: book?.names ?? [],
      separator: options.separator
    }
    rows = []
    chars = width = 0
    return result
  }
  function append(row: SheetRow) {
    rows.push(row)
    width = Math.max(width, row.values.length)
    for (const value of row.values) chars += value?.length ?? 0
  }
  for await (const row of source) {
    if (!header) {
      header = row
      append(row)
      continue
    }
    if (row.id < start) continue
    const cells = (rows.length + 1) * Math.max(width, row.values.length)
    if (rows.length > (large ? 250 : 100000) || cells > 1500000 || chars >= (large ? MiB : 12 * MiB)) {
      yield await block(true)
      partial = true
      append(header)
    }
    append(row)
  }
  yield await block(false)
}
