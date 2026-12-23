import { addColumns, isBlank, tidy, trimEnds, type Cleaned } from './clean'
import { findColumn } from './recipe'
import { textAt, type Column, type Table } from './table'

export interface LookupChoice {
  /** Column of the open sheet whose values are looked up. */
  key: number
  /** Column of the other sheet they are looked up in. */
  match: number
  /** Columns of the other sheet to bring over. */
  take: number[]
}

export interface Found extends Cleaned {
  matched: number
  /** Rows whose key is filled but absent from the other sheet. */
  missing: number
  /** Each different value among them, once. */
  missed: string[]
  /** Keys used here that the other sheet lists more than once. */
  repeated: number
}

const DAYS_1904 = 1462
/** What to add to a date in `from` to mean the same day in `to`. */
const dayShift = (from: Table, to: Table) => (from.date1904 === to.date1904 ? 0 : from.date1904 ? DAYS_1904 : -DAYS_1904)

/** Ignores capitals and outer spaces, and lets the text "101" match the number 101. "00101" stays different, because codes can differ only by zeros. */
function keyAt(c: Column, r: number, shift = 0): string | null {
  const v = c.values[r]
  if (v === null || isBlank(v)) return null
  if (typeof v === 'number') return String(tidy(c.kind === 'date' ? v + shift : v))
  return trimEnds(String(v)).toLowerCase()
}

export function lookUp(table: Table, source: Table, { key, match, take }: LookupChoice): Found {
  const shift = dayShift(source, table)
  const home = new Map<string, number>()
  const doubles = new Set<string>()
  for (let r = 0; r < source.rowCount; r++) {
    const k = keyAt(source.columns[match], r, shift)
    if (k === null) continue
    if (home.has(k)) doubles.add(k)
    // The first match wins, as in Excel.
    else home.set(k, r)
  }

  const asked = table.columns[key]
  const missed = new Set<string>()
  const repeated = new Set<string>()
  let matched = 0
  let missing = 0
  const from = Array.from({ length: table.rowCount }, (_, r) => {
    const k = keyAt(asked, r)
    if (k === null) return -1
    const at = home.get(k)
    if (at === undefined) {
      missing++
      missed.add(textAt(asked, r))
      return -1
    }
    matched++
    if (doubles.has(k)) repeated.add(k)
    return at
  })

  const made = take.map((i) => {
    const c = source.columns[i]
    const by = c.kind === 'date' ? shift : 0
    return {
      name: c.name,
      values: from.map((r) => {
        const v = r < 0 ? null : c.values[r]
        return typeof v === 'number' ? v + by : v
      }),
      text: c.text && from.map((r) => (r < 0 ? null : c.text![r])),
      format: c.format,
    }
  })
  const cleaned = addColumns(table, matched ? made : [], () => ({ before: '', after: '' }))
  return { ...cleaned, matched, missing, missed: [...missed], repeated: repeated.size }
}

const SAMPLE = 300
const SCAN = 20_000

/** The pair of columns that most likely describe the same thing: their values meet, the other side rarely repeats, and ideally the names agree. */
export function guessKeys(table: Table, source: Table, fixed: number | null): { key: number; match: number } {
  const shift = dayShift(source, table)
  const rows = Math.min(source.rowCount, SCAN)
  const sets = source.columns.map((c) => {
    const keys = new Set<string>()
    let filled = 0
    for (let r = 0; r < rows; r++) {
      const k = keyAt(c, r, shift)
      if (k === null) continue
      filled++
      keys.add(k)
    }
    return { keys, unique: filled ? keys.size / filled : 0 }
  })
  let best = { key: fixed ?? 0, match: 0, score: 0 }
  table.columns.forEach((c, key) => {
    if (fixed !== null && key !== fixed) return
    const asked: string[] = []
    for (let r = 0; r < Math.min(table.rowCount, SAMPLE); r++) {
      const k = keyAt(c, r)
      if (k !== null) asked.push(k)
    }
    if (!asked.length) return
    const sameName = findColumn(source, c.name)
    sets.forEach(({ keys, unique }, match) => {
      const hits = asked.filter((k) => keys.has(k)).length / asked.length
      const score = hits * unique + (hits && match === sameName ? 1 : 0)
      if (score > best.score) best = { key, match, score }
    })
  })
  return { key: best.key, match: best.match }
}
