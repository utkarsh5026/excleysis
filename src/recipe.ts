import { applyClean, cleanLabel, describeChange, type CleanStep } from './clean'
import type { Format, NameStyle, Options } from './convert'
import { convert, styleName, uniqueNames } from './convert'
import { extract, plural, serialToIso, visibleRows, emptyView, type Filter, type Table, type View } from './table'

/** Columns are stored by name, never by position, because next month's file may order them differently. */
export type RecipeFilter =
  | { column: string; kind: 'values'; values: string[] }
  // `date` ranges are stored in the usual 1900 calendar, whichever calendar the file used.
  | { column: string; kind: 'range'; date: boolean; percent: boolean; min: number | null; max: number | null }

export interface Recipe {
  id: string
  name: string
  /** Clean-up runs first, so everything after it sees the cleaned table. */
  cleanup: CleanStep[]
  filters: RecipeFilter[]
  query: string
  sort: { column: string; desc: boolean } | null
  limit: number | null
  fields: { column: string; rename: string | null }[]
  style: NameStyle
  format: Format
  options: Options
}

const DAYS_1904 = 1462
const shift = (n: number | null, by: number) => (n === null ? null : n + by)

export function makeRecipe(
  table: Table,
  view: View,
  output: Pick<Recipe, 'limit' | 'style' | 'format' | 'options'> & { fields: { col: number; rename: string | null }[]; cleanup?: CleanStep[] },
  name: string,
): Recipe {
  const nameOf = (col: number) => table.columns[col].name
  return {
    ...output,
    cleanup: output.cleanup ?? [],
    id: crypto.randomUUID(),
    name,
    query: view.query.trim(),
    sort: view.sort && { column: nameOf(view.sort.col), desc: view.sort.desc },
    fields: output.fields.map((f) => ({ column: nameOf(f.col), rename: f.rename })),
    filters: view.filters.map((f): RecipeFilter => {
      const c = table.columns[f.col]
      if (f.kind === 'values') return { column: c.name, kind: 'values', values: f.values }
      const date = c.kind === 'date'
      const by = date && table.date1904 ? DAYS_1904 : 0
      return { column: c.name, kind: 'range', date, percent: c.format?.includes('%') ?? false, min: shift(f.min, by), max: shift(f.max, by) }
    }),
  }
}

/** Stand-ins chosen for columns the file lacks: another column's position, or null to leave the column out. */
export type Swaps = Record<string, number | null>

export interface Problem {
  column: string
  reason: 'missing' | 'text'
}

export interface Step {
  id: string
  label: string
  off: boolean
  /** Rows left after this step. */
  rows: number
  /** What a clean-up step changed. */
  note?: string
}

export interface Run {
  steps: Step[]
  /** While any problem is unsettled there is no output: a wrong table is worse than none. */
  problems: Problem[]
  rows: number[]
  cols: number[]
  output: Table | null
  /** The clean-up steps that ran, naming the columns they found, so the sheet can show the same table. */
  cleanup: CleanStep[]
  /** `rows`, `cols` and `view` point into the sheet after `cleanup`. */
  view: View
}

const loose = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}%]+/gu, '')

/** Exact name first; otherwise ignore case, spaces and punctuation, as long as only one column fits. */
export function findColumn(table: Table, name: string): number {
  const exact = table.columns.findIndex((c) => c.name === name)
  if (exact >= 0) return exact
  const close = table.columns.flatMap((c, i) => (loose(name) && loose(c.name) === loose(name) ? [i] : []))
  return close.length === 1 ? close[0] : -1
}

function filterLabel(f: RecipeFilter): string {
  if (f.kind === 'values') {
    const list = f.values.map((v) => v || 'blank')
    return `Keep ${f.column}: ${list.length > 3 ? `${list.slice(0, 3).join(', ')} and ${list.length - 3} more` : list.join(', ')}`
  }
  const show = (n: number) => (f.date ? serialToIso(n, false) : f.percent ? `${+(n * 100).toPrecision(12)}%` : n.toLocaleString('en-US'))
  if (f.min === null) return `Keep ${f.column} up to ${show(f.max!)}`
  return f.max === null ? `Keep ${f.column} from ${show(f.min)}` : `Keep ${f.column} ${show(f.min)} to ${show(f.max)}`
}

