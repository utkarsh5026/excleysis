import * as XLSX from 'xlsx'
import { jsonToSheets, parseJsonText } from './jsonImport'
import { summarise, textAt, type Column, type Kind, type Table, type Value } from './table'

type Row = (XLSX.CellObject | undefined)[]

/** CSV has no types. Plain numbers become numbers; anything else, such as "00123", stays exactly as written. */
function csvValue(t: string): number | string {
  if (/^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(t)) return Number(t)
  if (/^-?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(t)) return Number(t.replaceAll(',', ''))
  return t
}

function decode(data: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    return new TextDecoder('windows-1252').decode(data)
  }
}

/** A sheet in SheetJS's dense form, built from plain values. */
function sheetOf(rows: Value[][]): XLSX.WorkSheet {
  let width = 0
  const data: Row[] = rows.map((row) => {
    width = Math.max(width, row.length)
    return row.map((v): XLSX.CellObject | undefined => {
      if (v === null) return undefined
      if (typeof v === 'number') return { t: 'n', v }
      return typeof v === 'boolean' ? { t: 'b', v } : { t: 's', v }
    })
  })
  const ref = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(0, rows.length - 1), c: Math.max(0, width - 1) } })
  return { '!data': data, '!ref': ref } as unknown as XLSX.WorkSheet
}

function openJson(text: string, fileName: string): XLSX.WorkBook {
  const lines = /\.(jsonl|ndjson)$/i.test(fileName)
  const book = XLSX.utils.book_new()
  for (const sheet of jsonToSheets(parseJsonText(text, lines), fileName.replace(/\.[^.]*$/, ''))) {
    XLSX.utils.book_append_sheet(book, sheetOf(sheet.rows), sheet.name)
  }
  return book
}

export function openWorkbook(data: ArrayBuffer, fileName: string): XLSX.WorkBook {
  const opts = { dense: true, cellNF: true, cellFormula: false, cellHTML: false } as const
  if (/\.(json|jsonl|ndjson)$/i.test(fileName)) return openJson(decode(data), fileName)
  // Tables copied from a web page arrive as HTML.
  if (/\.html?$/i.test(fileName)) return XLSX.read(decode(data), { ...opts, type: 'string' })
  if (!/\.(csv|tsv|txt)$/i.test(fileName)) return XLSX.read(data, { ...opts, type: 'array' })

  const text = decode(data)
  const book = XLSX.read(text, { ...opts, type: 'string', raw: true })
  for (const row of rowsOf(book.Sheets[book.SheetNames[0]])) {
    for (const cell of row ?? []) {
      if (cell?.t !== 's') continue
      const v = csvValue(String(cell.v))
      if (typeof v === 'number') Object.assign(cell, { t: 'n', v, w: String(cell.v) })
    }
  }
  return book
}

const rowsOf = (sheet: XLSX.WorkSheet): Row[] => (sheet['!data'] as Row[] | undefined) ?? []

const isFilled = (c: XLSX.CellObject | undefined): c is XLSX.CellObject => c !== undefined && c.t !== 'z' && c.v !== undefined && c.v !== ''

/** Real files often start with a title or notes. The header is the first well-filled row made of labels. */
export function findHeaderRow(rows: Row[]): number {
  const top = Array.from({ length: Math.min(rows.length, 30) }, (_, i) => (rows[i] ?? []).filter(isFilled))
  const widest = Math.max(0, ...top.map((r) => r.length))
  const isLabel = (c: XLSX.CellObject) => c.t === 's' || (c.t === 'n' && Number.isInteger(c.v) && Number(c.v) >= 1900 && Number(c.v) <= 2100)
  return top.findIndex((r) => r.length > 0 && r.length >= widest * 0.6 && r.filter(isLabel).length >= r.length * 0.8) + 1
}

