import { memo, useMemo, useState, type ReactNode } from 'react'
import { useLingui } from '@lingui/react/macro'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import type { TableCell, TableRow } from 'mdast'
import { DataTable } from './ui/data-table'
import { Text } from './ui/text'
import { Button } from './ui/button'

const parser = unified().use(remarkParse).use(remarkGfm).freeze()

// Only format simple inline emphasis. Keep links, images, HTML and references
// visible as inert source, including their destinations.
function cellContent(cell: TableCell, text: string) {
  return cell.children.map((part, i) => {
    if (part.type === 'text' || part.type === 'inlineCode') return part.value
    if (part.type === 'strong' && part.children.length === 1 && part.children[0].type === 'text') {
      return <Text key={i} as="strong" size="inherit" weight="semibold">{part.children[0].value}</Text>
    }
    return text.slice(part.position!.start.offset, part.position!.end.offset)
  })
}

function formatted(text: string): ReactNode[] | null {
  if (!text.includes('|') || !/^ *\|? *:?-+:? *\|/m.test(text)) return null
  const blocks: ReactNode[] = []
  let offset = 0
  function literal(end: number) {
    const value = text.slice(offset, end).trim()
    if (value) blocks.push(<Text key={offset} className="whitespace-pre-wrap wrap-anywhere">{value}</Text>)
  }
  for (const node of parser.parse(text).children) {
    if (node.type !== 'table') continue
    const [header, ...rows] = node.children
    const width = header.children.length
    // GFM can consume the following paragraph as short rows, or silently
    // discard excess cells. Never drop a value or move a citation into a cell.
    while (rows.length && rows.at(-1)!.children.length === 1 && width > 1) rows.pop()
    if (!rows.length || rows.some(row => row.children.length !== width)) continue
    const start = node.position!.start.offset!
    literal(start)
    blocks.push(
      <DataTable<TableRow> key={start} reading rows={rows} rowKey={row => String(row.position!.start.offset)}
        columns={header.children.map((cell, i) => ({
          id: String(i),
          header: cellContent(cell, text),
          align: node.align?.[i] ?? 'left',
          cell: row => cellContent(row.children[i], text)
        }))} />
    )
    offset = rows.at(-1)!.position!.end.offset!
  }
  if (!offset) return null
  literal(text.length)
  return blocks
}

export const MissionDelivery = memo(function MissionDelivery({ text }: { text: string }) {
  const { t } = useLingui()
  const [original, setOriginal] = useState(false)
  const blocks = useMemo(() => formatted(text), [text])
  if (!blocks) return <Text className="max-h-48 w-full overflow-auto whitespace-pre-wrap wrap-anywhere" tabIndex={0}>{text}</Text>
  return <div className="flex w-full min-w-0 flex-col items-start gap-2">
    <Button size="sm" variant="secondary" onClick={() => setOriginal(v => !v)}>
      {original ? t`Mostra tabelle` : t`Mostra testo originale`}
    </Button>
    {original && <Text tabIndex={0} className="max-h-80 w-full overflow-auto whitespace-pre-wrap wrap-anywhere">{text}</Text>}
    <div hidden={original} tabIndex={0} className="max-h-80 w-full scroll-thin space-y-3 overflow-auto">{blocks}</div>
  </div>
})
