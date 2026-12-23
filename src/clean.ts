import { isoDate } from './convert'
import { extract, isoToSerial, isPercent, kindOf, measure, plural, serialToIso, summarise, textAt, type Column, type Table, type Value, type View } from './table'

export type Op =
  | { kind: 'trim' }
  | { kind: 'squeeze' }
  | { kind: 'case'; to: 'upper' | 'lower' | 'title' }
  | { kind: 'replace'; find: string; with: string; whole: boolean; matchCase: boolean }
  | { kind: 'number'; decimal: '.' | ',' }
  | { kind: 'date'; order: 'dmy' | 'mdy' }
  | { kind: 'text' }
  | { kind: 'round'; digits: number }
  | { kind: 'blank'; words: string }
  | { kind: 'fill'; value: string }
  | { kind: 'down' }
  | { kind: 'split'; by: string }
  | { kind: 'join'; by: string }
  | { kind: 'dropBlank' }
  | { kind: 'dedupe' }
  /** Several columns are combined left to right. With one column, `by` is the other number. */
  | { kind: 'calc'; sign: Sign; by: number | null; flip: boolean }
  | { kind: 'part'; take: 'first' | 'last' | 'before' | 'after'; count: number; mark: string }
  | { kind: 'datePart'; part: 'year' | 'quarter' | 'month' | 'day' | 'weekday' }
  | { kind: 'along'; as: 'running' | 'share' | 'rank' }
  | { kind: 'when'; test: Test; value: string; yes: string; no: string }

export type Sign = '+' | '-' | '*' | '/' | 'average'
export type Test = 'more' | 'less' | 'is' | 'contains' | 'blank'

export interface CleanStep {
  /** Column names, or null for every column the file has. */
  columns: string[] | null
  op: Op
}

export interface Cleaned {
  table: Table
  /** Cells rewritten, rows removed or columns added, depending on the operation. */
  changed: number
  unit: 'cell' | 'row' | 'column'
  /** Filled cells that could not be read as a number or date, and so were not touched. */
  left: number
  examples: { before: string; after: string }[]
  /** Old row numbers that survive, or null when no row was removed. */
  kept: number[] | null
}

const EXAMPLES = 50
const MAX_PIECES = 10

// \s already covers the non-breaking spaces web pages leave behind, but not the zero-width one.
export const trimEnds = (t: string) => t.replace(/^[\s\u200b]+|[\s\u200b]+$/g, '')
export const isBlank = (v: Value) => v === null || (typeof v === 'string' && trimEnds(v) === '')

