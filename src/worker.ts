import type { WorkBook } from 'xlsx'
import type { Table } from './table'
import { openWorkbook, readTable, writeTable } from './workbook'

let book: WorkBook | null = null
/** A second file, open only to look values up in. */
let other: WorkBook | null = null

const api = {
  open(data: ArrayBuffer, fileName: string, asOther = false): string[] {
    const opened = openWorkbook(data, fileName)
    if (!asOther) book = opened
    other = asOther ? opened : null
    return opened.SheetNames
  },
  read(sheet: string, headerRow?: number, fromOther = false): Table {
    const from = fromOther ? other : book
    if (!from) throw new Error('No file is open')
    return readTable(from, sheet, headerRow)
  },
  write: (table: Table, sheetName: string): ArrayBuffer => writeTable(table, sheetName),
}
export type Api = typeof api

self.onmessage = (e: MessageEvent<{ id: number; method: keyof Api; args: unknown[] }>) => {
  const { id, method, args } = e.data
  try {
    self.postMessage({ id, result: (api[method] as (...a: unknown[]) => unknown)(...args) })
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : String(err) })
  }
}
