import type { Format } from './convert'

/** What a piece of output is. Each kind has one color, the same in every format. */
export type TokenKind = 'name' | 'string' | 'number' | 'literal' | 'tag'
export interface Token {
  text: string
  /** Missing for punctuation and spaces, which keep the normal text color. */
  kind?: TokenKind
}

/**
 * One pattern per format. The group that matched names the kind; `value` is bare text whose kind depends on what it says.
 * These only need to read what convert.ts writes, not everything each language allows.
 */
const PATTERNS: Record<Exclude<Format, 'excel' | 'jsonl' | 'html'>, RegExp> = {
  json: /(?<name>"[^"\\]*(?:\\[^][^"\\]*)*"(?=\s*:))|(?<string>"[^"\\]*(?:\\[^][^"\\]*)*")|(?<value>[\w.+-]+)/g,
  yaml: /(?<name>(?:"[^"\\]*(?:\\[^][^"\\]*)*"|[\p{L}_][\p{L}\p{M}\p{N} _./()-]*)(?=:\s))|(?<string>"[^"\\]*(?:\\[^][^"\\]*)*")|(?<value>[\p{L}_][\p{L}\p{M}\p{N} _./()-]*|-?\d[\w.+-]*)/gu,
  // Every database doubles a quote inside quotes, so one pattern covers all four.
  sql: /(?<name>"[^"]*(?:""[^"]*)*"|`[^`]*(?:``[^`]*)*`|\[[^\]]*(?:\]\][^\]]*)*\])|(?<string>N?'[^']*(?:''[^']*)*')|(?<tag>NOT NULL|(?!(?:NULL|TRUE|FALSE)\b)[A-Z][A-Z0-9]*)|(?<value>[A-Z]+|-?\d[\w.+-]*)/g,
  // Text always starts right after a >, and is taken whole, so quotes in it are never mistaken for attributes.
  // Header cells of an HTML table hold the column names.
  xml: /(?<name>(?<=<th(?: [^<>]*)?>)[^<]+|(?<!>)\b[\w-]+(?=="))|(?<=>)(?<value>[^<]+)|(?<tag><[/?]?[^\s<>/?="]+|[/?]?>)|(?<string>"[^"]*")/g,
  csv: /(?<value>"[^"]*(?:""[^"]*)*"|[^,\n]+)/g,
  markdown: /(?=\S)(?<value>(?:\\[^]|[^|\\\n])+)/g,
}

/** Coloring stops here, so a sheet with thousands of columns does not fill the page with elements. */
const LIMIT = 100_000

function valueKind(raw: string): TokenKind | undefined {
  const text = raw.trim()
  // Blank space, or the line under a Markdown header.
  if (!text || /^-{3,}:?$/.test(text)) return undefined
  if (/^(?:true|false|null)$/i.test(text)) return 'literal'
  return /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(text) ? 'number' : 'string'
}

/** Splits converted text into colored pieces. Joined back together they are always exactly `text`. */
export function highlight(text: string, format: Format): Token[] {
  // Excel is previewed as a Markdown table.
  const syntax = format === 'jsonl' ? 'json' : format === 'html' ? 'xml' : format === 'excel' ? 'markdown' : format
  // The first line of these holds the column names.
  let header = syntax === 'csv' || syntax === 'markdown'
  const out: Token[] = []
  let end = 0
  for (const match of text.matchAll(PATTERNS[syntax])) {
    if (match.index > LIMIT) break
    const gap = text.slice(end, match.index)
    if (gap) out.push({ text: gap })
    // A line break inside a quoted name is part of the match, so only real line ends count.
    if (gap.includes('\n')) header = false
    const group = Object.entries(match.groups!).find(([, found]) => found !== undefined)![0]
    out.push({ text: match[0], kind: header ? 'name' : group === 'value' ? valueKind(match[0]) : (group as TokenKind) })
    end = match.index + match[0].length
  }
  if (end < text.length) out.push({ text: text.slice(end) })
  return out
}
