import type { WorkBook } from 'xlsx'
import type { Table } from './table'
import { openWorkbook, readTable, writeTable } from './workbook'

let book: WorkBook | null = null

const api = {
  open(data: ArrayBuffer, fileName: string): string[] {
    book = openWorkbook(data, fileName)
    return book.SheetNames
  },
  read(sheet: string, headerRow?: number): Table {
    if (!book) throw new Error('No file is open')
    return readTable(book, sheet, headerRow)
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
