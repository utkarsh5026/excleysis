import { describe, expect, it } from 'vitest'
import { convert, DIALECTS, FORMATS, type Format, type Options } from '../src/convert'
import { highlight, type TokenKind } from '../src/highlight'
import type { Table, Value } from '../src/table'

const opts: Options = { shape: 'records', values: 'raw', skipEmpty: false, tableName: 'orders', createTable: true }

function make(data: Record<string, Value[]>): Table {
  const names = Object.keys(data)
  return {
    headerRow: 1,
    date1904: false,
    rowCount: data[names[0]].length,
    columns: names.map((name) => ({ name, kind: data[name].some((v) => typeof v === 'number') ? 'number' : 'text', values: data[name], text: null, format: null, width: 10, summary: { about: '', bars: [] } })),
  }
}

const show = (t: Table, format: Format, o = opts) => convert(t, format === 'excel' ? 'markdown' : format, o)
const of = (text: string, format: Format, kind: TokenKind) => highlight(text, format).filter((t) => t.kind === kind).map((t) => t.text)

const simple = make({ Who: ['Ann', null], Units: [-2.5, 1e21], Paid: [true, false] })
const nasty = ['a "b" \\', "O'Neil\\", '<b x="1"> & c', 'a: b, "c": 1', 'x|y\nz', '[q]] `r`', '- 5', "'); DROP", '', ' 7 ', '\u2028:']

describe('highlight', () => {
  it('never changes the text, whatever the sheet holds', () => {
    const t = make({ ...Object.fromEntries(nasty.map((n, i) => [`${n}${i}`, nasty])), n: nasty.map((_, i) => i) })
    for (const { id } of FORMATS)
      for (const { id: dialect } of DIALECTS)
        for (const shape of ['records', 'columns', 'keyed'] as const) {
          const text = show(t, id, { ...opts, dialect, shape })
          expect(highlight(text, id).map((x) => x.text).join('')).toBe(text)
        }
    expect(highlight('', 'json')).toEqual([])
  })

  it('tells names, text, numbers and literals apart', () => {
    for (const format of ['json', 'jsonl', 'yaml'] as const) {
      const text = show(simple, format)
      expect(of(text, format, 'name').map((n) => n.replaceAll('"', ''))).toEqual(['Who', 'Units', 'Paid', 'Who', 'Units', 'Paid'])
      expect(of(text, format, 'string').map((n) => n.replaceAll('"', ''))).toEqual(['Ann'])
      expect(of(text, format, 'number')).toEqual(['-2.5', '1e+21'])
      expect(of(text, format, 'literal')).toEqual(['true', 'null', 'false'])
    }
  })

  it('reads the first line of CSV and Markdown as names', () => {
    for (const format of ['csv', 'markdown', 'excel'] as const) {
      const text = show(simple, format)
      expect(of(text, format, 'name').map((s) => s.trim())).toEqual(['Who', 'Units', 'Paid'])
      expect(of(text, format, 'string').map((s) => s.trim())).toEqual(['Ann'])
      expect(of(text, format, 'number').map((s) => s.trim())).toEqual(['-2.5', '1e+21'])
    }
    expect(of('"a\nb",c\n"d\ne",1', 'csv', 'name')).toEqual(['"a\nb"', 'c'])
  })

  it('keeps quoted SQL whole for each database', () => {
    const t = make({ 'NULL ]`"': ["it's 'NULL' 5"] })
    for (const { id: dialect } of DIALECTS) {
      const text = show(t, 'sql', { ...opts, dialect })
      expect(of(text, 'sql', 'name')).toHaveLength(4)
      expect(of(text, 'sql', 'string')).toEqual([`${dialect === 'sqlserver' ? 'N' : ''}'it''s ''NULL'' 5'`])
      expect(of(text, 'sql', 'tag')).toEqual(expect.arrayContaining(['CREATE', 'TABLE', 'NOT NULL', 'INSERT', 'VALUES']))
      expect(of(text, 'sql', 'literal')).toEqual([])
    }
  })

  it('separates tags, attributes and text', () => {
    const t = make({ Note: ['say a="b"'], Units: [5] })
    expect(of(show(t, 'xml'), 'xml', 'string')).toEqual(['"1.0"', '"UTF-8"', 'say a="b"'])
    expect(of(show(t, 'xml'), 'xml', 'tag')).toEqual(expect.arrayContaining(['<?xml', '?>', '<Note', '</Note', '>']))
    const html = show(t, 'html')
    expect(of(html, 'html', 'name')).toEqual(['Note', 'style', 'Units', 'style'])
    expect(of(html, 'html', 'number')).toEqual(['5'])
  })

  it('stops coloring very long output', () => {
    const text = JSON.stringify(Array.from({ length: 100_000 }, (_, i) => i))
    const tokens = highlight(text, 'json')
    expect(tokens.length).toBeLessThan(50_000)
    expect(tokens.map((t) => t.text).join('')).toBe(text)
  })
})
