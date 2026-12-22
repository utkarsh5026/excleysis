import { serialToIso, textAt, type Column, type Table } from './table'

export type Format = 'json' | 'jsonl' | 'csv' | 'sql' | 'markdown' | 'excel'
export type JsonShape = 'records' | 'columns' | 'keyed'
export type NameStyle = 'keep' | 'camel' | 'snake'

export interface Options {
  shape: JsonShape
  /** 'raw' gives real numbers and ISO dates; 'shown' gives the text Excel displays. */
  values: 'raw' | 'shown'
  skipEmpty: boolean
  tableName: string
}

export const FORMATS: { id: Format; label: string; ext: string; mime: string }[] = [
  { id: 'json', label: 'JSON', ext: 'json', mime: 'application/json' },
  { id: 'jsonl', label: 'JSON Lines', ext: 'jsonl', mime: 'application/x-ndjson' },
  { id: 'csv', label: 'CSV', ext: 'csv', mime: 'text/csv' },
  { id: 'sql', label: 'SQL', ext: 'sql', mime: 'application/sql' },
  { id: 'markdown', label: 'Markdown', ext: 'md', mime: 'text/markdown' },
  { id: 'excel', label: 'Excel', ext: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
]

export function styleName(name: string, style: NameStyle): string {
  if (style === 'keep') return name
  const words = name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replaceAll('%', ' percent ')
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu)
  if (!words) return name
  return style === 'snake' ? words.join('_') : words.map((w, i) => (i ? w[0].toUpperCase() + w.slice(1) : w)).join('')
}

/** Two fields with the same name would overwrite each other in JSON, so repeats get a number. */
export function uniqueNames(names: string[]): string[] {
  const used = new Set<string>()
  return names.map((name) => {
    let out = name
    for (let i = 2; used.has(out); i++) out = `${name}_${i}`
    used.add(out)
    return out
  })
}

type Plain = string | number | boolean | null

export function isoDate(serial: number, date1904: boolean): string {
  const seconds = Math.round((serial % 1) * 86400)
  const time = new Date(seconds * 1000).toISOString().slice(11, 19)
  if (serial < 1 && !date1904) return time
  // Rounding up to midnight belongs to the next day.
  const day = serialToIso(Math.floor(serial) + (seconds === 86400 ? 1 : 0), date1904)
  return seconds % 86400 ? `${day}T${time}` : day
}

function plain(table: Table, c: Column, r: number, opts: Options): Plain {
  const v = c.values[r]
  if (v === null) return null
  if (opts.values === 'shown') return textAt(c, r)
  return c.kind === 'date' && typeof v === 'number' && v >= 0 ? isoDate(v, table.date1904) : v
}

const sqlName = (n: string) => `"${n.replaceAll('"', '""')}"`

/** `table` must already hold only the chosen rows and columns, under their final names. */
export function convert(table: Table, format: Exclude<Format, 'excel'>, opts: Options): string {
  const { columns, rowCount } = table
  const names = uniqueNames(columns.map((c) => c.name))
  const rows = Array.from({ length: rowCount }, (_, r) => columns.map((c) => plain(table, c, r, opts)))
  const record = (row: Plain[], skip = -1) =>
    Object.fromEntries(names.map((n, i) => [n, row[i]] as const).filter(([, v], i) => i !== skip && !(opts.skipEmpty && v === null)))

  switch (format) {
    case 'json':
      if (opts.shape === 'columns') return JSON.stringify(Object.fromEntries(names.map((n, i) => [n, rows.map((r) => r[i])])), null, 2)
      if (opts.shape === 'keyed') {
        // Every key holds a list, because the same value can appear on many rows.
        const groups = new Map<string, unknown[]>()
        for (const row of rows) {
          const key = String(row[0] ?? '')
          const group = groups.get(key)
          if (group) group.push(record(row, 0))
          else groups.set(key, [record(row, 0)])
        }
        return JSON.stringify(Object.fromEntries(groups), null, 2)
      }
      return JSON.stringify(rows.map((r) => record(r)), null, 2)
    case 'jsonl':
      return rows.map((r) => JSON.stringify(record(r))).join('\n')
    case 'csv': {
      const cell = (v: Plain) => (v === null ? '' : /[",\n\r]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v))
      return [names, ...rows].map((r) => r.map(cell).join(',')).join('\n')
    }
    case 'markdown': {
      const cell = (v: Plain) => String(v ?? '').replaceAll('\\', '\\\\').replaceAll('|', '\\|').replace(/\r?\n/g, '<br>')
      const line = (r: Plain[]) => `| ${r.map(cell).join(' | ')} |`
      return [line(names), `| ${columns.map((c) => (c.kind === 'number' ? '---:' : '---')).join(' | ')} |`, ...rows.map(line)].join('\n')
    }
    case 'sql': {
      if (!rows.length) return ''
      const cell = (v: Plain) => (v === null ? 'NULL' : typeof v === 'string' ? `'${v.replaceAll("'", "''")}'` : String(v).toUpperCase())
      const head = `INSERT INTO ${sqlName(opts.tableName || 'data')} (${names.map(sqlName).join(', ')}) VALUES`
      const batches: string[] = []
      for (let i = 0; i < rows.length; i += 500) batches.push(`${head}\n${rows.slice(i, i + 500).map((r) => `  (${r.map(cell).join(', ')})`).join(',\n')};`)
      return batches.join('\n\n')
    }
  }
}
