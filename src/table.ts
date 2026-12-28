export type Value = number | string | boolean | null
export type Kind = 'text' | 'number' | 'date'

export interface Summary {
  about: string
  bars: number[]
  /** The values of a column that repeats a few short ones, most common first. Each has its own color in the sidebar and the filter menu. */
  tags?: string[]
}

/** The color of a repeated value, or undefined where the column has no colors. */
export function tagColor(column: Column, text: string): string | undefined {
  const i = column.summary.tags?.indexOf(text) ?? -1
  return i < 0 ? undefined : `var(--c${i})`
}

/** Data is stored by column, so working on one column never touches the others. */
export interface Column {
  name: string
  kind: Kind
  values: Value[]
  /** What Excel displays, kept only where it differs from the raw value. */
  text: (string | null)[] | null
  /** Excel number format, reused on export. */
  format: string | null
  width: number
  summary: Summary
}

export interface Table {
  columns: Column[]
  rowCount: number
  /** 1-based sheet row holding the headers; 0 means the sheet has none. */
  headerRow: number
  date1904: boolean
}

export type Filter =
  | { col: number; kind: 'values'; values: string[] }
  | { col: number; kind: 'range'; min: number | null; max: number | null }

export interface View {
  picks: number[]
  /** Hand-picked rows. Empty means every row that passes the filters. */
  rowPicks: number[]
  filters: Filter[]
  sort: { col: number; desc: boolean } | null
  query: string
  onlyPicks: boolean
}

export const emptyView: View = { picks: [], rowPicks: [], filters: [], sort: null, query: '', onlyPicks: false }