function toCase(t: string, to: 'upper' | 'lower' | 'title'): string {
  if (to === 'upper') return t.toUpperCase()
  const lower = t.toLowerCase()
  return to === 'lower' ? lower : lower.replace(/(^|[^\p{L}\p{M}\p{N}'’])(\p{L})/gu, (_, gap: string, letter: string) => gap + letter.toUpperCase())
}

/** Reads "$1,200.50", "(300)", "25%" and "1,23,456". Anything doubtful gives null. */
export function parseNumber(raw: string, decimal: '.' | ','): { n: number; percent: boolean } | null {
  let t = trimEnds(raw)
  const brackets = /^\((.*)\)$/.exec(t)
  if (brackets) t = brackets[1]
  t = t.replace(/\p{Sc}|USD|EUR|GBP|INR|JPY|CNY|CAD|AUD|CHF|Rs\.?/giu, '').trim()
  const percent = t.endsWith('%')
  if (percent) t = t.slice(0, -1).trim()
  const minus = /^[-−]/.test(t)
  t = t.replace(/^[-+−]\s*/, '')
  const [whole, fraction, ...extra] = t.split(decimal)
  if (extra.length || (fraction !== undefined && !/^\d+$/.test(fraction)) || (minus && brackets)) return null
  const gap = decimal === '.' ? ',' : '\\.'
  const grouped = new RegExp(`^\\d{1,3}(?:[${gap}\\s'’]\\d{2,3})*[${gap}\\s'’]\\d{3}$`)
  if (!/^\d+$/.test(whole) && !grouped.test(whole) && !(whole === '' && fraction)) return null
  const digits = whole.replace(/\D/g, '').replace(/^0+/, '')
  // Longer numbers are ids, and would lose their last digits.
  if (digits.length > 15) return null
  const n = Number(`${digits || 0}.${fraction ?? 0}${percent ? 'e-2' : ''}`)
  return { n: (minus || brackets) && n ? -n : n, percent }
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const YEAR = '(\\d{4}|\\d{2})'
const DAY = '(\\d{1,2})(?:st|nd|rd|th)?'

/** Reads a written date into the sheet's day count. Year-first dates and month names are never ambiguous; `order` settles the rest. */
export function parseDate(raw: string, order: 'dmy' | 'mdy', date1904: boolean): number | null {
  const tidy = trimEnds(raw).replace(/\s+/g, ' ').replace(/^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,? /i, '')
  const parts = /^(.*?)(?:(?:T|,? )(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?: ?([ap])m)?Z?)?$/i.exec(tidy)
  if (!parts) return null
  const [, day, h, min = '0', sec = '0', half] = parts

  let ymd: (string | number)[] | null = null
  let m: RegExpExecArray | null
  const month = (word: string) => MONTHS.findIndex((name) => name.startsWith(word.toLowerCase())) + 1
  if ((m = /^(\d{4})([-/.]?)(\d{1,2})\2(\d{1,2})$/.exec(day)) && (m[2] || day.length === 8)) ymd = [m[1], m[3], m[4]]
  else if ((m = new RegExp(`^(\\d{1,2})[-/. ](\\d{1,2})[-/. ]${YEAR}$`).exec(day))) ymd = order === 'dmy' ? [m[3], m[2], m[1]] : [m[3], m[1], m[2]]
  else if ((m = new RegExp(`^${DAY}[-/ ]?([a-z]{3,9})\\.?[-/, ]{0,2}${YEAR}$`, 'i').exec(day))) ymd = [m[3], month(m[2]), m[1]]
  else if ((m = new RegExp(`^([a-z]{3,9})\\.? ${DAY},? ${YEAR}$`, 'i').exec(day))) ymd = [m[3], month(m[1]), m[2]]
  if (!ymd) return null

  const [y, mo, d] = ymd.map(Number)
  // Two-digit years follow Excel: 29 is 2029, 30 is 1930.
  const year = String(ymd[0]).length > 2 ? y : y < 30 ? 2000 + y : 1900 + y
  const date = new Date(Date.UTC(year, mo - 1, d))
  if (date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null
  let hour = Number(h ?? 0)
  if (half) {
    if (hour < 1 || hour > 12) return null
    hour = (hour % 12) + (half.toLowerCase() === 'p' ? 12 : 0)
  }
  if (hour > 23 || Number(min) > 59 || Number(sec) > 59) return null
  const serial = isoToSerial(date.toISOString().slice(0, 10), date1904)
  // Excel cannot hold older dates, and miscounts its first two months.
  return serial < 367 ? null : serial + (hour * 3600 + Number(min) * 60 + Number(sec)) / 86400
}

/** A day count, or a date typed as 20251209. Small numbers are more likely to be amounts or years. */
function numberToDate(n: number, date1904: boolean): number | null {
  if (Number.isInteger(n) && n >= 19010101 && n <= 21001231) return parseDate(String(n), 'dmy', date1904)
  return n >= 10_000 && n < 2_958_466 ? n : null
}

/** The order that reads the most cells; when both read the same, whatever this device uses. */
export function guessOrder(table: Table, cols: number[], locale: string): 'dmy' | 'mdy' {
  const score = { dmy: 0, mdy: 0 }
  for (const c of cols) {
    for (const v of table.columns[c].values.slice(0, 5000)) {
      if (typeof v !== 'string') continue
      for (const order of ['dmy', 'mdy'] as const) if (parseDate(v, order, table.date1904) !== null) score[order]++
    }
  }
  if (score.dmy === score.mdy) return locale === 'en-US' ? 'mdy' : 'dmy'
  return score.dmy > score.mdy ? 'dmy' : 'mdy'
}

function roundTo(n: number, digits: number): number {
  const size = Math.abs(n)
  // Shifting the decimal point as text avoids 1.005 rounding down.
  const moved = Number(`${size}e${digits}`)
  const out = Number.isNaN(moved) ? Number(size.toFixed(digits)) : Number(`${Math.round(moved)}e-${digits}`)
  return Number.isNaN(out) ? n : Math.sign(n) * out + 0
}

export const percentText = (n: number) => `${+(n * 100).toPrecision(12)}%`

/** Puts a new number inside the old display text, so "$1,200.50" becomes "$1,201", or "$1,201.00" when keeping its decimals. */
export function redraw(shown: string | null, n: number, keepDecimals = false): string | null {
  if (shown === null || n === 0 || /\de/i.test(shown)) return null
  return shown.replace(/\d[\d,]*(\.\d+)?/, (old, decimals?: string) =>
    Math.abs(n).toLocaleString('en-US', { useGrouping: old.includes(','), minimumFractionDigits: keepDecimals ? Math.min(10, (decimals?.length ?? 1) - 1) : 0, maximumFractionDigits: 10 }),
  )
}

type Cells = Pick<Column, 'values' | 'text' | 'format'> & { left?: number }

const onStrings = (c: Column, change: (t: string) => string): Cells => ({ ...c, values: c.values.map((v) => (typeof v === 'string' ? change(v) || null : v)) })

function cellsAfter(table: Table, c: Column, op: Op): Cells {
  const { date1904 } = table
  switch (op.kind) {
    case 'trim':
      return onStrings(c, trimEnds)
    case 'squeeze':
      return onStrings(c, (t) => t.replaceAll('\u200b', '').replace(/\s+/g, ' ').trim())
    case 'case':
      return onStrings(c, (t) => toCase(t, op.to))
    case 'replace': {
      if (!op.find) return c
      const literal = op.find.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
      const pattern = new RegExp(op.whole ? `^(?:${literal})$` : literal, op.matchCase ? 'gu' : 'giu')
      return onStrings(c, (t) => t.replace(pattern, () => op.with))
    }
    case 'blank': {
      const words = new Set(op.words.split(',').map((w) => w.trim().toLowerCase()))
      return onStrings(c, (t) => (isBlank(t) || words.has(trimEnds(t).toLowerCase()) ? '' : t))
    }
    case 'text':
      return { values: c.values.map((v, r) => (v === null ? null : textAt(c, r))), text: null, format: null }
    case 'number': {
      if (c.kind === 'date') return c
      let left = 0
      const read = c.values.map((v) => {
        const got = typeof v === 'string' && !isBlank(v) ? parseNumber(v, op.decimal) : null
        if (!got && typeof v !== 'number' && !isBlank(v)) left++
        return got
      })
      if (!read.some((x) => x)) return { ...c, left }
      const percent = isPercent(c) || c.values.every((v, r) => typeof v !== 'number' && (!read[r] || read[r].percent))
      return {
        values: c.values.map((v, r) => read[r]?.n ?? v),
        text: c.values.map((_, r) => (read[r] ? (percent ? percentText(read[r].n) : null) : (c.text?.[r] ?? null))),
        format: c.kind === 'number' ? c.format : percent ? '0.##%' : null,
        left,
      }
    }
    case 'date': {
      let left = 0
      const read = c.values.map((v) => {
        const got = typeof v === 'string' ? parseDate(v, op.order, date1904) : typeof v !== 'number' ? null : c.kind === 'date' ? v : numberToDate(v, date1904)
        if (got === null && !isBlank(v)) left++
        return got
      })
      if (!read.some((n) => n !== null)) return { ...c, left }
      return {
        values: c.values.map((v, r) => read[r] ?? v),
        text: read.map((n, r) => (n === null || n < 0 ? (c.text?.[r] ?? null) : isoDate(n, date1904).replace('T', ' '))),
        format: read.some((n) => n !== null && n % 1) ? 'yyyy-mm-dd hh:mm:ss' : 'yyyy-mm-dd',
        left,
      }
    }
    case 'round': {
      if (c.kind !== 'number') return c
      const percent = isPercent(c)
      const values = c.values.map((v) => (typeof v === 'number' ? roundTo(v, op.digits + (percent ? 2 : 0)) : v))
      const text = c.text && c.text.map((t, r) => (values[r] === c.values[r] ? t : percent ? percentText(values[r] as number) : redraw(t, values[r] as number)))
      return { values, text, format: c.format }
    }
    case 'fill': {
      if (!op.value) return c
      // "0" in a number column has to be a real zero, or it would be left out of sums.
      const n = c.kind === 'number' ? parseNumber(op.value, '.')?.n : c.kind === 'date' ? parseDate(op.value, 'dmy', date1904) : null
      const shown = n == null ? null : c.kind === 'date' ? isoDate(n, date1904).replace('T', ' ') : isPercent(c) ? percentText(n) : null
      return { values: c.values.map((v) => (isBlank(v) ? (n ?? op.value) : v)), text: c.values.map((v, r) => (isBlank(v) ? shown : (c.text?.[r] ?? null))), format: c.format }
    }
    case 'down': {
      let from = -1
      const source = c.values.map((v, r) => (isBlank(v) ? from : (from = r)))
      return { values: source.map((s, r) => (s < 0 ? c.values[r] : c.values[s])), text: c.text && source.map((s) => (s < 0 ? null : c.text![s])), format: c.format }
    }
    default:
      return c
  }
}

export function build(name: string, cells: Cells): Column {
  const { values, text, format } = cells
  const part = { name, values, text: text?.some((t) => t !== null) ? text : null, format, kind: kindOf(values, format) }
  const column: Column = { ...part, summary: summarise(part), width: 0 }
  return { ...column, width: measure(column) }
}

function editCells(table: Table, cols: number[], op: Op): Cleaned {
  const columns = [...table.columns]
  const examples = new Map<string, string>()
  let changed = 0
  let left = 0
  for (const i of cols) {
    const old = columns[i]
    const cells = cellsAfter(table, old, op)
    left += cells.left ?? 0
    if (cells === old) continue
    const next = { ...old, ...cells }
    let here = 0
    for (let r = 0; r < table.rowCount; r++) {
      const before = textAt(old, r)
      const after = textAt(next, r)
      if (old.values[r] === next.values[r] && before === after) continue
      here++
      if (examples.size < EXAMPLES && !examples.has(before)) examples.set(before, after)
    }
    if (here) columns[i] = build(old.name, cells)
    changed += here
  }
  return { table: changed ? { ...table, columns } : table, changed, unit: 'cell', left, examples: [...examples].map(([before, after]) => ({ before, after })), kept: null }
}

/** New columns go at the end, so the position of every existing column stays true. */
export function addColumns(table: Table, made: ({ name: string; values: Value[] } & Partial<Cells>)[], example: (row: number) => { before: string; after: string }): Cleaned {
  const names = new Set(table.columns.map((c) => c.name))
  const added = made.map(({ name, values, text = null, format = null }) => {
    let free = name
    for (let i = 2; names.has(free); i++) free = `${name} (${i})`
    names.add(free)
    return build(free, { values, text, format })
  })
  const examples = added.length ? Array.from({ length: Math.min(EXAMPLES, table.rowCount) }, (_, r) => example(r)) : []
  return { table: added.length ? { ...table, columns: [...table.columns, ...added] } : table, changed: added.length, unit: 'column', left: 0, examples, kept: null }
}

function split(table: Table, col: number, by: string): Cleaned {
  const c = table.columns[col]
  const pieces = c.values.map((_, r) => {
    const t = trimEnds(textAt(c, r))
    const all = !by ? [t] : by === ' ' ? t.split(/\s+/) : t.split(by)
    // Past the limit the last piece holds the rest, so nothing is lost.
    const kept = all.length > MAX_PIECES ? [...all.slice(0, MAX_PIECES - 1), all.slice(MAX_PIECES - 1).join(by)] : all
    return kept.map(trimEnds)
  })
  const most = pieces.reduce((n, p) => Math.max(n, p.length), 0)
  const made = most < 2 ? [] : Array.from({ length: most }, (_, i) => ({ name: `${c.name} ${i + 1}`, values: pieces.map((p) => p[i] || null) }))
  return addColumns(table, made, (r) => ({ before: textAt(c, r), after: pieces[r].join('  |  ') }))
}

function join(table: Table, cols: number[], by: string): Cleaned {
  const parts = (r: number) => cols.map((i) => trimEnds(textAt(table.columns[i], r))).filter(Boolean)
  const values = Array.from({ length: table.rowCount }, (_, r) => parts(r).join(by) || null)
  const name = cols.length > 3 ? 'Combined' : cols.map((i) => table.columns[i].name).join(' + ')
  return addColumns(table, cols.length < 2 ? [] : [{ name, values }], (r) => ({ before: parts(r).join('  |  '), after: values[r] ?? '' }))
}

function dropRows(table: Table, cols: number[], op: Op): Cleaned {
  const chosen = cols.map((i) => table.columns[i])
  const seen = new Set<string>()
  const kept: number[] = []
  const examples: Cleaned['examples'] = []
  for (let r = 0; r < table.rowCount; r++) {
    let drop: boolean
    if (op.kind === 'dropBlank') drop = chosen.some((c) => isBlank(c.values[r]))
    else {
      const key = JSON.stringify(chosen.map((c) => c.values[r]))
      // Rows with nothing to compare are not copies of each other.
      drop = seen.has(key) && !chosen.every((c) => isBlank(c.values[r]))
      seen.add(key)
    }
    if (!drop) kept.push(r)
    else if (examples.length < EXAMPLES) examples.push({ before: `Row ${r + 1}: ${chosen.map((c) => textAt(c, r) || 'blank').join(', ')}`, after: 'Removed' })
  }
  const changed = table.rowCount - kept.length
  if (!changed) return { table, changed, unit: 'row', left: 0, examples, kept: null }
  const rest = extract(table, table.columns.map((_, i) => i), kept)
  return { table: { ...rest, headerRow: table.headerRow }, changed, unit: 'row', left: 0, examples, kept }
}

const SIGNS: Record<Sign, string> = { '+': '+', '-': '−', '*': '×', '/': '÷', average: 'average' }

function calculate(table: Table, cols: number[], op: Extract<Op, { kind: 'calc' }>): Cleaned {
  const used = op.flip ? [...cols].reverse() : cols
  const chosen = used.map((i) => table.columns[i])
  const { sign, by } = op
  const count = chosen.length + (by === null ? 0 : 1)
  if (count < 2) return addColumns(table, [], () => ({ before: '', after: '' }))
  const work = (r: number): number | null => {
    const cells: Value[] = chosen.map((c) => c.values[r])
    if (by !== null) cells[op.flip ? 'unshift' : 'push'](by)
    const numbers = cells.filter((v) => typeof v === 'number')
    // A blank adds nothing to a total, but leaves no answer for the other sums.
    const skips = by === null && (sign === '+' || sign === 'average')
    if (!numbers.length || (!skips && numbers.length < cells.length)) return null
    const total = numbers.reduce((a, b) => (sign === '-' ? a - b : sign === '*' ? a * b : sign === '/' ? a / b : a + b))
    const n = sign === 'average' ? total / numbers.length : total
    return Number.isFinite(n) ? tidy(n) : null
  }
  const values = Array.from({ length: table.rowCount }, (_, r) => work(r))
  // A date plus or minus some days is another date; one date minus another is a number of days.
  const isDate = (sign === '+' || sign === '-') && !(op.flip && by !== null) && chosen[0].kind === 'date' && chosen.slice(1).every((c) => c.kind !== 'date')
  const fraction = values.some((n) => n !== null && n % 1)
  const look = isDate ? { text: values.map((n) => (n === null || n < 0 ? null : isoDate(n, table.date1904).replace('T', ' '))), format: fraction ? 'yyyy-mm-dd hh:mm:ss' : 'yyyy-mm-dd' } : {}
  const names = chosen.map((c) => c.name)
  if (by !== null) names[op.flip ? 'unshift' : 'push'](String(by))
  const name = sign === 'average' ? `Average of ${names.length > 3 ? `${names.length} columns` : names.join(', ')}` : names.length > 3 ? 'Total' : names.join(` ${SIGNS[sign]} `)
  const made = values.some((n) => n !== null) ? [{ name, values, ...look }] : []
  return addColumns(table, made, (r) => ({ before: chosen.map((c) => textAt(c, r) || 'blank').join('  |  '), after: look.text?.[r] ?? String(values[r] ?? '') }))
}

/** Drops floating point dust, so 0.1 + 0.2 is 0.3. */
export const tidy = (n: number) => +n.toPrecision(15)

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

function derived(table: Table, c: Column, op: Op): ({ name: string; values: Value[] } & Partial<Cells>) | null {
  switch (op.kind) {
    case 'part': {
      const cut = (t: string) => {
        const letters = [...t]
        if (op.take === 'first') return letters.slice(0, op.count).join('')
        if (op.take === 'last') return letters.slice(Math.max(0, letters.length - op.count)).join('')
        const at = op.mark ? t.indexOf(op.mark) : -1
        return at < 0 ? '' : op.take === 'before' ? t.slice(0, at) : t.slice(at + op.mark.length)
      }
      return { name: `${c.name} (${op.take === 'first' || op.take === 'last' ? `${op.take} ${op.count}` : `${op.take} ${op.mark}`})`, values: c.values.map((_, r) => trimEnds(cut(trimEnds(textAt(c, r)))) || null) }
    }
    case 'datePart': {
      if (c.kind !== 'date') return null
      const values = c.values.map((v) => {
        if (typeof v !== 'number' || v < 1) return null
        const day = serialToIso(v, table.date1904)
        const month = Number(day.slice(5, 7))
        if (op.part === 'year') return Number(day.slice(0, 4))
        // Year first, so that sorting and grouping keep time order.
        if (op.part === 'quarter') return `${day.slice(0, 4)} Q${Math.ceil(month / 3)}`
        if (op.part === 'month') return day.slice(0, 7)
        return op.part === 'day' ? Number(day.slice(8)) : WEEKDAYS[new Date(day).getUTCDay()]
      })
      return { name: `${c.name} ${op.part}`, values }
    }
    case 'along': {
      if (c.kind !== 'number') return null
      const numbers = c.values.filter((v) => typeof v === 'number')
      if (op.as === 'running') {
        let sum = 0
        return { name: `${c.name} running total`, values: c.values.map((v) => (typeof v === 'number' ? (sum = tidy(sum + v)) : null)) }
      }
      if (op.as === 'share') {
        const total = numbers.reduce((a, b) => a + b, 0)
        if (!total) return null
        const values = c.values.map((v) => (typeof v === 'number' ? tidy(v / total) : null))
        return { name: `${c.name} share`, values, text: values.map((n) => (n === null ? null : `${+(n * 100).toFixed(2)}%`)), format: '0.00%' }
      }
      const place = new Map<number, number>()
      numbers.sort((a, b) => b - a).forEach((n, i) => place.has(n) || place.set(n, i + 1))
      return { name: `${c.name} rank`, values: c.values.map((v) => (typeof v === 'number' ? place.get(v)! : null)) }
    }
    case 'when': {
      const wanted = trimEnds(op.value).toLowerCase()
      const limit = c.kind === 'date' ? parseDate(op.value, 'dmy', table.date1904) : (parseNumber(op.value, '.')?.n ?? null)
      if (op.test !== 'blank' && (!wanted || (op.test !== 'is' && op.test !== 'contains' && limit === null))) return null
      const passes = (v: Value, r: number) => {
        if (op.test === 'blank') return isBlank(v)
        const shown = trimEnds(textAt(c, r)).toLowerCase()
        if (op.test === 'contains') return shown.includes(wanted)
        if (op.test === 'is') return shown === wanted || (typeof v === 'number' && v === limit)
        return typeof v === 'number' && (op.test === 'more' ? v > limit! : v < limit!)
      }
      return { name: `${c.name} check`, values: c.values.map((v, r) => (passes(v, r) ? op.yes : op.no) || null) }
    }
    default:
      return null
  }
}

function derive(table: Table, cols: number[], op: Op): Cleaned {
  const made = cols.flatMap((i) => {
    const column = derived(table, table.columns[i], op)
    return column?.values.some((v) => v !== null) ? [{ from: table.columns[i], column }] : []
  })
  return addColumns(table, made.map((m) => m.column), (r) => ({
    before: made.map((m) => textAt(m.from, r) || 'blank').join('  |  '),
    after: made.map((m) => m.column.text?.[r] ?? String(m.column.values[r] ?? 'blank')).join('  |  '),
  }))
}

/** Works on whole columns, whatever is filtered. Never alters the table it is given. */
export function applyOp(table: Table, cols: number[], op: Op): Cleaned {
  if (!cols.length) return { table, changed: 0, unit: 'cell', left: 0, examples: [], kept: null }
  if (op.kind === 'split') return split(table, cols[0], op.by)
  if (op.kind === 'join') return join(table, cols, op.by)
  if (op.kind === 'dropBlank' || op.kind === 'dedupe') return dropRows(table, cols, op)
  if (op.kind === 'calc') return calculate(table, cols, op)
  if (op.kind === 'part' || op.kind === 'datePart' || op.kind === 'along' || op.kind === 'when') return derive(table, cols, op)
  return editCells(table, cols, op)
}

/** Keeps filters and hand-picked rows pointing at the same data once the cells or row numbers have changed. */
export function carryView(view: View, before: Table, { table, kept }: Pick<Cleaned, 'table' | 'kept'>): View {
  if (kept) {
    const moved = new Map(kept.map((old, now) => [old, now]))
    return { ...view, rowPicks: view.rowPicks.flatMap((r) => moved.get(r) ?? []) }
  }
  const filters = view.filters.flatMap((f) => {
    const old = before.columns[f.col]
    const now = table.columns[f.col]
    if (old === now) return [f]
    if (f.kind === 'range') return now.kind === 'text' ? [] : [f]
    const wanted = new Set(f.values)
    const values = new Set<string>()
    for (let r = 0; r < before.rowCount; r++) if (wanted.has(textAt(old, r))) values.add(textAt(now, r))
    return values.size ? [{ ...f, values: [...values] }] : []
  })
  return { ...view, filters }
}

const CASES = { upper: 'Make upper case', lower: 'Make lower case', title: 'Capitalize Each Word' }
const quote = (t: string) => `“${t}”`

export function opLabel(op: Op): string {
  switch (op.kind) {
    case 'trim':
      return 'Trim ends'
    case 'squeeze':
      return 'Tidy all spaces'
    case 'case':
      return CASES[op.to]
    case 'replace':
      return `Replace ${quote(op.find)} with ${op.with ? quote(op.with) : 'nothing'}`
    case 'number':
      return 'Turn into numbers'
    case 'date':
      return 'Turn into dates'
    case 'text':
      return 'Turn into text'
    case 'round':
      return `Round to ${plural(op.digits, 'decimal')}`
    case 'blank':
      return 'Empty the placeholders'
    case 'fill':
      return `Fill blanks with ${quote(op.value)}`
    case 'down':
      return 'Fill blanks from above'
    case 'split':
      return `Split at ${op.by === ' ' ? 'spaces' : quote(op.by)}`
    case 'join':
      return 'Combine columns'
    case 'dropBlank':
      return 'Remove rows with blanks'
    case 'dedupe':
      return 'Remove duplicate rows'
    case 'calc':
      return op.by === null ? `Calculate ${SIGNS[op.sign]}` : op.flip ? `Calculate ${op.by} ${SIGNS[op.sign]} column` : `Calculate ${SIGNS[op.sign]} ${op.by}`
    case 'part':
      return op.take === 'first' || op.take === 'last' ? `Take the ${op.take} ${plural(op.count, 'character')}` : `Take the text ${op.take} ${quote(op.mark)}`
    case 'datePart':
      return `Take the ${op.part}`
    case 'along':
      return { running: 'Running total', share: 'Share of total', rank: 'Rank' }[op.as]
    case 'when':
      return `Label rows by ${op.test === 'blank' ? 'blank cells' : `${{ more: 'more than', less: 'less than', is: 'equal to', contains: 'containing' }[op.test]} ${quote(op.value)}`}`
  }
}

export function stepLabel({ columns, op }: CleanStep): string {
  if (!columns) return `${opLabel(op)}, all columns`
  return `${opLabel(op)}: ${columns.length > 3 ? `${columns.slice(0, 3).join(', ')} and ${columns.length - 3} more` : columns.join(', ')}`
}

const isText = (x: unknown) => typeof x === 'string'
const VALID: Record<Op['kind'], (o: Record<string, unknown>) => boolean> = {
  trim: () => true,
  squeeze: () => true,
  case: (o) => ['upper', 'lower', 'title'].includes(o.to as string),
  replace: (o) => isText(o.find) && isText(o.with) && typeof o.whole === 'boolean' && typeof o.matchCase === 'boolean',
  number: (o) => o.decimal === '.' || o.decimal === ',',
  date: (o) => o.order === 'dmy' || o.order === 'mdy',
  text: () => true,
  round: (o) => Number.isInteger(o.digits) && Number(o.digits) >= 0 && Number(o.digits) <= 10,
  blank: (o) => isText(o.words),
  fill: (o) => isText(o.value),
  down: () => true,
  split: (o) => isText(o.by),
  join: (o) => isText(o.by),
  dropBlank: () => true,
  dedupe: () => true,
  calc: (o) => Object.hasOwn(SIGNS, String(o.sign)) && (o.by === null || Number.isFinite(o.by)) && typeof o.flip === 'boolean',
  part: (o) => ['first', 'last', 'before', 'after'].includes(o.take as string) && Number.isInteger(o.count) && Number(o.count) > 0 && isText(o.mark),
  datePart: (o) => ['year', 'quarter', 'month', 'day', 'weekday'].includes(o.part as string),
  along: (o) => ['running', 'share', 'rank'].includes(o.as as string),
  when: (o) => ['more', 'less', 'is', 'contains', 'blank'].includes(o.test as string) && isText(o.value) && isText(o.yes) && isText(o.no),
}

/** Guards against damaged saved data. */
export function isCleanStep(x: unknown): x is CleanStep {
  const step = x as { columns?: unknown; op?: Record<string, unknown> | null } | null
  if (typeof step !== 'object' || !step || typeof step.op !== 'object' || !step.op) return false
  if (step.columns !== null && !(Array.isArray(step.columns) && step.columns.every(isText))) return false
  const kind = step.op.kind
  return typeof kind === 'string' && Object.hasOwn(VALID, kind) && VALID[kind as Op['kind']](step.op)
}
