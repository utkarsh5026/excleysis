import { serialToIso, textAt, type Column, type Table } from './table'

export type Format = 'json' | 'jsonl' | 'csv' | 'sql' | 'markdown' | 'xml' | 'yaml' | 'html' | 'excel'
export type JsonShape = 'records' | 'columns' | 'keyed'
export type NameStyle = 'keep' | 'camel' | 'snake'
export type Dialect = 'postgres' | 'mysql' | 'sqlite' | 'sqlserver'

export interface Options {
  shape: JsonShape
  /** 'raw' gives real numbers and ISO dates; 'shown' gives the text Excel displays. */
  values: 'raw' | 'shown'
  skipEmpty: boolean
  tableName: string
  // The fields below came later, so recipes saved before them leave them out.
  /** Database the SQL is written for. Defaults to PostgreSQL. */
  dialect?: Dialect
  /** Starts the SQL with CREATE TABLE, with column types guessed from the values. */
  createTable?: boolean
  /** Turns names like address.city into nested objects in JSON, JSON Lines, YAML and XML. */
  nested?: boolean
}

export const DIALECTS: { id: Dialect; label: string }[] = [
  { id: 'postgres', label: 'PostgreSQL' },
  { id: 'mysql', label: 'MySQL / MariaDB' },
  { id: 'sqlite', label: 'SQLite' },
  { id: 'sqlserver', label: 'SQL Server' },
]

/** Formats whose output can hold nested objects. */
export const NESTABLE: Format[] = ['json', 'jsonl', 'yaml', 'xml']
/** Formats that offer the shape choice. */
export const SHAPED: Format[] = ['json', 'yaml']

