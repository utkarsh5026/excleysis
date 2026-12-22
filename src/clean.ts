import { isoToSerial, plural, readNumber, summarise, textAt, type Column, type Kind, type Table, type Value, type View } from './table'

export type CaseTo = 'upper' | 'lower' | 'title'
/** Which number comes first in dates like 03/04/2026. Years written first are always read year, month, day. */
export type DayOrder = 'dmy' | 'mdy'

/**
 * One clean-up step. Columns are stored by name, never by position, so a recipe finds them in next month's file.
 * No step moves an existing column: a split adds its columns at the end. That keeps column positions valid through every step.
 */
export type CleanStep =
  | { op: 'trim'; column: string | null }
  | { op: 'case'; column: string; to: CaseTo }
  // An empty `find` with `wholeCell` fills empty cells.
  | { op: 'replace'; column: string | null; find: string; with: string; matchCase: boolean; wholeCell: boolean }
  // `parts` is fixed when the step is made, so every file gets the same columns. Pieces beyond it stay in the last column.
  | { op: 'split'; column: string; by: string; parts: number }
  | { op: 'dates'; column: string; order: DayOrder }
  // No columns means the whole row must match.
  | { op: 'dedupe'; columns: string[] }
  // No column means every cell in the row must be empty.
  | { op: 'blank'; column: string | null }

export interface CleanResult {
  table: Table
  /** The step as it ran, naming the columns it found in this table. */
  step: CleanStep
  /** Cells changed, or rows removed. */
  changed: number
  /** Cells that could not be read as dates. */
  unread: number
  /** Names of the columns a split added. */
  made: string[]
}

/** Gives a column's position, or null when the table has no such column. */
export type Find = (name: string) => number | null

const MAX_PARTS = 10
const quote = (s: string) => `“${s}”`

export const removesRows = (step: CleanStep) => step.op === 'dedupe' || step.op === 'blank'

export function cleanLabel(step: CleanStep): string {
  const where = (column: string | null) => column ?? 'every column'
  switch (step.op) {
    case 'trim':
      return `Trim spaces in ${where(step.column)}`
    case 'case':
      return `Change ${step.column} to ${{ upper: 'UPPER CASE', lower: 'lower case', title: 'Title Case' }[step.to]}`
    case 'replace': {
      if (step.wholeCell && !step.find) return `Fill empty cells in ${where(step.column)} with ${quote(step.with)}`
      const how = [step.wholeCell && 'whole cells only', step.matchCase && 'matching case'].filter(Boolean).join(', ')
      const what = step.with ? `Replace ${quote(step.find)} with ${quote(step.with)} in` : `Remove ${quote(step.find)} from`
      return `${what} ${where(step.column)}${how ? ` (${how})` : ''}`
    }
    case 'split':
      return `Split ${step.column} ${step.by === ' ' ? 'at spaces' : `at each ${quote(step.by)}`} into ${step.parts} columns`
    case 'dates':
      return `Turn ${step.column} into dates, ${step.order === 'dmy' ? 'day' : 'month'} first`
    case 'dedupe':
      return step.columns.length ? `Remove rows with the same ${step.columns.join(' and ')}` : 'Remove duplicate rows'
    case 'blank':
      return step.column ? `Remove rows where ${step.column} is empty` : 'Remove empty rows'
  }
}

/** What a step did, in a few words. */
export function describeChange(result: CleanResult): string {
  const { step, changed, unread, made } = result
  if (removesRows(step)) return changed ? `Removed ${plural(changed, 'row')}` : 'No rows removed'
  if (step.op === 'split') return `Added ${made.join(', ')}`
  if (step.op === 'dates') {
    const done = changed ? `${plural(changed, 'cell')} turned into dates` : 'No cells turned into dates'
    return unread ? `${done}; ${plural(unread, 'cell')} could not be read` : done
  }
  return changed ? `Changed ${plural(changed, 'cell')}` : 'Nothing to change'
}

// Saved data can be old or damaged, so a recipe only keeps steps that look right.
const isText = (x: unknown) => typeof x === 'string'
const isTextOrNull = (x: unknown) => x === null || typeof x === 'string'
export function isCleanStep(x: unknown): x is CleanStep {
  if (typeof x !== 'object' || x === null) return false
  const s = x as Record<string, unknown>
  switch (s.op) {
    case 'trim':
    case 'blank':
      return isTextOrNull(s.column)
    case 'case':
      return isText(s.column) && ['upper', 'lower', 'title'].includes(s.to as string)
    case 'replace':
      return isTextOrNull(s.column) && isText(s.find) && isText(s.with) && typeof s.matchCase === 'boolean' && typeof s.wholeCell === 'boolean'
    case 'split':
      return isText(s.column) && isText(s.by) && s.by !== '' && Number.isInteger(s.parts) && (s.parts as number) >= 2 && (s.parts as number) <= MAX_PARTS
    case 'dates':
      return isText(s.column) && (s.order === 'dmy' || s.order === 'mdy')
    case 'dedupe':
      return Array.isArray(s.columns) && s.columns.every(isText)
    default:
      return false
  }
}

