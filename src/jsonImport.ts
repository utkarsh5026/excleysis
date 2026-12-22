import type { Value } from './table'

/** One tab: a header row of column names, then one row per record. */
export interface JsonSheet {
  name: string
  rows: Value[][]
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
type Obj = { [key: string]: Json }

const isObject = (v: Json): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

// JSON.parse rounds integers past 2^53, so an id like 12345678901234567890 would change. Where the browser shows the
// original text to the reviver, such numbers are kept exactly as written, as text.
function keepLongIntegers(_key: string, value: unknown, context?: { source?: string }): unknown {
  if (typeof value === 'number' && !Number.isSafeInteger(value) && context?.source && /^-?\d+$/.test(context.source)) return context.source
  return value
}
const parse = (text: string): Json => JSON.parse(text, keepLongIntegers as (k: string, v: unknown) => unknown) as Json

function parseLines(text: string): Json[] {
  const records: Json[] = []
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return
    try {
      records.push(parse(line))
    } catch {
      throw new Error(`Line ${i + 1} is not valid JSON`)
    }
  })
  return records
}

/** Reads JSON, or JSON Lines (one value per line). `lines` says the file is named as JSON Lines. */
export function parseJsonText(text: string, lines = false): Json {
  const body = text.replace(/^\uFEFF/, '')
  if (lines) return parseLines(body)
  try {
    return parse(body)
  } catch (e) {
    // A .json file is sometimes JSON Lines in disguise: several values, one per line.
    const filled = body.split(/\r?\n/).filter((l) => l.trim())
    if (filled.length > 1 && /^\s*[[{]/.test(filled[0])) {
      try {
        parse(filled[0])
        return parseLines(body)
      } catch (inner) {
        if (inner instanceof Error && inner.message.startsWith('Line')) throw inner
      }
    }
    throw new Error(`This is not valid JSON (${e instanceof Error ? e.message : String(e)})`, { cause: e })
  }
}

interface Pending {
  name: string
  /** The tab whose rows these records belong to; null for the first tab. */
  parent: string | null
  /** Whether to add a column naming the parent row. Pointless when the parent has only one row. */
  linked: boolean
  records: { record: Json; parentRow: number | null }[]
}

/**
 * Turns JSON into tabs. Nested fields become columns named by their path, like address.city. A list of objects inside
 * a record gets a tab of its own, with a column saying which row it came from, so nothing is left packed in one cell.
 * Short lists of plain values, like tags, are joined into one cell.
 */
export function jsonToSheets(value: Json, name: string): JsonSheet[] {
  const root = cleanName(name)
  const queue: Pending[] = []
  const byName = new Map<string, Pending>()
  const sheets: JsonSheet[] = []

  const childFor = (path: string, parent: Pending): Pending => {
    const key = `${parent.name}\u0000${path}`
    let p = byName.get(key)
    if (!p) {
      p = { name: cleanName(path), parent: parent.name, linked: !(lone && parent === queue[0]), records: [] }
      byName.set(key, p)
      queue.push(p)
    }
    return p
  }

  // A top-level list of lists is already rows and cells.
  if (Array.isArray(value) && value.length > 0 && value.every(Array.isArray)) {
    return [{ name: root, rows: (value as Json[][]).map((row) => row.map(cellOf)) }]
  }

  // A single object, such as an API reply, is one row: its lists of records come first, its other fields last.
  const lone = !Array.isArray(value)
  let rootKept = true
  queue.push({ name: root, parent: null, linked: false, records: (lone ? [value] : value).map((record) => ({ record, parentRow: null })) })

  for (let i = 0; i < queue.length; i++) {
    const pending = queue[i]
    const columns = new Map<string, number>()
    const rows: Map<number, Value>[] = []

    const put = (row: Map<number, Value>, column: string, v: Value) => {
      let c = columns.get(column)
      if (c === undefined) columns.set(column, (c = columns.size))
      if (v !== null || !row.has(c)) row.set(c, v)
    }

    pending.records.forEach(({ record, parentRow }, r) => {
      const row = new Map<number, Value>()
      if (pending.linked) put(row, `Row in ${pending.parent}`, parentRow)
      const walk = (v: Json, path: string) => {
        if (isObject(v)) {
          const entries = Object.entries(v)
          if (!entries.length && path) put(row, path, null)
          for (const [k, child] of entries) walk(child, path ? `${path}.${k}` : k)
          return
        }
        const column = path || 'value'
        if (!Array.isArray(v)) return put(row, column, cellOf(v))
        if (v.length && v.every(isObject)) {
          const child = childFor(pending.parent === null ? column : `${pending.name}.${column}`, pending)
          for (const item of v) child.records.push({ record: item, parentRow: r + 1 })
          return
        }
        put(row, column, listText(v))
      }
      walk(record, '')
      rows.push(row)
    })

    const header = [...columns.keys()]
    const body = rows.map((row) => header.map((_, c) => row.get(c) ?? null))
    if (lone && i === 0 && !header.length) {
      rootKept = false
      continue
    }
    sheets.push({ name: pending.name, rows: header.length ? [header, ...body] : [] })
  }

  if (!sheets.length) return [{ name: root, rows: [] }]
  if (lone && rootKept && sheets.length > 1) sheets.push(sheets.shift()!)
  return uniqueSheetNames(sheets)
}

function cellOf(v: Json): Value {
  if (v === null || typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') return v
  return Array.isArray(v) ? listText(v) : JSON.stringify(v)
}

function listText(items: Json[]): Value {
  if (!items.length) return null
  if (items.every((v) => v === null || typeof v !== 'object')) return items.map((v) => (v === null ? '' : String(v))).join(', ')
  return JSON.stringify(items)
}

/** Excel limits tab names to 31 characters and forbids a few. */
const cleanName = (name: string) => name.replace(/[\\/?*[\]:]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 31) || 'Data'

function uniqueSheetNames(sheets: JsonSheet[]): JsonSheet[] {
  const used = new Set<string>()
  return sheets.map((s) => {
    const base = s.name
    let name = base
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base.slice(0, 31 - String(n).length - 3)} (${n})`
    used.add(name.toLowerCase())
    return { ...s, name }
  })
}
