export interface Clip {
  /** The clipboard's plain text. */
  text: string
  /** The clipboard's HTML, if any. */
  html: string
}

export interface Pasted {
  /** A file name whose extension tells the reader how to read it. */
  name: string
  data: ArrayBuffer
}

const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer

/**
 * Works out what was pasted. Excel, Google Sheets and browsers all put a copied table on the clipboard as
 * tab-separated text, which keeps cells exactly as shown, so that is used first. HTML is the fallback for a web table
 * copied without tabs. Text that looks like JSON or CSV is read as that.
 */
export function fromClipboard({ text, html }: Clip, name = 'Pasted table'): Pasted | null {
  const body = text.replace(/^\uFEFF/, '').replace(/^(\s*\r?\n)+/, '')
  const firstLine = body.split(/\r?\n/, 1)[0] ?? ''
  if (firstLine.includes('\t')) return { name: `${name}.tsv`, data: bytes(body) }
  if (/^\s*[[{]/.test(body)) return { name: `${name}.json`, data: bytes(body) }
  if (/<table[\s>]/i.test(html)) return { name: `${name}.html`, data: bytes(html) }
  if (!body.trim()) return null
  return { name: `${name}.${firstLine.includes(',') ? 'csv' : 'tsv'}`, data: bytes(body) }
}