function fitWidth(column: Omit<Column, 'width'>): number {
  let longest = column.name.length + 4
  for (let r = 0; r < Math.min(column.values.length, 300); r++) longest = Math.max(longest, textAt(column as Column, r).length)
  return Math.min(320, Math.max(84, Math.round(longest * 7.8 + 32)))
}

/** A column with new values. Its kind follows the values, by the same rule used when a file is read. */
function remake(old: Pick<Column, 'name' | 'kind' | 'format'> & { width?: number }, values: Value[], text: (string | null)[] | null, kind?: Kind, format = old.format): Column {
  let filled = 0
  let numbers = 0
  for (const v of values) {
    if (v === null) continue
    filled++
    if (typeof v === 'number') numbers++
  }
  const settled: Kind = numbers === 0 || numbers < filled * 0.9 ? 'text' : (kind ?? (old.kind === 'text' ? 'number' : old.kind))
  const part = { name: old.name, kind: settled, values, text: text?.some((t) => t !== null) ? text : null, format: settled === 'text' ? null : format }
  const column = { ...part, summary: summarise(part) }
  return { ...column, width: old.width ?? fitWidth(column) }
}

const withColumns = (table: Table, columns: Column[]): Table => ({ ...table, columns })

/** Changes cells one by one. Text that ends up empty becomes an empty cell; with `reread`, text that is now a plain number becomes a number. */
function mapCells(table: Table, cols: number[], fn: (v: Value) => Value, reread: boolean) {
  let changed = 0
  const columns = table.columns.map((c, i) => {
    if (!cols.includes(i)) return c
    let touched = false
    const values = c.values.map((v) => {
      let next = fn(v)
      if (typeof next === 'string') next = next === '' ? null : reread ? readNumber(next) : next
      if (next === v) return v
      touched = true
      changed++
      return next
    })
    // A cell that changed shows its new value, not what Excel showed before.
    const text = c.text && c.text.map((t, r) => (values[r] === c.values[r] ? t : null))
    return touched ? remake(c, values, text) : c
  })
  return { table: withColumns(table, columns), changed }
}

