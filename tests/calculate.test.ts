import { describe, expect, it } from 'vitest'
import { applyOp, isCleanStep, type Op } from '../src/clean'
import { summarize } from '../src/summary'
import { kindOf, summarise, textAt, type Table, type Value } from '../src/table'

type Col = { values: Value[]; format?: string; text?: (string | null)[] }
const make = (data: Record<string, Col | Value[]>): Table => {
  const columns = Object.entries(data).map(([name, d]) => {
    const { values, format = null, text = null } = (Array.isArray(d) ? { values: d } : d) as Col
    const part = { name, values, text, format, kind: kindOf(values, format) }
    return { ...part, summary: summarise(part), width: 100 }
  })
  return { columns, rowCount: columns[0].values.length, headerRow: 1, date1904: false }
}
const calc = (sign: '+' | '-' | '*' | '/' | 'average', by: number | null = null, flip = false): Op => ({ kind: 'calc', sign, by, flip })
const added = (t: Table, cols: number[], op: Op) => applyOp(t, cols, op).table.columns.slice(t.columns.length)
const dates = { values: [46000, 46031, null], format: 'yyyy-mm-dd', text: ['2025-12-09', '2026-01-09', null] }

describe('calculating', () => {
  const t = make({ A: [0.1, 6, null, 5], B: [0.2, 3, 4, 0] })
  it('combines columns, treating blanks and zero safely', () => {
    expect(added(t, [0, 1], calc('+'))[0]).toMatchObject({ name: 'A + B', values: [0.3, 9, 4, 5] })
    expect(added(t, [0, 1], calc('-'))[0].values.slice(1)).toEqual([3, null, 5])
    expect(added(t, [0, 1], calc('/'))[0].values).toEqual([0.5, 2, null, null])
    expect(added(t, [0, 1], calc('/', null, true))[0].values.slice(1)).toEqual([0.5, null, 0])
    expect(added(t, [0, 1], calc('average'))[0].values).toEqual([0.15, 4.5, 4, 2.5])
    expect(added(t, [0], calc('+'))).toEqual([])
  })
  it('works with a typed number, either way round', () => {
    expect(added(t, [1], calc('*', 10))[0]).toMatchObject({ name: 'B × 10', values: [2, 30, 40, 0] })
    expect(added(t, [0], calc('-', 10, true))[0]).toMatchObject({ name: '10 − A', values: [9.9, 4, null, 5] })
  })
  it('knows days between dates from a moved date', () => {
    const d = make({ Start: dates, End: { ...dates, values: [46010, 46031, 5] } })
    expect(added(d, [0, 1], calc('-', null, true))[0]).toMatchObject({ kind: 'number', values: [10, 0, null] })
    expect(added(d, [0], calc('+', 7))[0]).toMatchObject({ kind: 'date', text: ['2025-12-16', '2026-01-16', null] })
  })
  it('takes parts of text and dates', () => {
    const e = make({ Email: ['ann@x.org', 'none', null] })
    const part = (take: 'first' | 'last' | 'before' | 'after') => added(e, [0], { kind: 'part', take, count: 3, mark: '@' })[0].values
    expect([part('first'), part('last'), part('before'), part('after')]).toEqual([['ann', 'non', null], ['org', 'one', null], ['ann', null, null], ['x.org', null, null]])
    const d = make({ When: dates })
    const piece = (p: 'year' | 'quarter' | 'month' | 'day' | 'weekday') => added(d, [0], { kind: 'datePart', part: p })[0].values[0]
    expect((['year', 'quarter', 'month', 'day', 'weekday'] as const).map(piece)).toEqual([2025, '2025 Q4', '2025-12', 9, 'Tuesday'])
    expect(added(e, [0], { kind: 'datePart', part: 'year' })).toEqual([])
  })
  it('works along a column', () => {
    const n = make({ N: [10, null, 30, 10] })
    const along = (as: 'running' | 'share' | 'rank') => added(n, [0], { kind: 'along', as })[0]
    expect(along('running').values).toEqual([10, null, 40, 50])
    expect(along('rank').values).toEqual([2, null, 1, 2])
    expect(textAt(along('share'), 2)).toBe('60%')
  })
  it('labels rows by a rule', () => {
    const when = (table: Table, test: 'more' | 'is' | 'contains' | 'blank', value: string) => added(table, [0], { kind: 'when', test, value, yes: 'Y', no: '' })[0]?.values
    expect(when(t, 'more', '1')).toEqual([null, 'Y', null, 'Y'])
    expect(when(t, 'blank', '')).toEqual([null, null, 'Y', null])
    expect(when(t, 'more', 'abc')).toBeUndefined()
    expect(when(make({ T: ['West', 'Midwest'] }), 'is', 'west')).toEqual(['Y', null])
    expect(when(make({ T: ['West', 'Midwest'] }), 'contains', 'west')).toEqual(['Y', 'Y'])
    expect(when(make({ D: dates }), 'more', '2026-01-01')).toEqual([null, 'Y', null])
  })
  it('can be saved in a recipe', () => {
    expect(isCleanStep({ columns: ['A'], op: calc('*', 2) })).toBe(true)
    expect(isCleanStep({ columns: ['A'], op: { ...calc('+'), sign: '%' } })).toBe(false)
  })
})

describe('summarizing', () => {
  const t = make({
    Region: ['West', 'East', 'West', null],
    Pay: { values: [1200.5, 20, 300, null], format: '$#,##0.00', text: ['$1,200.50', '$20.00', '$300.00', null] },
    Rate: { values: [0.1, 0.2, 0.25, 0.5], format: '0%', text: ['10%', '20%', '25%', '50%'] },
  })
  const shown = (r: Table) => r.columns.map((c) => [c.name, ...c.values.map((_, i) => textAt(c, i))])
  it('groups the given rows, with blanks last and amounts still formatted', () => {
    expect(shown(summarize(t, [0, 1, 2, 3], [{ col: 0, how: 'group' }, { col: 1, how: 'sum' }, { col: 2, how: 'average' }]))).toEqual([
      ['Region', 'East', 'West', ''],
      ['Rows', '1', '2', '1'],
      ['Sum of Pay', '$20.00', '$1,500.50', ''],
      ['Average of Rate', '20%', '17.5%', '50%'],
    ])
    expect(summarize(t, [0], [{ col: 0, how: 'group' }]).rowCount).toBe(1)
  })
  it('gives one total row without groups', () => {
    const r = summarize(t, [0, 1, 2, 3], [{ col: 1, how: 'max' }, { col: 0, how: 'different' }, { col: 0, how: 'count' }])
    expect(shown(r)).toEqual([['Rows', '4'], ['Largest Pay', '$1,200.50'], ['Different Region', '2'], ['Filled Region', '3']])
  })
})
