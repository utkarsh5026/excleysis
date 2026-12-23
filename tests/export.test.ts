import { describe, expect, it } from 'vitest'
import { convert, htmlPage, nestPaths, xmlName, type Options } from '../src/convert'
import type { Kind, Table, Value } from '../src/table'

const opts: Options = { shape: 'records', values: 'raw', skipEmpty: false, tableName: 'orders' }

/** A table straight from column values. Columns holding a number are numbers unless `kinds` says otherwise. */
function make(data: Record<string, Value[]>, kinds: Record<string, Kind> = {}): Table {
  const names = Object.keys(data)
  return {
    headerRow: 1,
    date1904: false,
    rowCount: names.length ? data[names[0]].length : 0,
    columns: names.map((name) => ({
      name,
      kind: kinds[name] ?? (data[name].some((v) => typeof v === 'number') ? 'number' : 'text'),
      values: data[name],
      text: null,
      format: null,
      width: 10,
      summary: { about: '', bars: [] },
    })),
  }
}

// 46000 is 2025-12-09.
const orders = () => make({ Region: ['West', 'East', 'West'], When: [46000, 46001.5, 46002], Revenue: [1200.5, null, 300], Paid: [true, false, true] }, { When: 'date' })

describe('SQL', () => {
  it('quotes names and text for each database', () => {
    const t = make({ Who: ["O'Neil"], Note: ['a\\b'] })
    const sql = (dialect?: Options['dialect']) => convert(t, 'sql', { ...opts, dialect })
    // Recipes saved before the database choice keep their old output.
    expect(sql()).toBe(`INSERT INTO "orders" ("Who", "Note") VALUES\n  ('O''Neil', 'a\\b');`)
    expect(sql('sqlite')).toBe(sql('postgres'))
    expect(sql('mysql')).toBe("INSERT INTO `orders` (`Who`, `Note`) VALUES\n  ('O''Neil', 'a\\\\b');")
    expect(sql('sqlserver')).toBe("INSERT INTO [orders] ([Who], [Note]) VALUES\n  (N'O''Neil', N'a\\b');")
    expect(convert(make({ 'A]B': [1], 'C`D': [2] }), 'sql', { ...opts, dialect: 'sqlserver' })).toContain('([A]]B], [C`D])')
    expect(convert(make({ 'A]B': [1], 'C`D': [2] }), 'sql', { ...opts, dialect: 'mysql' })).toContain('(`A]B`, `C``D`)')
  })
  it('writes true and false the way each database takes them', () => {
    expect(convert(orders(), 'sql', opts)).toContain("('West', '2025-12-09', 1200.5, TRUE)")
    expect(convert(orders(), 'sql', { ...opts, dialect: 'sqlserver' })).toContain("(N'East', N'2025-12-10T12:00:00', NULL, 0)")
    expect(convert(orders(), 'sql', { ...opts, dialect: 'sqlite' })).toContain("('West', '2025-12-11', 300, 1)")
  })
  it('guesses column types for CREATE TABLE', () => {
    const create = (dialect: Options['dialect']) => convert(orders(), 'sql', { ...opts, dialect, createTable: true }).split('\n\n')[0]
    expect(create('postgres')).toBe('CREATE TABLE "orders" (\n  "Region" TEXT NOT NULL,\n  "When" TIMESTAMP NOT NULL,\n  "Revenue" DOUBLE PRECISION,\n  "Paid" BOOLEAN NOT NULL\n);')
    expect(create('mysql')).toBe('CREATE TABLE `orders` (\n  `Region` TEXT NOT NULL,\n  `When` DATETIME NOT NULL,\n  `Revenue` DOUBLE,\n  `Paid` BOOLEAN NOT NULL\n);')
    expect(create('sqlite')).toBe('CREATE TABLE "orders" (\n  "Region" TEXT NOT NULL,\n  "When" TEXT NOT NULL,\n  "Revenue" REAL,\n  "Paid" INTEGER NOT NULL\n);')
    expect(create('sqlserver')).toBe('CREATE TABLE [orders] (\n  [Region] NVARCHAR(255) NOT NULL,\n  [When] DATETIME2 NOT NULL,\n  [Revenue] FLOAT,\n  [Paid] BIT NOT NULL\n);')
    const numbers = make({ Small: [1, 2], Big: [1, 3_000_000_000], Day: [46000, 46001] }, { Day: 'date' })
    expect(convert(numbers, 'sql', { ...opts, createTable: true })).toContain('"Small" INTEGER NOT NULL,\n  "Big" BIGINT NOT NULL,\n  "Day" DATE NOT NULL')
    expect(convert(numbers, 'sql', { ...opts, dialect: 'mysql', createTable: true })).toContain('`Small` INT NOT NULL')
    expect(convert(make({ Long: ['x'.repeat(300), null] }), 'sql', { ...opts, dialect: 'sqlserver', createTable: true })).toContain('[Long] NVARCHAR(4000)\n')
  })
  it('treats values shown as text as text, and guesses from every row in a preview', () => {
    const t = orders()
    t.columns[2].text = ['$1,200.50', null, '$300.00']
    expect(convert(t, 'sql', { ...opts, values: 'shown', createTable: true })).toContain('"Revenue" TEXT,')
    const first = { ...t, rowCount: 1, columns: t.columns.map((c) => ({ ...c, values: c.values.slice(0, 1) })) }
    expect(convert(first, 'sql', { ...opts, createTable: true })).toContain('"Revenue" DOUBLE PRECISION NOT NULL')
    expect(convert(first, 'sql', { ...opts, createTable: true }, t)).toContain('"Revenue" DOUBLE PRECISION,')
  })
  it('still writes CREATE TABLE when no rows are left', () => {
    expect(convert(make({ A: [] }), 'sql', opts)).toBe('')
    expect(convert(make({ A: [] }), 'sql', { ...opts, tableName: ' ', createTable: true })).toBe('CREATE TABLE "data" (\n  "A" TEXT\n);')
  })
})