function toValue(c: XLSX.CellObject | undefined): Value {
  if (!isFilled(c)) return null
  if (c.t === 'n' || c.t === 'b') return c.v as number | boolean
  if (c.t === 'e') return c.w ?? '#ERROR'
  return String(c.v)
}

function mostCommon(items: string[]): string | null {
  const counts = new Map<string, number>()
  for (const i of items) counts.set(i, (counts.get(i) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}

export function readTable(book: XLSX.WorkBook, sheetName: string, headerRow?: number): Table {
  const rows = rowsOf(book.Sheets[sheetName])
  const header = headerRow ?? findHeaderRow(rows)
  const labels = header ? (rows[header - 1] ?? []) : []
  const body: Row[] = []
  let width = labels.length
  for (let r = header; r < rows.length; r++) {
    const row = rows[r]
    if (!row?.some(isFilled)) continue
    body.push(row)
    width = Math.max(width, row.length)
  }

  const used = new Map<string, number>()
  const columns: Column[] = []
  for (let c = 0; c < width; c++) {
    const label = isFilled(labels[c]) ? String(labels[c]!.w ?? labels[c]!.v).trim() : ''
    const values = body.map((row) => toValue(row[c]))
    if (!label && values.every((v) => v === null)) continue

    const base = label || `Column ${XLSX.utils.encode_col(c)}`
    const seen = (used.get(base) ?? 0) + 1
    used.set(base, seen)

    const formats: string[] = []
    let filled = 0
    let numbers = 0
    let differs = false
    const text = body.map((row, r) => {
      const v = values[r]
      if (v === null) return null
      filled++
      if (typeof v !== 'number') return null
      numbers++
      const cell = row[c]!
      if (cell.z && cell.z !== 'General') formats.push(String(cell.z))
      if (cell.w === undefined || cell.w === String(v)) return null
      differs = true
      return cell.w.trim()
    })
    const format = mostCommon(formats)
    const kind: Kind = numbers === 0 || numbers < filled * 0.9 ? 'text' : format && XLSX.SSF.is_date(format) ? 'date' : 'number'
    const part = { name: seen > 1 ? `${base} (${seen})` : base, kind, values, text: differs ? text : null, format }
    const column: Column = { ...part, summary: summarise(part), width: 0 }

    let longest = column.name.length + 4
    for (let r = 0; r < Math.min(values.length, 300); r++) longest = Math.max(longest, textAt(column, r).length)
    column.width = Math.min(320, Math.max(84, Math.round(longest * 7.8 + 32)))
    columns.push(column)
  }
  return { columns, rowCount: body.length, headerRow: header, date1904: book.Workbook?.WBProps?.date1904 ?? false }
}

export function writeTable(table: Table, sheetName: string): ArrayBuffer {
  const { columns, rowCount } = table
  const data: Row[] = [columns.map((c) => ({ t: 's', v: c.name }))]
  for (let r = 0; r < rowCount; r++) {
    data.push(
      columns.map((c) => {
        const v = c.values[r]
        if (v === null) return undefined
        if (typeof v === 'number') return c.format ? { t: 'n', v, z: c.format } : { t: 'n', v }
        return typeof v === 'boolean' ? { t: 'b', v } : { t: 's', v }
      }),
    )
  }
  const range = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rowCount, c: Math.max(0, columns.length - 1) } })
  const sheet = { '!data': data, '!ref': range, '!autofilter': { ref: range }, '!cols': columns.map((c) => ({ wpx: c.width })) } as unknown as XLSX.WorkSheet
  const book = XLSX.utils.book_new()
  // Excel rejects these characters, and names over 31 characters.
  XLSX.utils.book_append_sheet(book, sheet, sheetName.replace(/[\\/?*[\]:]/g, ' ').replace(/^'|'$/g, '').trim().slice(0, 31) || 'Sheet1')
  book.Workbook = { WBProps: { date1904: table.date1904 } }
  return XLSX.write(book, { type: 'array', bookType: 'xlsx', compression: true })
}
