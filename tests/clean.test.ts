import { describe, expect, it } from 'vitest'
import { applyOp, carryView, guessOrder, isCleanStep, parseDate, parseNumber, type Op } from '../src/clean'
import { convert, type Options } from '../src/convert'
import { makeRecipe, runRecipe } from '../src/recipe'
import { emptyView, kindOf, serialToIso, summarise, textAt, type Table, type Value, type View } from '../src/table'
import { openWorkbook, readTable, writeTable } from '../src/workbook'

const make = (data: Record<string, Value[]>, format: string | null = null, text: (string | null)[] | null = null): Table => {
  const columns = Object.entries(data).map(([name, values]) => {
    const part = { name, values, text, format, kind: kindOf(values, format) }
    return { ...part, summary: summarise(part), width: 100 }
  })
  return { columns, rowCount: columns[0].values.length, headerRow: 1, date1904: false }
}
const one = (values: Value[], op: Op) => applyOp(make({ A: values }), [0], op)
const values = (input: Value[], op: Op) => one(input, op).table.columns[0].values
const replace = { kind: 'replace', find: '', with: '', whole: false, matchCase: false } as const

describe('reading values', () => {
  it('reads numbers people write', () => {
    const cases: [string, number | null][] = [
      ['1,200.50', 1200.5], [' $1,200 ', 1200], ['-$5', -5], ['$-5', -5], ['(300)', -300], ['25%', 0.25], ['1,23,456', 123456], ['Rs. 500', 500], ['₹1,00,000', 100000], ['USD 7', 7], ['1 234', 1234], ['.5', 0.5], ['0', 0],
      ['12,5', null], ['1.2.3', null], ['5 kg', null], ['', null], ['$', null], ['12345678901234567890', null], ['2026-01-02', null],
    ]
    for (const [t, n] of cases) expect([t, parseNumber(t, '.')?.n ?? null]).toEqual([t, n])
    expect(parseNumber('1.234,56 €', ',')?.n).toBe(1234.56)
    expect(parseNumber('1,234.56', ',')).toBeNull()
  })
  it('reads dates people write', () => {
    const iso = (t: string, order: 'dmy' | 'mdy' = 'dmy') => {
      const n = parseDate(t, order, false)
      return n === null ? null : serialToIso(n, false)
    }
    for (const t of ['2025-12-09', '2025/12/9', '20251209', '09/12/2025', '9.12.25', '9 Dec 2025', '09-Dec-25', '9th December, 2025', 'Dec 9, 2025', 'Tue, 9 Dec 2025', '2025-12-09T10:30:00Z']) expect([t, iso(t)]).toEqual([t, '2025-12-09'])
    expect(iso('12/09/2025', 'mdy')).toBe('2025-12-09')
    for (const t of ['31/02/2025', '12/25/2025', 'May', '2025', '9 Foo 2025', '1850-01-01', '2025-12-09 25:00', '12345']) expect([t, iso(t)]).toEqual([t, null])
    expect(parseDate('2025-12-09 6:00 pm', 'dmy', false)).toBe(46000.75)
    expect(parseDate('2025-12-09 12:00 AM', 'dmy', false)).toBe(46000)
  })
  it('works out the day and month order from the data', () => {
    expect(guessOrder(make({ A: ['01/02/2025', '12/25/2025'] }), [0], 'en-GB')).toBe('mdy')
    expect(guessOrder(make({ A: ['01/02/2025', '25/12/2025'] }), [0], 'en-US')).toBe('dmy')
  })
})

