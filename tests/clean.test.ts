import { describe, expect, it } from 'vitest'
import { carryView, cleanLabel, cleanTable, describeChange, guessOrder, isCleanStep, readDate, splitParts, type CleanStep } from '../src/clean'
import { convert, type Options } from '../src/convert'
import { makeRecipe, runRecipe } from '../src/recipe'
import { loadRecipes } from '../src/recipeStore'
import { emptyView, isoToSerial, readNumber, summarise, textAt, type Column, type Table, type Value } from '../src/table'

const options: Options = { shape: 'records', values: 'raw', skipEmpty: false, tableName: 't' }

/** A table as a CSV file would give it: plain numbers become numbers, empty cells are empty. */
function table(head: string[], ...rows: (string | number | null)[][]): Table {
  const columns = head.map((name, c): Column => {
    const values: Value[] = rows.map((r) => (r[c] === null || r[c] === '' ? null : typeof r[c] === 'string' ? readNumber(r[c] as string) : r[c]))
    const filled = values.filter((v) => v !== null).length
    const numbers = values.filter((v) => typeof v === 'number').length
    const part = { name, kind: numbers && numbers >= filled * 0.9 ? ('number' as const) : ('text' as const), values, text: null, format: null }
    return { ...part, summary: summarise(part), width: 100 }
  })
  return { columns, rowCount: rows.length, headerRow: 1, date1904: false }
}
const json = (t: Table) => JSON.parse(convert(t, 'json', options))
const run = (t: Table, ...steps: CleanStep[]) => cleanTable(t, steps)

