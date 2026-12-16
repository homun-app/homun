export type SheetRequest = { file: File; tab: number; start: number; separator: string }
export type SheetRow = { id: number; values: string[] }
export type SheetBlock = {
  names: string[]
  rows: SheetRow[]
  more: boolean
  width: number
  separator: string
  partial: boolean
}
export type Issue = 'invalid' | 'limit' | 'encoding' | 'empty' | 'timeout' | 'unsupported'
export type Reply = { block: SheetBlock } | { issue: Issue }
export class SheetError extends Error {
  constructor(readonly issue: Issue) {
    super(issue)
  }
}

export const MiB = 1024 * 1024
export const formats = ['xlsx', 'csv', 'tsv']
export function extension(name: string): string {
  return name.split('.').pop()?.toLowerCase() ?? ''
}

export function column(index: number): string {
  let label = ''
  for (let n = index + 1; n; n = Math.floor((n - 1) / 26)) label = String.fromCharCode(65 + ((n - 1) % 26)) + label
  return label
}

export type Condition = { col: number; op: 'contains' | 'equals' | 'gt' | 'lt' | 'empty'; value: string }
export type Order = { col: number; direction: 1 | -1 }

function numberOf(text: string): number {
  return /^[+-]?\d+(?:[.,]\d+)?$/.test(text.trim()) ? Number(text.trim().replace(',', '.')) : NaN
}

export function visibleRows(rows: SheetRow[], query: string, conditions: Condition[], order?: Order): SheetRow[] {
  const needle = query.trim().toLowerCase()
  const result = rows.filter(({ values }) => {
    if (needle && !values.some((v) => v?.toLowerCase().includes(needle))) return false
    return conditions.every(({ col, op, value }) => {
      const current = values[col] ?? ''
      if (op === 'empty') return !current.trim()
      if (!value) return true
      if (op === 'gt') return numberOf(current) > numberOf(value)
      if (op === 'lt') return numberOf(current) < numberOf(value)
      if (op === 'equals') return current.toLowerCase() === value.toLowerCase()
      return current.toLowerCase().includes(value.toLowerCase())
    })
  })
  if (order) {
    const compare = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
    result.sort((a, b) => {
      const x = a.values[order.col] ?? '',
        y = b.values[order.col] ?? ''
      const diff = numberOf(x) - numberOf(y)
      return order.direction * (Number.isNaN(diff) ? compare.compare(x, y) : diff)
    })
  }
  return result
}