describe('cleaning cells', () => {
  it('trims, tidies and changes case, leaving numbers alone', () => {
    expect(values([' a  b\u00a0', '\u200b', 5, null], { kind: 'trim' })).toEqual(['a  b', null, 5, null])
    expect(values([' a \n b ', 'x'], { kind: 'squeeze' })).toEqual(['a b', 'x'])
    expect(values(["mary-ann O'NEIL", 'élan vital'], { kind: 'case', to: 'title' })).toEqual(["Mary-Ann O'neil", 'Élan Vital'])
  })
  it('replaces text literally', () => {
    expect(values(['a.b', 'axb'], { ...replace, find: '.', with: '$&' })).toEqual(['a$&b', 'axb'])
    expect(values(['West', 'west side'], { ...replace, find: 'west', with: 'W', whole: true })).toEqual(['W', 'west side'])
    expect(values(['West', 'west'], { ...replace, find: 'west', with: 'W', matchCase: true })).toEqual(['West', 'W'])
    expect(one(['a'], replace).changed).toBe(0)
  })
  it('turns text into numbers and reports what it could not read', () => {
    const got = one([...Array<string>(18).fill('$1,000'), 'oops', null], { kind: 'number', decimal: '.' })
    expect(got).toMatchObject({ changed: 18, left: 1 })
    expect(got.table.columns[0]).toMatchObject({ kind: 'number' })
    expect(got.table.columns[0].values.slice(17)).toEqual([1000, 'oops', null])
    const percent = one(['25%', '7.5%'], { kind: 'number', decimal: '.' }).table.columns[0]
    expect([percent.values, textAt(percent, 1)]).toEqual([[0.25, 0.075], '7.5%'])
  })
  it('turns a mix of written dates, day counts and packed dates into dates that export', () => {
    const got = one(['9 Dec 2025', 46001, 20251211], { kind: 'date', order: 'dmy' }).table
    expect(got.columns[0]).toMatchObject({ kind: 'date', values: [46000, 46001, 46002], text: ['2025-12-09', '2025-12-10', '2025-12-11'] })
    const again = readTable(openWorkbook(writeTable(got, 'S'), 'a.xlsx'), 'S').columns[0]
    expect([again.kind, textAt(again, 0)]).toEqual(['date', '2025-12-09'])
  })
  it('keeps shown text when turning into text', () => {
    const t = make({ A: [0.25, 0.5] }, '0%', ['25%', '50%'])
    expect(applyOp(t, [0], { kind: 'text' }).table.columns[0]).toMatchObject({ kind: 'text', values: ['25%', '50%'], text: null })
  })
  it('rounds without floating point slips, and redraws currency and percentages', () => {
    expect(values([1.005, -2.5, 1e-9, 1e21], { kind: 'round', digits: 2 })).toEqual([1.01, -2.5, 0, 1e21])
    const money = applyOp(make({ A: [1200.5, -3.25] }, '$#,##0.00', ['$1,200.50', '($3.25)']), [0], { kind: 'round', digits: 0 }).table.columns[0]
    expect([money.values, money.text]).toEqual([[1201, -3], ['$1,201', '($3)']])
    const percent = applyOp(make({ A: [0.1234] }, '0.00%', ['12.34%']), [0], { kind: 'round', digits: 0 }).table.columns[0]
    expect([percent.values[0], textAt(percent, 0)]).toEqual([0.12, '12%'])
  })
  it('empties placeholders, which frees a number column', () => {
    const got = one([1, 2, 'N/A', ' - ', 'Nadia'], { kind: 'blank', words: 'N/A, -' }).table.columns[0]
    expect(got.values).toEqual([1, 2, null, null, 'Nadia'])
    expect(one([1, 2, 'N/A'], { kind: 'blank', words: 'n/a' }).table.columns[0].kind).toBe('number')
  })
  it('fills blanks with a real number, text, or the cell above', () => {
    expect(values([5, null], { kind: 'fill', value: '0' })).toEqual([5, 0])
    expect(values(['a', ' ', null], { kind: 'fill', value: '0' })).toEqual(['a', '0', '0'])
    expect(values([null, 'a', null, null, 'b'], { kind: 'down' })).toEqual([null, 'a', 'a', 'a', 'b'])
  })
  it('never alters the table it is given, and shares columns it did not touch', () => {
    const t = make({ A: [' a '], B: ['b'] })
    const got = applyOp(t, [0, 1], { kind: 'trim' })
    expect(t.columns[0].values).toEqual([' a '])
    expect(got.table.columns[1]).toBe(t.columns[1])
    expect(applyOp(got.table, [0, 1], { kind: 'trim' }).table).toBe(got.table)
  })
})

