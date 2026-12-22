import { describe, expect, it } from 'vitest'
import { jsonToSheets, parseJsonText } from '../src/jsonImport'
import { fromClipboard } from '../src/paste'
import { textAt } from '../src/table'
import { openWorkbook, readTable } from '../src/workbook'

const sheets = (text: string, name = 'people', lines = false) => jsonToSheets(parseJsonText(text, lines), name)
const decode = (data: ArrayBuffer) => new TextDecoder().decode(data)
const open = (text: string, fileName: string) => {
  const book = openWorkbook(new TextEncoder().encode(text).buffer as ArrayBuffer, fileName)
  return { names: book.SheetNames, read: (i = 0) => readTable(book, book.SheetNames[i]) }
}

describe('JSON', () => {
  it('turns nested fields into columns and keeps types', () => {
    const [s] = sheets('[{"name":"Ann","age":30,"address":{"city":"Pune","pin":"411001"},"tags":["a","b"],"vip":true},{"name":"Bo","address":{"city":"Goa"},"note":null}]')
    expect(s.name).toBe('people')
    expect(s.rows).toEqual([
      ['name', 'age', 'address.city', 'address.pin', 'tags', 'vip', 'note'],
      ['Ann', 30, 'Pune', '411001', 'a, b', true, null],
      ['Bo', null, 'Goa', null, null, null, null],
    ])
  })

  it('gives lists of records their own tab, linked back by row', () => {
    const result = sheets('[{"id":"A","items":[{"sku":"x","qty":2},{"sku":"y","qty":1,"opts":[{"k":"red"}]}]},{"id":"B","items":[{"sku":"z","qty":5}]}]', 'orders')
    expect(result.map((s) => s.name)).toEqual(['orders', 'items', 'items.opts'])
    expect(result[0].rows).toEqual([['id'], ['A'], ['B']])
    expect(result[1].rows).toEqual([
      ['Row in orders', 'sku', 'qty'],
      [1, 'x', 2],
      [1, 'y', 1],
      [2, 'z', 5],
    ])
    expect(result[2].rows).toEqual([['Row in items', 'k'], [2, 'red']])
  })

  it('opens a single object, such as an API reply, with its records first', () => {
    const result = sheets('{"count":2,"results":[{"a":1},{"a":2}]}', 'reply')
    expect(result.map((s) => s.name)).toEqual(['results', 'reply'])
    expect(result[0].rows).toEqual([['a'], [1], [2]])
    expect(result[1].rows).toEqual([['count'], [2]])
    expect(sheets('{"data":[{"a":1}]}', 'data').map((s) => s.name)).toEqual(['data'])
  })

  it('reads lists of lists and plain values', () => {
    expect(sheets('[["a","b"],[1,{"x":1}]]')[0].rows).toEqual([['a', 'b'], [1, '{"x":1}']])
    expect(sheets('[1,"two",null]')[0].rows).toEqual([['value'], [1], ['two'], [null]])
    expect(sheets('[]')[0].rows).toEqual([])
    expect(sheets('{}')).toEqual([{ name: 'people', rows: [] }])
  })

  it('reads JSON Lines, even in a .json file, and says which line is broken', () => {
    expect(sheets('{"a":1}\n\n{"a":2,"b":"x"}\n', 'log', true)[0].rows).toEqual([['a', 'b'], [1, null], [2, 'x']])
    expect(sheets('{"a":1}\r\n{"a":2}')[0].rows).toEqual([['a'], [1], [2]])
    expect(() => sheets('{"a":1}\n{"a":', 'log', true)).toThrow('Line 2 is not valid JSON')
    expect(() => sheets('{"a":1}\nnope')).toThrow('Line 2 is not valid JSON')
    expect(() => sheets('nope')).toThrow('This is not valid JSON')
  })

  it('keeps tab names that Excel accepts', () => {
    const names = sheets('{"n":1,"a/b":[{"x":1}],"A b":[{"x":2}],"x":[{"y":1}],"this name is far too long for an excel tab":[{"z":1}]}', 'x').map((s) => s.name)
    expect(names).toEqual(['a b', 'A b (2)', 'x', 'this name is far too long for a', 'x (2)'])
  })
})

describe('pasting', () => {
  const kind = (text: string, html = '') => fromClipboard({ text, html })?.name.split('.').pop()
  it('picks how to read what was copied', () => {
    expect(kind('Name\tAge\nAnn\t30\n', '<table><tr><td>Name</td></tr></table>')).toBe('tsv')
    expect(kind('[{"a":1}]')).toBe('json')
    expect(kind('Name Age\nAnn 30', '<meta charset="utf-8"><table><tr><td>Name</td><td>Age</td></tr></table>')).toBe('html')
    expect(kind('a,b\n1,2')).toBe('csv')
    expect(kind('Names\nAnn')).toBe('tsv')
    expect(kind('  \n', '<p>no table</p>')).toBeUndefined()
  })
  it('keeps the HTML for a web table and drops leading blank lines', () => {
    const html = '<table><tr><td>x</td></tr></table>'
    expect(decode(fromClipboard({ text: 'x', html })!.data)).toBe(html)
    expect(decode(fromClipboard({ text: '\n\nA\tB\n1\t2', html: '' })!.data)).toBe('A\tB\n1\t2')
  })
})

describe('opening pasted and JSON data', () => {
  it('reads cells copied from Excel, with quoted line breaks and thousands', () => {
    const t = open('Code\tName\tAmount\r\n00123\t"two\r\nlines"\t"1,234.5"\r\n00456\tBo\t7\r\n', 'Pasted table.tsv').read()
    expect(t.columns.map((c) => [c.name, c.kind])).toEqual([['Code', 'text'], ['Name', 'text'], ['Amount', 'number']])
    expect(t.columns[0].values).toEqual(['00123', '00456'])
    expect(t.columns[1].values[0]).toContain('lines')
    expect(t.columns[2].values).toEqual([1234.5, 7])
  })

  it('reads a table copied from a web page', () => {
    const t = open('<html><body><p>Intro</p><table><tr><th>City</th><th>People</th></tr><tr><td>Pune &amp; area</td><td>7</td></tr></table></body></html>', 'Pasted table.html').read()
    expect(t.columns.map((c) => c.name)).toEqual(['City', 'People'])
    expect(textAt(t.columns[0], 0)).toBe('Pune & area')
    expect(t.columns[1].values).toEqual([7])
  })

  it('opens JSON with a tab per list and typed columns', () => {
    const file = open('[{"id":1,"when":"2026-01-02","owner":{"name":"Ann"},"lines":[{"sku":"x"},{"sku":"y"}]},{"id":2,"owner":{"name":"Bo"}}]', 'orders.json')
    expect(file.names).toEqual(['orders', 'lines'])
    const t = file.read()
    expect(t).toMatchObject({ headerRow: 1, rowCount: 2 })
    expect(t.columns.map((c) => [c.name, c.kind])).toEqual([['id', 'number'], ['when', 'text'], ['owner.name', 'text']])
    expect(file.read(1).columns[0].values).toEqual([1, 1])
  })

  it('opens JSON Lines', () => {
    const t = open('{"level":"info","ms":3}\n{"level":"warn","ms":12}\n', 'app.log.jsonl').read()
    expect(t.rowCount).toBe(2)
    expect(t.columns[1].values).toEqual([3, 12])
  })
})