export function runRecipe(source: Table, recipe: Recipe, off: string[] = [], swaps: Swaps = {}): Run {
  // Clean-up never moves a column, only adds some at the end, so a stand-in's position holds at every step.
  let table = source
  const problems = new Map<string, Problem>()
  const find = (column: string, needsNumbers = false): number | null => {
    const swapped = Object.hasOwn(swaps, column)
    const col = swapped ? swaps[column] : findColumn(table, column)
    if (col === null) return null
    const reason = col < 0 ? 'missing' : needsNumbers && table.columns[col].kind === 'text' ? 'text' : null
    if (!reason) return col
    problems.set(column, { column, reason })
    return null
  }

  const steps: Step[] = []
  const view: View = { ...emptyView, filters: [] }
  let rows = visibleRows(table, view)
  const step = (id: string, label: string, apply: () => string | void) => {
    const skipped = off.includes(id)
    const note = skipped ? undefined : apply()
    steps.push({ id, label, off: skipped, rows: rows.length, ...(note ? { note } : {}) })
  }
  // Each filter only has to look at the rows the step before it kept.
  const narrow = (patch: Partial<View>) => {
    const pass = new Set(visibleRows(table, { ...emptyView, ...patch }))
    rows = rows.filter((r) => pass.has(r))
  }

  const cleanup: CleanStep[] = []
  recipe.cleanup.forEach((c, i) =>
    step(`clean-${i}`, cleanLabel(c), () => {
      const result = applyClean(table, c, (column) => find(column))
      if (!result) return
      table = result.table
      rows = visibleRows(table, emptyView)
      cleanup.push(result.step)
      return describeChange(result)
    }),
  )

  recipe.filters.forEach((f, i) =>
    step(`filter-${i}`, filterLabel(f), () => {
      const col = find(f.column, f.kind === 'range')
      if (col === null) return
      const by = f.kind === 'range' && f.date && table.date1904 ? -DAYS_1904 : 0
      const filter: Filter = f.kind === 'values' ? { col, kind: 'values', values: f.values } : { col, kind: 'range', min: shift(f.min, by), max: shift(f.max, by) }
      view.filters = [...view.filters, filter]
      narrow({ filters: [filter] })
    }),
  )
  if (recipe.query) {
    step('query', `Keep rows containing “${recipe.query}”`, () => {
      view.query = recipe.query
      narrow({ query: recipe.query })
    })
  }
  if (recipe.sort) {
    const { column, desc } = recipe.sort
    step('sort', `Sort by ${column}, ${desc ? 'highest' : 'lowest'} first`, () => {
      const col = find(column)
      if (col === null) return
      view.sort = { col, desc }
      rows = visibleRows(table, view)
    })
  }
  if (recipe.limit !== null) {
    const { limit } = recipe
    step('limit', `Take the first ${plural(limit, 'row')}`, () => {
      rows = rows.slice(0, limit)
      view.rowPicks = rows
    })
  }

  let fields = table.columns.map((c, col) => ({ col, name: styleName(c.name, recipe.style) }))
  step('fields', `Take ${plural(recipe.fields.length, 'column')}`, () => {
    // The saved name is kept even when another column stands in, so whatever reads the output keeps working.
    fields = recipe.fields.flatMap((f) => {
      const col = find(f.column)
      return col === null ? [] : [{ col, name: f.rename?.trim() || styleName(f.column, recipe.style) }]
    })
  })

  const cols = fields.map((f) => f.col)
  const names = uniqueNames(fields.map((f) => f.name))
  let output: Table | null = null
  if (!problems.size && cols.length && rows.length) {
    const part = extract(table, cols, rows)
    output = { ...part, columns: part.columns.map((c, i) => ({ ...c, name: names[i] })) }
  }
  return { steps, problems: [...problems.values()], rows, cols, output, cleanup, view: { ...view, picks: [...new Set(cols)], onlyPicks: true } }
}

const PREVIEW_ROWS = 20

/** The first rows of the result as text. Excel files have no text form, so they are shown as a plain table. */
export function previewText(table: Table, format: Format, options: Options): string {
  const count = Math.min(PREVIEW_ROWS, table.rowCount)
  const top: Table = { ...table, rowCount: count, columns: table.columns.map((c) => ({ ...c, values: c.values.slice(0, count) })) }
  return format === 'excel' ? convert(top, 'markdown', { ...options, values: 'shown' }) : convert(top, format, options)
}