describe('cleaning columns and rows', () => {
  it('splits and combines into new columns at the end', () => {
    const t = make({ Name: ['Ann  Lee', 'Bo', null], 'Name 1': ['x', 'y', 'z'] })
    const got = applyOp(t, [0], { kind: 'split', by: ' ' }).table
    expect(got.columns.map((c) => [c.name, c.values])).toEqual([['Name', ['Ann  Lee', 'Bo', null]], ['Name 1', ['x', 'y', 'z']], ['Name 1 (2)', ['Ann', 'Bo', null]], ['Name 2', ['Lee', null, null]]])
    expect(applyOp(got, [2, 3], { kind: 'join', by: '-' }).table.columns.at(-1)!.values).toEqual(['Ann-Lee', 'Bo', null])
    expect(applyOp(t, [0], { kind: 'split', by: '' }).changed).toBe(0)
  })
  it('keeps everything when a cell has too many pieces', () => {
    const text = Array.from({ length: 14 }, (_, i) => i).join(',')
    const made = one([text], { kind: 'split', by: ',' }).table.columns.slice(1)
    expect(made).toHaveLength(10)
    expect(made.map((c) => c.values[0]).join(',')).toBe(text)
  })
  it('removes duplicates and incomplete rows', () => {
    const t = make({ A: ['x', 'x', null, null, '1'], B: [1, 1, 2, 3, 4] })
    expect(applyOp(t, [0, 1], { kind: 'dedupe' }).kept).toEqual([0, 2, 3, 4])
    expect(applyOp(t, [0], { kind: 'dedupe' }).kept).toEqual([0, 2, 3, 4])
    expect(applyOp(t, [0], { kind: 'dropBlank' }).table.columns[1].values).toEqual([1, 1, 4])
  })
  it('keeps filters and picked rows on the same data', () => {
    const t = make({ A: [' West', 'West', 'East'], B: [1, null, 3] })
    const view: View = { ...emptyView, filters: [{ col: 0, kind: 'values', values: [' West'] }], rowPicks: [0, 1, 2] }
    expect(carryView(view, t, applyOp(t, [0], { kind: 'trim' })).filters).toEqual([{ col: 0, kind: 'values', values: ['West'] }])
    expect(carryView(view, t, applyOp(t, [1], { kind: 'dropBlank' })).rowPicks).toEqual([0, 1])
    const ranged: View = { ...emptyView, filters: [{ col: 1, kind: 'range', min: 1, max: null }] }
    expect(carryView(ranged, t, applyOp(t, [1], { kind: 'text' })).filters).toEqual([])
  })
})

describe('cleaning in recipes', () => {
  const options: Options = { shape: 'records', values: 'raw', skipEmpty: false, tableName: 't' }
  const clean = [{ columns: null, op: { kind: 'trim' } }, { columns: ['Pay'], op: { kind: 'number', decimal: '.' } }, { columns: ['Who'], op: { kind: 'split', by: ' ' } }] as const
  const raw = make({ Who: [' Ann Lee', 'Bo Roe '], Pay: ['$1,000', '$20'] })
  const cleaned = clean.reduce((t, s) => applyOp(t, s.op.kind === 'trim' ? [0, 1] : s.op.kind === 'number' ? [1] : [0], s.op).table, raw)
  const view: View = { ...emptyView, filters: [{ col: 1, kind: 'range', min: 100, max: null }] }
  const recipe = makeRecipe(cleaned, view, { clean: structuredClone(clean) as never, fields: [{ col: 2, rename: 'first' }, { col: 1, rename: null }], style: 'keep', limit: null, format: 'json', options }, 'x')

  it('cleans a raw file before filtering it', () => {
    const run = runRecipe(raw, recipe)
    expect(run.steps.map((s) => s.label)).toEqual(['Trim ends, all columns', 'Turn into numbers: Pay', 'Split at spaces: Who', 'Keep Pay from 100', 'Take 2 columns'])
    expect(JSON.parse(convert(run.output!, 'json', options))).toEqual([{ first: 'Ann', Pay: 1000 }])
    expect(run.table.columns).toHaveLength(4)
  })
  it('asks when a step is needed or its column is missing', () => {
    expect(runRecipe(raw, recipe, ['clean-1']).problems).toEqual([{ column: 'Pay', reason: 'text' }])
    expect(runRecipe(make({ Who: ['A B'], Wage: ['$500'] }), recipe).problems).toEqual([{ column: 'Pay', reason: 'missing' }])
    expect(JSON.parse(convert(runRecipe(make({ Who: ['A B'], Wage: ['$500'] }), recipe, [], { Pay: 1 }).output!, 'json', options))).toEqual([{ first: 'A', Pay: 500 }])
  })
  it('rejects damaged saved steps', () => {
    expect(clean.every(isCleanStep)).toBe(true)
    for (const bad of [null, {}, { columns: null, op: null }, { columns: null, op: { kind: 'constructor' } }, { columns: [1], op: { kind: 'trim' } }, { columns: null, op: { kind: 'round', digits: 'x' } }]) expect(isCleanStep(bad)).toBe(false)
  })
})