/** Only the given rows, in order. The header row stays as it was, unlike `extract`. */
function keepRows(table: Table, rows: number[]): Table {
  const columns = table.columns.map((c) => {
    const values = rows.map((r) => c.values[r])
    const kind: Kind = c.kind !== 'text' && !values.some((v) => typeof v === 'number') ? 'text' : c.kind
    const part = { ...c, kind, values, text: c.text && rows.map((r) => c.text![r]) }
    return { ...part, summary: summarise(part) }
  })
  return { ...table, columns, rowCount: rows.length }
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function changeCase(s: string, to: CaseTo): string {
  if (to === 'upper') return s.toUpperCase()
  const lower = s.toLowerCase()
  return to === 'lower' ? lower : lower.replace(/(^|[^\p{L}\p{N}'’])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase())
}

function pieces(text: string, by: string, parts: number): string[] {
  const all = by === ' ' ? text.trim().split(/\s+/) : text.split(by)
  const joiner = by === ' ' ? ' ' : by
  return all.length <= parts ? all : [...all.slice(0, parts - 1), all.slice(parts - 1).join(joiner)]
}

/** How many columns a split would make: the most pieces in any cell, from 2 to 10. */
export function splitParts(table: Table, col: number, by: string): number {
  const c = table.columns[col]
  let most = 2
  for (let r = 0; r < table.rowCount && by; r++) if (c.values[r] !== null) most = Math.max(most, pieces(textAt(c, r), by, MAX_PARTS + 1).length)
  return Math.min(MAX_PARTS, most)
}

function uniqueName(name: string, taken: Set<string>): string {
  let out = name
  for (let i = 2; taken.has(out); i++) out = `${name} (${i})`
  taken.add(out)
  return out
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const monthOf = (word: string) => {
  const w = word.toLowerCase()
  return w.length >= 3 ? MONTHS.findIndex((m) => m.startsWith(w)) + 1 : 0
}
const NUMERIC = /^(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})/
const DAY_MONTH = /^(\d{1,2})(?:st|nd|rd|th)?[ -]([A-Za-z]{3,9})\.?,?[ -](\d{4}|\d{2})/
const MONTH_DAY = /^([A-Za-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})/
const TIME = /^(?:(?:T|\s+)(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*([AaPp][Mm])?)?\s*Z?$/

const fullYear = (t: string) => (t.length === 2 ? +t + (+t < 50 ? 2000 : 1900) : +t)

/** Year, month, day and whatever text follows them. */
function dateParts(s: string, order: DayOrder): [number, number, number, string] | null {
  let match = s.match(NUMERIC)
  if (match) {
    const [found, a, b, c] = match
    const rest = s.slice(found.length)
    if (a.length === 4) return c.length <= 2 ? [+a, +b, +c, rest] : null
    if (c.length !== 4 && c.length !== 2) return null
    return order === 'dmy' ? [fullYear(c), +b, +a, rest] : [fullYear(c), +a, +b, rest]
  }
  match = s.match(DAY_MONTH)
  if (match) return [fullYear(match[3]), monthOf(match[2]), +match[1], s.slice(match[0].length)]
  match = s.match(MONTH_DAY)
  if (match) return [+match[3], monthOf(match[1]), +match[2], s.slice(match[0].length)]
  return null
}

/** Reads one date as ISO text, such as "2026-03-04" or "2026-03-04 09:30", or null if it is not a real date. */
export function readDate(text: string, order: DayOrder): string | null {
  const parts = dateParts(text.trim(), order)
  if (!parts) return null
  const [y, m, d, rest] = parts
  const date = new Date(Date.UTC(y, m - 1, d))
  if (!m || date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null
  const time = rest.match(TIME)
  if (!time) return null
  const iso = date.toISOString().slice(0, 10)
  if (time[1] === undefined) return iso
  let hour = +time[1]
  const ampm = time[4]?.toLowerCase()
  if (ampm && (hour < 1 || hour > 12)) return null
  if (ampm) hour = (hour % 12) + (ampm === 'pm' ? 12 : 0)
  if (hour > 23 || +time[2] > 59 || +(time[3] ?? 0) > 59) return null
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${iso} ${pad(hour)}:${time[2]}${time[3] ? `:${time[3]}` : ''}`
}

/** Which order the dates in a column use, or null when every date reads either way. */
export function guessOrder(table: Table, col: number): DayOrder | null {
  const c = table.columns[col]
  for (let r = 0; r < table.rowCount; r++) {
    const v = c.values[r]
    const match = typeof v === 'string' ? v.trim().match(NUMERIC) : null
    if (!match || match[1].length === 4) continue
    if (+match[1] > 12 && +match[2] <= 12) return 'dmy'
    if (+match[2] > 12 && +match[1] <= 12) return 'mdy'
  }
  return null
}

function toSerial(iso: string, date1904: boolean): number {
  const [day, time = '00:00:00'] = iso.split(' ')
  const [h, m, s = '0'] = time.split(':')
  return isoToSerial(day, date1904) + (+h * 3600 + +m * 60 + +s) / 86400
}

const everyColumn = (table: Table) => table.columns.map((_, i) => i)

/** Runs one step. Returns null, changing nothing, when a column it needs cannot be found. */
export function applyClean(table: Table, step: CleanStep, find: Find): CleanResult | null {
  const nameAt = (col: number) => table.columns[col].name
  const done = (next: Table, ran: CleanStep, changed: number, extra?: Partial<CleanResult>): CleanResult => ({ table: next, step: ran, changed, unread: 0, made: [], ...extra })

  // Steps that may cover every column.
  if (step.op === 'trim' || step.op === 'replace' || step.op === 'blank') {
    const col = step.column === null ? null : find(step.column)
    if (step.column !== null && col === null) return null
    const ran = { ...step, column: col === null ? null : nameAt(col) }
    const cols = col === null ? everyColumn(table) : [col]
    if (step.op === 'trim') {
      const tidy = (v: Value) => (typeof v === 'string' ? v.replace(/[^\S\r\n]+/g, ' ').replace(/ ?(\r?\n) ?/g, '$1').trim() : v)
      const r = mapCells(table, cols, tidy, true)
      return done(r.table, ran, r.changed)
    }
    if (step.op === 'replace') {
      const same = step.matchCase ? (a: string, b: string) => a === b : (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
      const pattern = new RegExp(escapeRegExp(step.find), step.matchCase ? 'gu' : 'giu')
      const swap = (v: Value): Value => {
        if (step.wholeCell) return (v === null && !step.find) || (typeof v === 'string' && same(v, step.find)) ? step.with : v
        return typeof v === 'string' && step.find ? v.replace(pattern, () => step.with) : v
      }
      const r = mapCells(table, cols, swap, true)
      return done(r.table, ran, r.changed)
    }
    const empty = (r: number) => cols.every((c) => textAt(table.columns[c], r) === '')
    const rows = [...Array(table.rowCount).keys()].filter((r) => !empty(r))
    return done(keepRows(table, rows), ran, table.rowCount - rows.length)
  }

  if (step.op === 'dedupe') {
    const found = step.columns.map(find).filter((c) => c !== null)
    if (step.columns.length && !found.length) return null
    const cols = found.length ? found : everyColumn(table)
    const seen = new Set<string>()
    const rows: number[] = []
    for (let r = 0; r < table.rowCount; r++) {
      const key = JSON.stringify(cols.map((c) => textAt(table.columns[c], r)))
      if (seen.has(key)) continue
      seen.add(key)
      rows.push(r)
    }
    return done(keepRows(table, rows), { ...step, columns: found.map(nameAt) }, table.rowCount - rows.length)
  }

  const col = find(step.column)
  if (col === null) return null
  const ran = { ...step, column: nameAt(col) }
  const c = table.columns[col]

  if (step.op === 'case') {
    const r = mapCells(table, [col], (v) => (typeof v === 'string' ? changeCase(v, step.to) : v), false)
    return done(r.table, ran, r.changed)
  }

  if (step.op === 'split') {
    const taken = new Set(table.columns.map((x) => x.name))
    const names = Array.from({ length: step.parts }, (_, i) => uniqueName(`${c.name} ${i + 1}`, taken))
    const cells = Array.from({ length: step.parts }, () => Array<Value>(table.rowCount).fill(null))
    for (let r = 0; r < table.rowCount; r++) {
      if (c.values[r] === null) continue
      pieces(textAt(c, r), step.by, step.parts).forEach((p, i) => {
        const t = p.trim()
        cells[i][r] = t === '' ? null : readNumber(t)
      })
    }
    const made = names.map((name, i) => remake({ name, kind: 'text', format: null }, cells[i], null, 'number'))
    return done(withColumns(table, [...table.columns, ...made]), ran, made.length, { made: names })
  }

  // Dates. Numbers already in the column are left alone, as they may be dates Excel stored.
  let changed = 0
  let unread = 0
  let timed = false
  const text = c.text ? [...c.text] : Array<string | null>(table.rowCount).fill(null)
  const values = c.values.map((v, r) => {
    if (typeof v !== 'string') return v
    const iso = readDate(v, step.order)
    if (iso === null) {
      unread++
      return v
    }
    changed++
    timed ||= iso.includes(' ')
    text[r] = iso
    return toSerial(iso, table.date1904)
  })
  if (!changed) return done(table, ran, 0, { unread })
  const column = remake(c, values, text, 'date', timed ? 'yyyy-mm-dd hh:mm' : 'yyyy-mm-dd')
  return done(withColumns(table, table.columns.map((x, i) => (i === col ? column : x))), ran, changed, { unread })
}

export interface Cleaned {
  table: Table
  /** One entry per step: what it did, or null when its column was missing. */
  results: (CleanResult | null)[]
}

/** Runs steps made on this sheet. Columns are matched by their exact names. */
export function cleanTable(source: Table, steps: CleanStep[]): Cleaned {
  let table = source
  const results = steps.map((step) => {
    const at = table
    const result = applyClean(at, step, (name) => {
      const i = at.columns.findIndex((c) => c.name === name)
      return i < 0 ? null : i
    })
    if (result) table = result.table
    return result
  })
  return { table, results }
}

/**
 * Keeps highlights, filters and sorting when clean-up changes the sheet, by matching columns by name.
 * A number or date range is dropped from a column that now holds text, since it would hide every row.
 * Rows picked by hand only stay when the same rows are still there.
 */
export function carryView(from: Table, to: Table, view: View, sameRows: boolean): View {
  const at = (col: number) => {
    const i = to.columns.findIndex((c) => c.name === from.columns[col]?.name)
    return i < 0 ? null : i
  }
  const sortCol = view.sort && at(view.sort.col)
  return {
    ...view,
    picks: view.picks.map(at).filter((c) => c !== null),
    rowPicks: sameRows ? view.rowPicks : [],
    filters: view.filters.flatMap((f) => {
      const col = at(f.col)
      return col === null || (f.kind === 'range' && to.columns[col].kind === 'text') ? [] : [{ ...f, col }]
    }),
    sort: view.sort && sortCol !== null ? { ...view.sort, col: sortCol } : null,
  }
}