describe('clean-up steps', () => {
  const people = table(['Name', 'City', 'Joined', 'Amount'], ['  ada   lovelace ', 'london', '03/04/2026', ' 1,200 '], ['GRACE hopper', 'New  York', '25/12/2025', '$300'], ['  ada   lovelace ', 'london', '03/04/2026', ' 1,200 '], [null, '   ', null, null])

  it('trims spaces, empties blank cells and reads numbers that were hidden by spaces', () => {
    const { table: t, results } = run(people, { op: 'trim', column: null })
    expect(textAt(t.columns[0], 0)).toBe('ada lovelace')
    expect(t.columns[1].values[3]).toBeNull()
    expect(t.columns[3].values[0]).toBe(1200)
    expect(describeChange(results[0]!)).toBe('Changed 6 cells')
  })

  it('keeps line breaks inside a cell', () => {
    const { table: t } = run(table(['Address'], ['  1 Main St \n  Springfield ']), { op: 'trim', column: 'Address' })
    expect(t.columns[0].values[0]).toBe('1 Main St\nSpringfield')
  })

  it('changes case', () => {
    const titled = run(people, { op: 'trim', column: 'Name' }, { op: 'case', column: 'Name', to: 'title' }).table
    expect(titled.columns[0].values.slice(0, 2)).toEqual(['Ada Lovelace', 'Grace Hopper'])
    expect(run(people, { op: 'case', column: 'City', to: 'upper' }).table.columns[1].values[0]).toBe('LONDON')
    expect(changeOne("o'neil-smith", 'title')).toBe("O'neil-Smith")
  })

  it('finds and replaces, and turns the result into numbers when it can', () => {
    const t = run(people, { op: 'replace', column: 'Amount', find: '$', with: '', matchCase: false, wholeCell: false }, { op: 'trim', column: 'Amount' }).table
    expect(t.columns[3].values).toEqual([1200, 300, 1200, null])
    expect(t.columns[3].kind).toBe('number')
    const whole = run(people, { op: 'replace', column: null, find: 'LONDON', with: 'London', matchCase: false, wholeCell: true }).table
    expect(whole.columns[1].values.slice(0, 3)).toEqual(['London', 'New  York', 'London'])
    const strict = run(people, { op: 'replace', column: 'City', find: 'LONDON', with: 'x', matchCase: true, wholeCell: false })
    expect(describeChange(strict.results[0]!)).toBe('Nothing to change')
    expect(run(people, { op: 'replace', column: 'City', find: '.', with: '!', matchCase: true, wholeCell: false }).results[0]!.changed).toBe(0)
  })

  it('fills empty cells', () => {
    const t = run(people, { op: 'replace', column: 'Joined', find: '', with: 'unknown', matchCase: false, wholeCell: true }).table
    expect(t.columns[2].values[3]).toBe('unknown')
  })

  it('splits a column into a fixed number of new columns at the end', () => {
    const t = run(people, { op: 'trim', column: 'Name' }, { op: 'split', column: 'Name', by: ' ', parts: 2 }).table
    expect(t.columns.map((c) => c.name)).toEqual(['Name', 'City', 'Joined', 'Amount', 'Name 1', 'Name 2'])
    expect(t.columns[5].values).toEqual(['lovelace', 'hopper', 'lovelace', null])
    const tags = table(['Tags', 'Tags 1'], ['a,b,c,d', 'x'], ['5,6', 'y'])
    expect(splitParts(tags, 0, ',')).toBe(4)
    const split = run(tags, { op: 'split', column: 'Tags', by: ',', parts: 3 }).table
    expect(split.columns.slice(2).map((c) => [c.name, c.values])).toEqual([
      ['Tags 1 (2)', ['a', 5]],
      ['Tags 2', ['b', 6]],
      ['Tags 3', ['c,d', null]],
    ])
    expect(run(table(['Size'], ['10x20'], ['3x4']), { op: 'split', column: 'Size', by: 'x', parts: 2 }).table.columns[2].kind).toBe('number')
  })

  it('reads dates written in many ways', () => {
    expect(readDate('03/04/2026', 'dmy')).toBe('2026-04-03')
    expect(readDate('03/04/2026', 'mdy')).toBe('2026-03-04')
    expect(readDate('2026-03-04T09:30:00Z', 'dmy')).toBe('2026-03-04 09:30:00')
    expect(readDate('4 Mar 2026', 'mdy')).toBe('2026-03-04')
    expect(readDate('March 4th, 2026', 'dmy')).toBe('2026-03-04')
    expect(readDate('4-sept-26', 'dmy')).toBe('2026-09-04')
    expect(readDate('12/31/99 7:05 pm', 'mdy')).toBe('1999-12-31 19:05')
    for (const bad of ['31/02/2026', '2026-13-01', 'soon', '12/31/2026', '1/2/345', '2026-01-01 25:00', 'Mayday 4, 2026']) expect(readDate(bad, 'dmy')).toBeNull()
  })

  it('guesses the order from a date that only reads one way', () => {
    expect(guessOrder(people, 2)).toBe('dmy')
    expect(guessOrder(table(['When'], ['12/25/2025'], ['01/02/2026']), 0)).toBe('mdy')
    expect(guessOrder(table(['When'], ['01/02/2026']), 0)).toBeNull()
  })

  it('turns text into dates that sort, filter and export as dates', () => {
    const { table: t, results } = run(people, { op: 'dates', column: 'Joined', order: 'dmy' })
    expect(t.columns[2].kind).toBe('date')
    expect(textAt(t.columns[2], 1)).toBe('2025-12-25')
    expect(json(t).map((r: Record<string, unknown>) => r.Joined)).toEqual(['2026-04-03', '2025-12-25', '2026-04-03', null])
    expect(describeChange(results[0]!)).toBe('3 cells turned into dates')
    const odd = run(table(['When'], ['2026-01-02'], ['later']), { op: 'dates', column: 'When', order: 'dmy' })
    expect(describeChange(odd.results[0]!)).toBe('1 cell turned into dates; 1 cell could not be read')
    expect(odd.table.columns[0].kind).toBe('text')
  })

  it('removes duplicate and empty rows', () => {
    const dupes = run(people, { op: 'dedupe', columns: [] })
    expect(dupes.table.rowCount).toBe(3)
    expect(describeChange(dupes.results[0]!)).toBe('Removed 1 row')
    expect(run(people, { op: 'dedupe', columns: ['City'] }).table.rowCount).toBe(3)
    expect(run(people, { op: 'blank', column: null }).table.rowCount).toBe(4)
    expect(run(people, { op: 'trim', column: null }, { op: 'blank', column: null }).table.rowCount).toBe(3)
    expect(run(people, { op: 'blank', column: 'Name' }).table.headerRow).toBe(1)
  })

  it('skips a step whose column is missing', () => {
    const { table: t, results } = run(people, { op: 'case', column: 'Nope', to: 'upper' }, { op: 'dedupe', columns: ['Nope'] })
    expect(results).toEqual([null, null])
    expect(t).toBe(people)
  })

  it('describes each step', () => {
    expect(cleanLabel({ op: 'replace', column: 'City', find: 'NY', with: 'New York', matchCase: true, wholeCell: true })).toBe('Replace “NY” with “New York” in City (whole cells only, matching case)')
    expect(cleanLabel({ op: 'replace', column: null, find: '$', with: '', matchCase: false, wholeCell: false })).toBe('Remove “$” from every column')
    expect(cleanLabel({ op: 'split', column: 'Name', by: ' ', parts: 2 })).toBe('Split Name at spaces into 2 columns')
    expect(cleanLabel({ op: 'dedupe', columns: ['Email', 'Date'] })).toBe('Remove rows with the same Email and Date')
  })

  it('keeps highlights, filters and sorting when the sheet changes', () => {
    const view = { ...emptyView, picks: [1, 3], rowPicks: [0], filters: [{ col: 3, kind: 'range' as const, min: 0, max: null }, { col: 1, kind: 'values' as const, values: ['london'] }], sort: { col: 3, desc: true } }
    const numbers = { ...people, columns: [...people.columns.slice(0, 3), { ...people.columns[3], kind: 'number' as const }] }
    expect(carryView(numbers, run(numbers, { op: 'split', column: 'Name', by: ' ', parts: 2 }).table, view, true)).toEqual(view)
    const swapped = { ...people, columns: [people.columns[1], people.columns[0], people.columns[2], people.columns[3]] }
    expect(carryView(numbers, swapped, view, false)).toMatchObject({ picks: [0, 3], rowPicks: [], filters: [{ col: 0, kind: 'values', values: ['london'] }], sort: { col: 3, desc: true } })
  })

  it('only trusts saved steps that look right', () => {
    expect(isCleanStep({ op: 'split', column: 'A', by: ',', parts: 3 })).toBe(true)
    expect(isCleanStep({ op: 'split', column: 'A', by: '', parts: 3 })).toBe(false)
    expect(isCleanStep({ op: 'dates', column: 'A', order: 'ymd' })).toBe(false)
    expect(isCleanStep({ op: 'explode' })).toBe(false)
  })
})