describe('nested output', () => {
  it('nests names with dots only where nothing is lost', () => {
    expect(nestPaths(['a', 'a.b', 'x.y', 'x.z', 'p..q', 'No. of items', 'm.n.o'])).toEqual([['a'], ['a.b'], ['x', 'y'], ['x', 'z'], ['p..q'], ['No. of items'], ['m', 'n', 'o']])
  })
  it('turns address.city into an object in JSON and JSON Lines', () => {
    const t = make({ id: [1], 'address.city': ['Pune'], 'address.zip': [411001], '__proto__.x': ['a'] })
    const nested = { ...opts, nested: true }
    const [row] = JSON.parse(convert(t, 'json', nested))
    expect(Object.keys(row)).toEqual(['id', 'address', '__proto__'])
    expect(row.address).toEqual({ city: 'Pune', zip: 411001 })
    expect(JSON.parse(convert(t, 'jsonl', nested)).address.city).toBe('Pune')
    expect(JSON.parse(convert(t, 'json', { ...nested, shape: 'columns' })).address.zip).toEqual([411001])
    expect(JSON.parse(convert(t, 'json', { ...nested, shape: 'keyed' }))['1'][0].address.city).toBe('Pune')
    // Off unless asked for.
    expect(Object.keys(JSON.parse(convert(t, 'json', opts))[0])).toContain('address.city')
    // Flat formats ignore it.
    expect(convert(t, 'csv', nested).split('\n')[0]).toBe('id,address.city,address.zip,__proto__.x')
  })
  it('leaves out empty values inside nested objects when asked', () => {
    const t = make({ 'a.b': [null], 'a.c': [1] })
    expect(JSON.parse(convert(t, 'json', { ...opts, nested: true, skipEmpty: true }))).toEqual([{ a: { c: 1 } }])
  })
})

describe('YAML', () => {
  it('quotes text that would read as something else', () => {
    const t = make({ Name: ['Zoë', 'Ann'], Code: ['00123', '7'], Answer: ['yes', 'no'], Note: ['a: b', null], Count: [1, 2.5] })
    expect(convert(t, 'yaml', opts)).toBe(
      '- Name: Zoë\n  Code: "00123"\n  Answer: "yes"\n  Note: "a: b"\n  Count: 1\n- Name: Ann\n  Code: "7"\n  Answer: "no"\n  Note: null\n  Count: 2.5',
    )
  })
  it('follows the shape and nesting choices', () => {
    expect(convert(make({ a: [1], b: [2] }), 'yaml', { ...opts, shape: 'columns' })).toBe('a:\n  - 1\nb:\n  - 2')
    expect(convert(make({ k: ['x'], 'a.b': [2] }), 'yaml', { ...opts, shape: 'keyed', nested: true })).toBe('x:\n  - a:\n      b: 2')
    expect(convert(make({ 'a.b': [true] }), 'yaml', { ...opts, nested: true })).toBe('- a:\n    b: true')
    expect(convert(make({ a: [] }), 'yaml', opts)).toBe('[]')
  })
})

describe('XML', () => {
  it('makes tag names from column names', () => {
    expect([xmlName('Order ID'), xmlName('2024'), xmlName('Zoë'), xmlName('a-b.c')]).toEqual(['Order_ID', '_2024', 'Zoë', 'a-b.c'])
    expect(convert(make({ 'a b': [1], 'a_b': [3] }), 'xml', opts)).toContain('<a_b>1</a_b>\n    <a_b_2>3</a_b_2>')
  })
  it('escapes text, drops characters XML cannot hold, and nests', () => {
    const t = make({ 'Order ID': [1, 3], Note: ['<b> & \u0001', 'x'], 'address.city': ['Pune', null] })
    expect(convert(t, 'xml', { ...opts, nested: true, skipEmpty: true })).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n<rows>\n  <row>\n    <Order_ID>1</Order_ID>\n    <Note>&lt;b&gt; &amp; </Note>\n    <address>\n      <city>Pune</city>\n    </address>\n  </row>\n  <row>\n    <Order_ID>3</Order_ID>\n    <Note>x</Note>\n  </row>\n</rows>',
    )
    expect(convert(make({ a: [null] }), 'xml', opts)).toContain('<a/>')
  })
})

describe('HTML', () => {
  it('writes a table, and a whole page to download', () => {
    const table = convert(make({ Who: ['<Ann> & "Bo"\nJr'], Amount: [5] }), 'html', opts)
    expect(table).toBe(
      '<table>\n  <thead>\n    <tr><th>Who</th><th style="text-align: right">Amount</th></tr>\n  </thead>\n  <tbody>\n    <tr><td>&lt;Ann&gt; &amp; &quot;Bo&quot;<br>Jr</td><td style="text-align: right">5</td></tr>\n  </tbody>\n</table>',
    )
    expect(htmlPage(table, 'Q1 <draft>')).toMatch(/^<!DOCTYPE html>[\s\S]*<meta charset="utf-8">[\s\S]*<title>Q1 &lt;draft&gt;<\/title>[\s\S]*<table>/)
  })
})