export const FORMATS: { id: Format; label: string; ext: string; mime: string }[] = [
  { id: 'json', label: 'JSON', ext: 'json', mime: 'application/json' },
  { id: 'jsonl', label: 'JSON Lines', ext: 'jsonl', mime: 'application/x-ndjson' },
  { id: 'csv', label: 'CSV', ext: 'csv', mime: 'text/csv' },
  { id: 'sql', label: 'SQL', ext: 'sql', mime: 'application/sql' },
  { id: 'markdown', label: 'Markdown', ext: 'md', mime: 'text/markdown' },
  { id: 'html', label: 'HTML table', ext: 'html', mime: 'text/html' },
  { id: 'xml', label: 'XML', ext: 'xml', mime: 'application/xml' },
  { id: 'yaml', label: 'YAML', ext: 'yaml', mime: 'application/yaml' },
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


/* Nesting */

type Tree = { [key: string]: unknown }

/**
 * The path each name takes in nested output: address.city becomes ['address', 'city'].
 * A name stays whole when a part is empty or starts or ends with a space (No. of items), or when part of it is itself a column (a and a.b),
 * so no value is ever lost or overwritten.
 */
export function nestPaths(names: string[]): string[][] {
  const all = new Set(names)
  return names.map((name) => {
    const parts = name.split('.')
    const nests = parts.length > 1 && parts.every((p) => p && p.trim() === p) && parts.slice(1).every((_, i) => !all.has(parts.slice(0, i + 1).join('.')))
    return nests ? parts : [name]
  })
}

// defineProperty, because a column called __proto__ must become a field, not change the object.
const put = (node: Tree, key: string, value: unknown) => Object.defineProperty(node, key, { value, enumerable: true, writable: true, configurable: true })

function tree(paths: string[][], values: unknown[], skip: (v: unknown, i: number) => boolean): Tree {
  const out: Tree = {}
  paths.forEach((path, i) => {
    if (skip(values[i], i)) return
    let node = out
    for (const key of path.slice(0, -1)) {
      if (!Object.hasOwn(node, key)) put(node, key, {})
      node = node[key] as Tree
    }
    put(node, path[path.length - 1], values[i])
  })
  return out
}

/* SQL */

type SqlType = 'int' | 'bigint' | 'number' | 'boolean' | 'date' | 'datetime' | 'time' | 'text'

const QUOTE: Record<Dialect, (n: string) => string> = {
  postgres: (n) => `"${n.replaceAll('"', '""')}"`,
  sqlite: (n) => `"${n.replaceAll('"', '""')}"`,
  mysql: (n) => `\`${n.replaceAll('`', '``')}\``,
  sqlserver: (n) => `[${n.replaceAll(']', ']]')}]`,
}

function sqlValue(v: Plain, d: Dialect): string {
  if (v === null) return 'NULL'
  if (typeof v === 'boolean') return d === 'sqlite' || d === 'sqlserver' ? (v ? '1' : '0') : v ? 'TRUE' : 'FALSE'
  if (typeof v === 'number') return String(v).toUpperCase()
  // MySQL reads backslashes as escapes unless NO_BACKSLASH_ESCAPES is set, which it is not by default.
  const text = (d === 'mysql' ? v.replaceAll('\\', '\\\\') : v).replaceAll("'", "''")
  // N'' keeps characters outside the server's code page.
  return d === 'sqlserver' ? `N'${text}'` : `'${text}'`
}

const ISO = { date: /^\d{4}-\d{2}-\d{2}$/, datetime: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/, time: /^\d{2}:\d{2}:\d{2}$/ }
const INT32 = 2 ** 31

/** The narrowest type that holds every value. Mixed values fall back to text. */
export function guessType(values: Plain[], isDate: boolean): { type: SqlType; longest: number; nullable: boolean } {
  const seen = new Set<SqlType>()
  let longest = 0
  let nullable = values.length === 0
  for (const v of values) {
    if (v === null) nullable = true
    else if (typeof v === 'boolean') seen.add('boolean')
    else if (typeof v === 'number') seen.add(!Number.isSafeInteger(v) ? 'number' : Math.abs(v) < INT32 ? 'int' : 'bigint')
    else {
      longest = Math.max(longest, v.length)
      const kind = isDate ? (['date', 'datetime', 'time'] as const).find((k) => ISO[k].test(v)) : undefined
      seen.add(kind ?? 'text')
    }
  }
  const only = (...types: SqlType[]) => seen.size > 0 && [...seen].every((t) => types.includes(t))
  const type: SqlType =
    seen.size === 1 ? [...seen][0]
    : only('int', 'bigint') ? 'bigint'
    : only('int', 'bigint', 'number') ? 'number'
    : only('date', 'datetime') ? 'datetime'
    : 'text'
  return { type, longest, nullable }
}

function typeName(type: SqlType, longest: number, d: Dialect): string {
  if (d === 'sqlite') return type === 'int' || type === 'bigint' || type === 'boolean' ? 'INTEGER' : type === 'number' ? 'REAL' : 'TEXT'
  if (type === 'int') return d === 'postgres' ? 'INTEGER' : 'INT'
  if (type === 'bigint') return 'BIGINT'
  if (type === 'number') return d === 'postgres' ? 'DOUBLE PRECISION' : d === 'mysql' ? 'DOUBLE' : 'FLOAT'
  if (type === 'boolean') return d === 'sqlserver' ? 'BIT' : 'BOOLEAN'
  if (type === 'date' || type === 'time') return type.toUpperCase()
  if (type === 'datetime') return d === 'postgres' ? 'TIMESTAMP' : d === 'mysql' ? 'DATETIME' : 'DATETIME2'
  if (d === 'postgres') return 'TEXT'
  // MySQL limits a row to 64 KB, so many VARCHAR columns can fail. TEXT columns are stored apart and have no such limit.
  if (d === 'mysql') return longest <= 16_000 ? 'TEXT' : longest <= 4_000_000 ? 'MEDIUMTEXT' : 'LONGTEXT'
  return longest <= 255 ? 'NVARCHAR(255)' : longest <= 4000 ? 'NVARCHAR(4000)' : 'NVARCHAR(MAX)'
}

/* YAML */

const YAML_WORDS = /^(?:y|n|yes|no|true|false|on|off|null|~)$/i

/** Plain YAML only for text that every reader takes as the same string; the rest is quoted the JSON way, which YAML accepts. */
function yamlScalar(v: unknown): string {
  if (v === null || v === undefined) return 'null'
  if (Array.isArray(v)) return '[]'
  if (typeof v === 'object') return '{}'
  if (typeof v !== 'string') return String(v)
  return /^[\p{L}_][\p{L}\p{M}\p{N} _./()-]*$/u.test(v) && !v.endsWith(' ') && !YAML_WORDS.test(v) ? v : JSON.stringify(v)
}

const isBlock = (v: unknown) => typeof v === 'object' && v !== null && (Array.isArray(v) ? v.length > 0 : Object.keys(v).length > 0)

function yamlLines(v: unknown): string[] {
  if (!isBlock(v)) return [yamlScalar(v)]
  if (Array.isArray(v))
    return v.flatMap((item) => {
      if (!isBlock(item)) return [`- ${yamlScalar(item)}`]
      const [first, ...rest] = yamlLines(item)
      return [`- ${first}`, ...rest.map((l) => `  ${l}`)]
    })
  return Object.entries(v as Tree).flatMap(([k, val]) => (isBlock(val) ? [`${yamlScalar(k)}:`, ...yamlLines(val).map((l) => `  ${l}`)] : [`${yamlScalar(k)}: ${yamlScalar(val)}`]))
}

/* XML and HTML */

// Characters XML 1.0 cannot hold at all, lone surrogates included.
const XML_BAD = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu
const xmlText = (s: string) => s.replace(XML_BAD, '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('\r', '&#13;')

/** Column names often have spaces or start with a digit, which tag names cannot. */
export function xmlName(name: string): string {
  const out = name.trim().replace(/[^\p{L}\p{M}\p{N}_.-]+/gu, '_')
  return /^[\p{L}_]/u.test(out) ? out : `_${out}`
}

function xmlNode(tag: string, value: unknown, pad: string): string[] {
  if (value === null || value === undefined) return [`${pad}<${tag}/>`]
  if (typeof value !== 'object') return [`${pad}<${tag}>${xmlText(String(value))}</${tag}>`]
  const keys = Object.keys(value)
  if (!keys.length) return [`${pad}<${tag}/>`]
  const tags = uniqueNames(keys.map(xmlName))
  return [`${pad}<${tag}>`, ...keys.flatMap((k, i) => xmlNode(tags[i], (value as Tree)[k], `${pad}  `)), `${pad}</${tag}>`]
}

const htmlText = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

/** A downloaded table becomes a whole page, so browsers read its characters correctly. Copying gives only the table. */
export function htmlPage(table: string, title: string): string {
  return [
    '<!DOCTYPE html>',
    '<html>',
    '<head>',
    '<meta charset="utf-8">',
    `<title>${htmlText(title)}</title>`,
    '<style>table { border-collapse: collapse; font-family: system-ui, sans-serif; } th, td { border: 1px solid #ccc; padding: 4px 8px; } th { background: #f3f3f3; }</style>',
    '</head>',
    '<body>',
    table,
    '</body>',
    '</html>',
    '',
  ].join('\n')
}

/**
 * `table` must already hold only the chosen rows and columns, under their final names.
 * `typesFrom` is the whole result when `table` is only its first rows, so a preview guesses the same SQL types as the download.
 */
export function convert(table: Table, format: Exclude<Format, 'excel'>, opts: Options, typesFrom: Table = table): string {
  const { columns, rowCount } = table
  const names = uniqueNames(columns.map((c) => c.name))
  const rows = Array.from({ length: rowCount }, (_, r) => columns.map((c) => plain(table, c, r, opts)))
  const paths = opts.nested && NESTABLE.includes(format) ? nestPaths(names) : names.map((n) => [n])
  const record = (row: Plain[], skip = -1) => tree(paths, row, (v, i) => i === skip || (opts.skipEmpty && v === null))
  const shaped = (): unknown => {
    if (opts.shape === 'columns') return tree(paths, names.map((_, i) => rows.map((r) => r[i])), () => false)
    if (opts.shape === 'keyed') {
      // Every key holds a list, because the same value can appear on many rows.
      const groups = new Map<string, unknown[]>()
      for (const row of rows) {
        const key = String(row[0] ?? '')
        const group = groups.get(key)
        if (group) group.push(record(row, 0))
        else groups.set(key, [record(row, 0)])
      }
      return Object.fromEntries(groups)
    }
    return rows.map((r) => record(r))
  }

  switch (format) {
    case 'json':
      return JSON.stringify(shaped(), null, 2)
    case 'yaml':
      return yamlLines(shaped()).join('\n')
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
    case 'xml':
      return ['<?xml version="1.0" encoding="UTF-8"?>', '<rows>', ...rows.flatMap((r) => xmlNode('row', record(r), '  ')), '</rows>'].join('\n')
    case 'html': {
      const align = columns.map((c) => (c.kind === 'number' ? ' style="text-align: right"' : ''))
      const cell = (tag: string, v: Plain, i: number) => `<${tag}${align[i]}>${htmlText(String(v ?? '')).replace(/\r?\n/g, '<br>')}</${tag}>`
      return [
        '<table>',
        '  <thead>',
        `    <tr>${names.map((n, i) => cell('th', n, i)).join('')}</tr>`,
        '  </thead>',
        '  <tbody>',
        ...rows.map((r) => `    <tr>${r.map((v, i) => cell('td', v, i)).join('')}</tr>`),
        '  </tbody>',
        '</table>',
      ].join('\n')
    }
    case 'sql': {
      const dialect = opts.dialect ?? 'postgres'
      const quote = QUOTE[dialect]
      const tableName = quote(opts.tableName.trim() || 'data')
      const parts: string[] = []
      if (opts.createTable) {
        const lines = typesFrom.columns.map((c, i) => {
          const { type, longest, nullable } = guessType(
            Array.from({ length: typesFrom.rowCount }, (_, r) => plain(typesFrom, c, r, opts)),
            c.kind === 'date' && opts.values === 'raw',
          )
          return `  ${quote(names[i])} ${typeName(type, longest, dialect)}${nullable ? '' : ' NOT NULL'}`
        })
        parts.push(`CREATE TABLE ${tableName} (\n${lines.join(',\n')}\n);`)
      }
      const head = `INSERT INTO ${tableName} (${names.map(quote).join(', ')}) VALUES`
      // SQL Server takes at most 1000 rows in one INSERT.
      for (let i = 0; i < rows.length; i += 500) parts.push(`${head}\n${rows.slice(i, i + 500).map((r) => `  (${r.map((v) => sqlValue(v, dialect)).join(', ')})`).join(',\n')};`)
      return parts.join('\n\n')
    }
  }
}