describe('clean-up in recipes', () => {
  const september = table(['Customer', 'Signed up', 'Plan'], [' acme ', '01/09/2026', 'pro'], ['Acme', '01/09/2026', 'pro'], ['Bolt', '15/09/2026', 'free'])
  const cleanup: CleanStep[] = [
    { op: 'trim', column: 'Customer' },
    { op: 'case', column: 'Customer', to: 'title' },
    { op: 'dedupe', columns: [] },
    { op: 'dates', column: 'Signed up', order: 'dmy' },
  ]
  const recipe = makeRecipe(
    cleanTable(september, cleanup).table,
    { ...emptyView, filters: [{ col: 1, kind: 'range', min: null, max: isoToSerial('2026-09-15', false) }] },
    { fields: [{ col: 0, rename: null }, { col: 1, rename: 'since' }], cleanup, style: 'keep', limit: null, format: 'json', options },
    'Clean customers',
  )

  it('cleans first, counts rows after each step, and filters the cleaned dates', () => {
    const result = runRecipe(september, recipe)
    expect(result.steps.map((s) => [s.label, s.rows, s.note])).toEqual([
      ['Trim spaces in Customer', 3, 'Changed 1 cell'],
      ['Change Customer to Title Case', 3, 'Changed 1 cell'],
      ['Remove duplicate rows', 2, 'Removed 1 row'],
      ['Turn Signed up into dates, day first', 2, '2 cells turned into dates'],
      ['Keep Signed up up to 2026-09-15', 2, undefined],
      ['Take 2 columns', 2, undefined],
    ])
    expect(json(result.output!)).toEqual([{ Customer: 'Acme', since: '2026-09-01' }, { Customer: 'Bolt', since: '2026-09-15' }])
  })

  it('repeats on next month’s file, with moved and respelled columns', () => {
    const october = table(['plan', 'CUSTOMER', 'signed_up'], ['pro', 'zed  ', '02/10/2026'], ['pro', 'zed', '02/10/2026'])
    const result = runRecipe(october, { ...recipe, filters: [] })
    expect(json(result.output!)).toEqual([{ Customer: 'Zed', since: '2026-10-02' }])
    expect(result.cleanup.map((c) => ('column' in c ? c.column : c.columns))).toEqual(['CUSTOMER', 'CUSTOMER', [], 'signed_up'])
    // The sheet gets the same table by running the steps as they ran.
    expect(json(cleanTable(october, result.cleanup).table)).toHaveLength(1)
  })

  it('asks about a missing column, and a stand-in works for clean-up too', () => {
    const renamed = table(['Client', 'Signed up'], ['a', '01/09/2026'])
    const asked = runRecipe(renamed, recipe)
    expect(asked.problems).toEqual([{ column: 'Customer', reason: 'missing' }])
    expect(asked.output).toBeNull()
    expect(json(runRecipe(renamed, recipe, [], { Customer: 0 }).output!)).toEqual([{ Customer: 'A', since: '2026-09-01' }])
  })

  it('lets clean-up steps be switched off', () => {
    const result = runRecipe(september, recipe, ['clean-2', 'clean-3', 'filter-0'])
    expect(result.rows).toHaveLength(3)
    expect(result.steps[2]).toMatchObject({ off: true, rows: 3 })
    expect(result.cleanup).toHaveLength(2)
  })

  it('loads recipes saved before clean-up existed, and drops damaged ones', () => {
    const saved = new Map<string, string>()
    Object.assign(globalThis, { localStorage: { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => saved.set(k, v) } })
    const { cleanup: _, ...old } = recipe
    saved.set('excleysis.recipes.v1', JSON.stringify([old, { ...recipe, id: 'bad', cleanup: [{ op: 'explode' }] }]))
    expect(loadRecipes().map((r) => [r.id, r.cleanup])).toEqual([[recipe.id, []]])
    expect(runRecipe(september, loadRecipes()[0]).steps[0].label).toBe('Keep Signed up up to 2026-09-15')
  })
})

function changeOne(text: string, to: 'title'): Value {
  return run(table(['A'], [text]), { op: 'case', column: 'A', to }).table.columns[0].values[0]
}
