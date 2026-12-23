import { describe, expect, it } from 'vitest'
import { guessKeys, lookUp } from '../src/lookup'
import { kindOf, summarise, textAt, type Table, type Value } from '../src/table'

const make = (data: Record<string, Value[]>, format: string | null = null, date1904 = false): Table => {
  const columns = Object.entries(data).map(([name, values]) => {
    const part = { name, values, text: null, format, kind: kindOf(values, format) }
    return { ...part, summary: summarise(part), width: 100 }
  })
  return { columns, rowCount: columns[0].values.length, headerRow: 1, date1904 }
}
const orders = make({ Order: ['a', 'b', 'c', 'd', 'e'], Customer: [101, ' 102', null, 'X9', '00101'] })
const people = make({ Name: ['Ann', 'Bo', 'Cy', 'Al'], Code: ['101', 102, 'x9 ', 101] })

describe('looking up', () => {
  it('matches across types, capitals and spaces, but not leading zeros', () => {
    const got = lookUp(orders, people, { key: 1, match: 1, take: [0] })
    expect(got.table.columns[2]).toMatchObject({ name: 'Name', values: ['Ann', 'Bo', null, 'Cy', null] })
    expect(got).toMatchObject({ matched: 3, missing: 1, missed: ['00101'], repeated: 1, changed: 1 })
    expect(orders.columns).toHaveLength(2)
  })
  it('renames a column that already exists, and adds nothing when nothing matches', () => {
    expect(lookUp(people, people, { key: 1, match: 1, take: [0] }).table.columns[2].name).toBe('Name (2)')
    expect(lookUp(orders, people, { key: 0, match: 0, take: [1] })).toMatchObject({ changed: 0, matched: 0, table: orders })
  })
  it('keeps how amounts are shown', () => {
    const priced = make({ Code: ['101'], Price: [5] })
    priced.columns[1] = { ...priced.columns[1], text: ['$5.00'], format: '$0.00' }
    const column = lookUp(orders, priced, { key: 1, match: 0, take: [1] }).table.columns[2]
    expect([textAt(column, 0), textAt(column, 1), column.format]).toEqual(['$5.00', '', '$0.00'])
  })
  it('meets on the same day across the 1900 and 1904 calendars', () => {
    const mine = make({ When: [46000] }, 'yyyy-mm-dd')
    const theirs = make({ When: [46000 - 1462], Due: [46001 - 1462] }, 'yyyy-mm-dd', true)
    expect(lookUp(mine, theirs, { key: 0, match: 0, take: [1] }).table.columns[1].values).toEqual([46001])
    expect(lookUp(theirs, mine, { key: 0, match: 0, take: [0] }).matched).toBe(1)
  })
  it('suggests which columns to match', () => {
    expect(guessKeys(orders, people, null)).toEqual({ key: 1, match: 1 })
    // Small counts also overlap with ids, but the shared name decides.
    const a = make({ Units: [1, 2, 3], ID: [1, 2, 7] })
    const b = make({ Label: ['x', 'y', 'z'], id: [1, 2, 3] })
    expect(guessKeys(a, b, null)).toEqual({ key: 1, match: 1 })
    expect(guessKeys(a, b, 0)).toEqual({ key: 0, match: 1 })
  })
})
