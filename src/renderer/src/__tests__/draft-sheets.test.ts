import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { readBlocks } from '../../../shared/sheets/blocks'
import { column, visibleRows, type Condition } from '../../../shared/sheets/model'
import { records, splitRecord } from '../../../shared/sheets/delimited'

const read = (file: File) => readBlocks({ file, start: 1, tab: 0, separator: '' })

describe('Local draft sheets', () => {
  it('keeps multiline cells, escaped quotes, leading zeros and literal formulas', async () => {
    const file = new File(['\ufeffSKU;Nota;Importo\r\n001;"Uno;""due""\nTre";2,5\r\n002;=SUM(A1);12,5'], 'test.csv')
    const { value } = await read(file).next()
    expect(value.rows[1]).toEqual({ id: 2, values: ['001', 'Uno;"due"\nTre', '2,5'] })
    expect(value.rows[2].values[1]).toBe('=SUM(A1)')
    const filters: Condition[] = [
      { col: 2, op: 'gt', value: '2,6' },
      { col: 0, op: 'equals', value: '002' }
    ]
    expect(visibleRows(value.rows.slice(1), 'sum', filters)).toEqual([value.rows[2]])
    expect(visibleRows(value.rows.slice(1), '', [], { col: 2, direction: -1 })[0].id).toBe(3)
    expect(column(21)).toBe('V')
    expect(column(26)).toBe('AA')
  })
  it('handles chunk boundaries inside CRLF and quoted values', async () => {
    async function* input() {
      yield 'a,b\r'
      yield '\n1,"a"'
      yield '"b\n'
      yield 'c"'
    }
    const rows = []
    for await (const line of records(input())) rows.push(splitRecord(line, ','))
    expect(rows).toEqual([
      ['a', 'b'],
      ['1', 'a"b\nc']
    ])
  })
  it('rejects invalid files without returning a partial result as complete', async () => {
    await expect(read(new File(['bad'], 'bad.xlsx')).next()).rejects.toThrow('invalid')
    await expect(read(new File(['a;b\n1;"unclosed'], 'bad.csv')).next()).rejects.toThrow('invalid')
    expect(() => splitRecord(','.repeat(512), ',')).toThrow('limit')
  })
  it('preserves row identities across sequential blocks and jumps', async () => {
    const file = new File(
      ['A\tB\n' + Array.from({ length: 501 }, (_, n) => n + '\t' + 'x'.repeat(8500)).join('\n')],
      'data.tsv'
    )
    const ids: number[] = []
    for await (const block of read(file)) {
      expect(block.partial).toBe(true)
      expect(block.rows[0].id).toBe(1)
      ids.push(...block.rows.slice(1).map((r) => r.id))
    }
    expect(ids).toEqual(Array.from({ length: 501 }, (_, n) => n + 2))
    const { value } = await readBlocks({ file, start: 500, tab: 0, separator: '' }).next()
    expect(value.rows[1].id).toBe(500)
  })
})

function excel(sheet: string) {
  const zip = zipSync({
    'xl/workbook.xml': strToU8(
      '<workbook xmlns:r="urn:relationships"><sheets><sheet name="A" r:id="first"/><sheet name="B" r:id="second"/></sheets></workbook>'
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<Relationships><Relationship Id="first" Type="x/worksheet" Target="worksheets/1.xml"/><Relationship Id="second" Type="x/worksheet" Target="/xl/worksheets/2.xml"/></Relationships>'
    ),
    'xl/sharedStrings.xml': strToU8('<sst><si><r><t>Zona </t></r><r><t>Nord</t></r></si></sst>'),
    'xl/worksheets/2.xml': strToU8(sheet)
  })
  return new File([new Uint8Array(zip)], 'books.xlsx')
}

describe('Workbook preview', () => {
  it('only reads the selected sheet, preserves gaps and uses cached formula values', async () => {
    const file = excel(
      '<worksheet><sheetData><row r="2"><c r="A2" t="s"><v>0</v></c></row><row r="9"><c r="C9"><f>1+1</f><v>2</v></c><c r="D9"><f>1+1</f></c></row></sheetData></worksheet>'
    )
    const { value } = await readBlocks({ file, tab: 1, start: 1, separator: '' }).next()
    expect(value.names).toEqual(['A', 'B'])
    expect(value.rows[0].values[0]).toBe('Zona Nord')
    expect(value.rows[1].id).toBe(9)
    expect(value.rows[1].values[1]).toBeUndefined()
    expect(value.rows[1].values[2]).toBe('2')
    expect(value.rows[1].values[3]).toBe('')
  })
  it('rejects document type declarations', async () => {
    const file = excel('<!DOCTYPE worksheet><worksheet/>')
    await expect(readBlocks({ file, tab: 1, start: 1, separator: '' }).next()).rejects.toThrow('invalid')
  })
})
