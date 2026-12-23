import { call } from './client'
import { convert, FORMATS, htmlPage, type Format, type Options } from './convert'
import { plural, type Table } from './table'

const reason = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Both return a sentence describing what happened. */
export async function copyTable(table: Table, format: Exclude<Format, 'excel'>, options: Options): Promise<string> {
  try {
    await navigator.clipboard.writeText(convert(table, format, options))
    return `Copied ${plural(table.rowCount, 'row')}`
  } catch {
    return 'The browser blocked copying. Use Download instead.'
  }
}

export async function downloadTable(table: Table, format: Format, options: Options, name: string): Promise<string> {
  try {
    const info = FORMATS.find((f) => f.id === format)!
    const data = format === 'excel' ? await call('write', table, name) : format === 'html' ? htmlPage(convert(table, format, options), name) : convert(table, format, options)
    const url = URL.createObjectURL(new Blob([data], { type: info.mime }))
    Object.assign(document.createElement('a'), { href: url, download: `${name.replace(/[\\/:*?"<>|]/g, ' ')}.${info.ext}` }).click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    return 'Downloaded'
  } catch (e) {
    return `Could not make the file: ${reason(e)}`
  }
}
