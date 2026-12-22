import { describe, expect, it } from 'vitest'
import type { Options } from '../src/convert'
import { convert } from '../src/convert'
import { findColumn, makeRecipe, runRecipe } from '../src/recipe'
import { emptyView, extract, isoToSerial, type Table, type View } from '../src/table'
import { openWorkbook, readTable } from '../src/workbook'

const options: Options = { shape: 'records', values: 'raw', skipEmpty: false, tableName: 't' }
const csv = (text: string): Table => {
  const book = openWorkbook(new TextEncoder().encode(text).buffer as ArrayBuffer, 'a.csv')
  return readTable(book, book.SheetNames[0])
}
const september = csv('Region,Product,Unit Price\nWest,Desk,30\nEast,Desk,20\nWest,Lamp,10\nWest,Tray,40')
const view: View = { ...emptyView, filters: [{ col: 0, kind: 'values', values: ['West'] }, { col: 2, kind: 'range', min: 20, max: null }], sort: { col: 2, desc: true } }
const output = { fields: [{ col: 1, rename: null }, { col: 2, rename: 'price' }], style: 'camel' as const, limit: null, format: 'json' as const, options }
const recipe = makeRecipe(september, view, output, 'West prices')
const result = (t: Table | null) => t && JSON.parse(convert(t, 'json', options))

describe('recipes', () => {
  it('repeats the selection and counts rows after each step', () => {
    const run = runRecipe(september, recipe)
    expect(run.steps.map((s) => [s.label, s.rows])).toEqual([['Keep Region: West', 3], ['Keep Unit Price from 20', 2], ['Sort by Unit Price, highest first', 2], ['Take 2 columns', 2]])
    expect(result(run.output)).toEqual([{ product: 'Tray', price: 40 }, { product: 'Desk', price: 30 }])
  })
  it('finds columns that moved or were respelled', () => {
    const october = csv('unit_price,Extra,PRODUCT,region \n50,x,Chair,West\n5,x,Desk,West')
    expect(result(runRecipe(october, recipe).output)).toEqual([{ product: 'Chair', price: 50 }])
    expect(findColumn(csv('A b,a_b\n1,2'), 'ab')).toBe(-1)
  })
  it('gives no result until a missing column is settled', () => {
    const november = csv('Region,Item,Unit Price\nWest,Chair,50')
    const run = runRecipe(november, recipe)
    expect(run.problems).toEqual([{ column: 'Product', reason: 'missing' }])
    expect(run.output).toBeNull()
    expect(result(runRecipe(november, recipe, [], { Product: 1 }).output)).toEqual([{ product: 'Chair', price: 50 }])
    expect(result(runRecipe(november, recipe, [], { Product: null }).output)).toEqual([{ price: 50 }])
  })
  it('rejects a number range on a column that now holds text', () => {
    const odd = csv('Region,Product,Unit Price\nWest,Chair,fifty')
    expect(runRecipe(odd, recipe).problems).toContainEqual({ column: 'Unit Price', reason: 'text' })
    expect(runRecipe(odd, recipe, ['filter-1']).problems).toEqual([])
  })
  it('lets steps be skipped, and limits after sorting', () => {
    expect(runRecipe(september, recipe, ['filter-0', 'filter-1']).rows).toHaveLength(4)
    expect(result(runRecipe(september, { ...recipe, limit: 1 }).output)).toEqual([{ product: 'Tray', price: 40 }])
    expect(runRecipe(september, { ...recipe, limit: 1 }).view.rowPicks).toEqual([3])
    expect(runRecipe(september, recipe, ['fields']).cols).toEqual([0, 1, 2])
  })
  it('keeps date ranges right between the 1900 and 1904 calendars', () => {
    const days = (date1904: boolean): Table => {
      const values = ['2026-09-01', '2026-10-01'].map((d) => isoToSerial(d, date1904))
      const part = { columns: [{ name: 'When', kind: 'date' as const, values, text: null, format: 'yyyy-mm-dd', width: 90, summary: { about: '', bars: [] } }], rowCount: 2, headerRow: 1, date1904 }
      return extract(part, [0], [0, 1])
    }
    for (const from of [true, false]) {
      const saved = makeRecipe(days(from), { ...emptyView, filters: [{ col: 0, kind: 'range', min: isoToSerial('2026-09-15', from), max: null }] }, { ...output, fields: [{ col: 0, rename: null }] }, 'x')
      expect(result(runRecipe(days(!from), saved).output)).toEqual([{ when: '2026-10-01' }])
      expect(runRecipe(days(!from), saved).steps[0].label).toBe('Keep When from 2026-09-15')
    }
  })
})
