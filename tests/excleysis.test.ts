import * as XLSX from 'xlsx'
import { describe, expect, it } from 'vitest'
import { convert, styleName, type Options } from '../src/convert'
import { columnText, emptyView, extract, isoToSerial, serialToIso, textAt, toTsv, visibleRows, type Table } from '../src/table'
import { openWorkbook, readTable, writeTable } from '../src/workbook'

const opts: Options = { shape: 'records', values: 'raw', skipEmpty: false, tableName: 'orders' }

function xlsx(rows: unknown[][], tweak?: (ws: XLSX.WorkSheet, wb: XLSX.WorkBook) => void): ArrayBuffer {
  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.aoa_to_sheet(rows)
  XLSX.utils.book_append_sheet(wb, ws, 'Data')
  tweak?.(ws, wb)
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
}
const read = (data: ArrayBuffer, header?: number) => readTable(openWorkbook(data, 'a.xlsx'), 'Data', header)
const csv = (text: string): Table => {
  const book = openWorkbook(new TextEncoder().encode(text).buffer as ArrayBuffer, 'a.csv')
  return readTable(book, book.SheetNames[0])
}

// 46000 is 2025-12-09.
const messy = () =>
  xlsx([['Quarterly report'], [], ['Region', 'When', 'Revenue', 'Margin', 'Region'], ['West', 46000, 1200.5, 0.25, 'a'], [], ['East', 46001.5, null, 0.5, 'b'], ['West', 46002, 300, 0.1, 'c']], (ws) => {
    for (const r of [4, 6, 7]) {
      ws[`B${r}`].z = 'dd mmm yyyy'
      ws[`D${r}`].z = '0%'
      if (ws[`C${r}`]) ws[`C${r}`].z = '$#,##0.00'
    }
  })

describe('reading', () => {
  it('skips titles and blank rows, and keeps what Excel shows', () => {
    const t = read(messy())
    expect(t.headerRow).toBe(3)
    expect(t.rowCount).toBe(3)
    expect(t.columns.map((c) => [c.name, c.kind])).toEqual([['Region', 'text'], ['When', 'date'], ['Revenue', 'number'], ['Margin', 'number'], ['Region (2)', 'text']])
    expect([1, 2, 3].map((c) => textAt(t.columns[c], 0))).toEqual(['09 Dec 2025', '$1,200.50', '25%'])
    expect(t.columns[2].values[1]).toBeNull()
  })
  it('accepts years as headers, a chosen header row, and no header', () => {
    expect(read(xlsx([['Region', 2024, 2025], ['West', 5, 6]])).columns.map((c) => c.name)).toEqual(['Region', '2024', '2025'])
    expect(read(xlsx([[1, 2], [3, 4]]))).toMatchObject({ headerRow: 0, rowCount: 2 })
    expect(read(messy(), 4).columns[0].name).toBe('West')
  })
  it('survives an empty sheet', () => expect(read(xlsx([[]])).columns).toEqual([]))
  it('keeps CSV codes, accents and long ids intact', () => {
    const t = csv('Code,Name,Id,Amount\n00123,Zoë,12345678901234567890,"1,234.5"\n00456,Ann,2,7')
    expect(t.columns[0].values).toEqual(['00123', '00456'])
    expect(t.columns[1].values[0]).toBe('Zoë')
    expect(t.columns[2].values[0]).toBe('12345678901234567890')
    expect(t.columns[3].values).toEqual([1234.5, 7])
  })
})

describe('selecting', () => {
  it('combines filters, search and sort, with blanks last', () => {
    const t = read(messy())
    expect(visibleRows(t, { ...emptyView, filters: [{ col: 0, kind: 'values', values: ['West'] }], sort: { col: 2, desc: false } })).toEqual([2, 0])
    for (const desc of [true, false]) expect(visibleRows(t, { ...emptyView, sort: { col: 2, desc } })[2]).toBe(1)
    expect(visibleRows(t, { ...emptyView, filters: [{ col: 2, kind: 'range', min: 500, max: null }] })).toEqual([0])
    expect(visibleRows(t, { ...emptyView, query: 'dec 2025 ' })).toHaveLength(3)
  })
  it('turns dates into serials and back', () => {
    for (const mode of [true, false]) expect(serialToIso(isoToSerial('2026-03-01', mode), mode)).toBe('2026-03-01')
    expect(serialToIso(46000, false)).toBe('2025-12-09')
  })
  it('quotes copied cells that contain breaks', () => expect(toTsv(csv('A,B\n"x\ny",2'))).toBe('A\tB\n"x\ny"\t2'))
  it('copies one column a line per row, blanks included', () => expect(columnText(csv('A,B\n"x\ny",2\n,3\nz,4').columns[0], [2, 1, 0])).toBe('z\n\n"x\ny"'))
})

describe('converting', () => {
  const part = () => extract(read(messy()), [0, 1, 2], [0, 1])
  it('writes JSON in each shape', () => {
    expect(JSON.parse(convert(part(), 'json', opts))).toEqual([
      { Region: 'West', When: '2025-12-09', Revenue: 1200.5 },
      { Region: 'East', When: '2025-12-10T12:00:00', Revenue: null },
    ])
    expect(JSON.parse(convert(part(), 'json', { ...opts, shape: 'columns' })).Revenue).toEqual([1200.5, null])
    const repeated = extract(read(messy()), [0, 2], [0, 1, 2])
    expect(JSON.parse(convert(repeated, 'json', { ...opts, shape: 'keyed', skipEmpty: true }))).toEqual({ West: [{ Revenue: 1200.5 }, { Revenue: 300 }], East: [{}] })
    expect(JSON.parse(convert(part(), 'jsonl', { ...opts, values: 'shown' }).split('\n')[0]).Revenue).toBe('$1,200.50')
  })
  it('never loses a field when two share a name', () => {
    const t = part()
    t.columns[1].name = 'Region'
    expect(Object.keys(JSON.parse(convert(t, 'json', opts))[0])).toEqual(['Region', 'Region_2', 'Revenue'])
  })
  it('escapes CSV, SQL and Markdown', () => {
    const t = csv(`Who,Note\nO'Neil,"a, ""b"" | c"`)
    expect(convert(t, 'csv', opts)).toBe(`Who,Note\nO'Neil,"a, ""b"" | c"`)
    expect(convert(t, 'sql', opts)).toContain(`INSERT INTO "orders" ("Who", "Note") VALUES\n  ('O''Neil', 'a, "b" | c');`)
    expect(convert(t, 'markdown', opts)).toContain(`| O'Neil | a, "b" \\| c |`)
  })
  it('restyles names', () => {
    expect(styleName('Discount % (net)', 'camel')).toBe('discountPercentNet')
    expect(styleName('unitPrice USD', 'snake')).toBe('unit_price_usd')
  })
  it('round-trips through Excel with formats and the 1904 calendar', () => {
    for (const date1904 of [true, false]) {
      const again = readTable(openWorkbook(writeTable({ ...part(), date1904 }, 'West: a/b'), 'b.xlsx'), 'West  a b')
      expect(again.date1904).toBe(date1904)
      expect(again.columns.map((c) => c.values)).toEqual(part().columns.map((c) => c.values))
      expect(textAt(again.columns[2], 0)).toBe('$1,200.50')
    }
  })
})
