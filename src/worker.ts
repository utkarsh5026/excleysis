import type { WorkBook } from 'xlsx'
import type { Table } from './table'
import { openWorkbook, readTable, writeTable } from './workbook'

/** Every open file, by the id the page gave it. */
const books = new Map<number, WorkBook>()

const api = {
  open(id: number, data: ArrayBuffer, fileName: string): string[] {
    const book = openWorkbook(data, fileName)
    books.set(id, book)
    return book.SheetNames
  },
  read(id: number, sheet: string, headerRow?: number): Table {
    const book = books.get(id)
    if (!book) throw new Error('The file is no longer open')
    return readTable(book, sheet, headerRow)
  },
  /** Frees the memory a file takes. */
  close: (id: number): void => void books.delete(id),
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