export const plural = (n: number, word: string) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`

export function textAt(column: Column, row: number): string {
  const v = column.values[row]
  if (v === null) return ''
  return column.text?.[row] ?? (typeof v === 'boolean' ? String(v).toUpperCase() : String(v))
}

export const isNegative = (c: Column, row: number) => typeof c.values[row] === 'number' && c.values[row] < 0

export const isPercent = (c: Column) => c.format?.includes('%') ?? false

export function formatNumber(column: Column, n: number): string {
  if (isPercent(column)) return (n * 100).toLocaleString('en-US', { maximumFractionDigits: 1 }) + '%'
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 })
}

export function compare(a: Value, b: Value): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (typeof a === 'number') return -1
  if (typeof b === 'number') return 1
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })
}

/** Row numbers that pass the search and every filter, in display order. */
export function visibleRows(table: Table, view: View): number[] {
  const tests = view.filters.map((f) => {
    const column = table.columns[f.col]
    if (f.kind === 'values') {
      const wanted = new Set(f.values)
      return (r: number) => wanted.has(textAt(column, r))
    }
    return (r: number) => {
      const v = column.values[r]
      return typeof v === 'number' && (f.min === null || v >= f.min) && (f.max === null || v <= f.max)
    }
  })
  const q = view.query.trim().toLowerCase()
  if (q) tests.push((r) => table.columns.some((c) => textAt(c, r).toLowerCase().includes(q)))

  const rows: number[] = []
  for (let r = 0; r < table.rowCount; r++) if (tests.every((t) => t(r))) rows.push(r)

  if (view.sort) {
    const { col, desc } = view.sort
    const values = table.columns[col].values
    rows.sort((a, b) => {
      // Blanks go last in both directions, as in Excel.
      if (values[a] === null || values[b] === null) return Number(values[a] === null) - Number(values[b] === null)
      return desc ? compare(values[b], values[a]) : compare(values[a], values[b])
    })
  }
  return rows
}

export function countValues(column: Column, rowCount: number): [string, number][] {
  const counts = new Map<string, number>()
  for (let r = 0; r < rowCount; r++) {
    const t = textAt(column, r)
    counts.set(t, (counts.get(t) ?? 0) + 1)
  }
  return [...counts].sort((a, b) => b[1] - a[1] || compare(a[0], b[0]))
}

const isDateFormat = (format: string) => /[ymdhs]/i.test(format.replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''))

/** A column counts as numbers or dates when at least nine in ten of its filled cells are. */
export function kindOf(values: Value[], format: string | null): Kind {
  let filled = 0
  let numbers = 0
  for (const v of values) {
    if (v !== null) filled++
    if (typeof v === 'number') numbers++
  }
  if (!numbers || numbers < filled * 0.9) return 'text'
  return format && isDateFormat(format) ? 'date' : 'number'
}

/** A width that fits the name and the first few hundred cells. */
export function measure(column: Column): number {
  let longest = column.name.length + 4
  for (let r = 0; r < Math.min(column.values.length, 300); r++) longest = Math.max(longest, textAt(column, r).length)
  return Math.min(320, Math.max(84, Math.round(longest * 7.8 + 32)))
}

const BARS = 6

export function summarise(column: Omit<Column, 'summary' | 'width'>): Summary {
  const c = column as Column
  if (column.kind === 'text') {
    const counts = countValues(c, column.values.length).filter(([t]) => t !== '')
    const filled = counts.reduce((n, [, k]) => n + k, 0)
    if (!filled) return { about: 'Empty', bars: [] }
    if (counts.length === filled && filled > 1) return { about: 'All different', bars: [] }
    const tagged = counts.length > 1 && counts.length <= 8 && counts.every(([t]) => t.length <= 24 && !t.includes('\n'))
    return {
      ...(tagged && { tags: counts.map(([t]) => t) }),
      about: counts.length === 1 ? '1 value' : `${counts.length.toLocaleString('en-US')} values`,
      bars: counts.length <= 8 ? counts.map(([, k]) => k) : [],
    }
  }
  let lo = -1
  let hi = -1
  column.values.forEach((v, r) => {
    if (typeof v !== 'number') return
    if (lo < 0 || v < (column.values[lo] as number)) lo = r
    if (hi < 0 || v > (column.values[hi] as number)) hi = r
  })
  const min = column.values[lo] as number
  const span = (column.values[hi] as number) - min
  const bars = Array<number>(BARS).fill(0)
  for (const v of column.values) {
    if (typeof v === 'number') bars[span ? Math.min(BARS - 1, Math.floor(((v - min) / span) * BARS)) : 0]++
  }
  return { about: span ? `${textAt(c, lo)} to ${textAt(c, hi)}` : textAt(c, lo), bars: span ? bars : [] }
}

/** A new standalone table holding just these columns and rows. */
export function extract(table: Table, cols: number[], rows: number[]): Table {
  const columns = cols.map((i) => {
    const c = table.columns[i]
    const values = rows.map((r) => c.values[r])
    const kind: Kind = c.kind !== 'text' && !values.some((v) => typeof v === 'number') ? 'text' : c.kind
    const part = { ...c, kind, values, text: c.text && rows.map((r) => c.text![r]) }
    return { ...part, summary: summarise(part) }
  })
  return { columns, rowCount: rows.length, headerRow: 1, date1904: table.date1904 }
}

const tsvCell = (t: string) => (/[\t\n\r"]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t)

/** One column's values, a line each and without its name. Pastes into a spreadsheet as cells. */
export const columnText = (column: Column, rows: number[]) => rows.map((r) => tsvCell(textAt(column, r))).join('\n')

/** Tab-separated text that pastes into Excel as cells. */
export function toTsv(table: Table): string {
  const lines = [table.columns.map((c) => tsvCell(c.name)).join('\t')]
  for (let r = 0; r < table.rowCount; r++) lines.push(table.columns.map((c) => tsvCell(textAt(c, r))).join('\t'))
  return lines.join('\n')
}

/** "Revenue: sum 51,368, average 2,446.1". Percentages only get an average, because adding them up means nothing. */
export function describeNumbers(table: Table, col: number, rows: number[]): string | null {
  const c = table.columns[col]
  if (c.kind !== 'number') return null
  let sum = 0
  let n = 0
  for (const r of rows) {
    const v = c.values[r]
    if (typeof v === 'number') {
      sum += v
      n++
    }
  }
  if (!n) return null
  const average = `average ${formatNumber(c, sum / n)}`
  return `${c.name}: ${isPercent(c) ? average : `sum ${formatNumber(c, sum)}, ${average}`}`
}

const epoch = (date1904: boolean) => (date1904 ? 24107 : 25569)
export const serialToIso = (n: number, date1904: boolean) => new Date((Math.floor(n) - epoch(date1904)) * 864e5).toISOString().slice(0, 10)
export const isoToSerial = (iso: string, date1904: boolean) => Date.parse(iso) / 864e5 + epoch(date1904)
