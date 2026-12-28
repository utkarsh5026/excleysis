import type { Format } from './convert'

export interface NewsItem {
  /** Never change or reuse one: browsers remember the newest id they have shown. */
  id: string
  /** The day it was released, as YYYY-MM-DD. */
  date: string
  title: string
  text: string
  /** A bit of output to show under the text. */
  sample?: { text: string; format: Format }
}

/** What people can do now that they could not before, newest first. Add to the top with every change they would notice. */
export const NEWS: NewsItem[] = [
  { id: 'better-wrap', date: '2026-12-28', title: 'Better wrapped text', text: 'With Wrap text on, columns with long notes get wider so rows are shorter, and long column names wrap instead of being cut off.' },
  { id: 'copy-column', date: '2026-12-28', title: 'Copy a column with one click', text: 'Click a column name to copy its values, or double-click to select the column. It works in the sheet and in the column list, and copies only the rows in view.' },
  { id: 'cleaner-sheet', date: '2026-12-28', title: 'More room for your sheet', text: 'The bar at the bottom is gone. Copy and Convert are now at the top, with Clean, Calculate, Summarize, Pull out and Recipes under Tools. The column list has a close button and stays closed until you want it back. The header row, Reset widths and Reset order are in Settings.' },
  {
    id: 'paste-json',
    date: '2026-12-23',
    title: 'Paste a table, or open JSON',
    text: 'Copy cells from Excel, Google Sheets or a web page and press Ctrl+V anywhere on the page, or use Paste a table. JSON and JSON Lines files open too: nested fields become columns, and lists of records get their own tab.',
  },
  { id: 'one-file', date: '2026-12-23', title: 'Take Excleysis with you', text: 'Download the whole app as one file from the start page. Double-click it to open it in your browser, with nothing to install and no internet needed. You can pass it on to other people too.' },
  { id: 'side-by-side', date: '2026-12-23', title: 'See several files at once', text: 'Open or drop a few files together and they appear side by side, up to four at a time. Opening another file now keeps the ones you have, and the Side by side button shows them together.' },
  { id: 'wrap-text', date: '2026-12-23', title: 'Wrap text', text: 'Press Wrap text above the sheet to read long cells without opening them. Each row grows to fit its own text, up to 20 lines. Settings can limit it to fewer.' },
  { id: 'settings', date: '2026-12-23', title: 'Settings for the sheet', text: 'Press Settings above the sheet to change row spacing, column width, text size and gridlines, wrap long text, freeze the first columns, shade every other row, or show negative numbers in red. Tight rows is in there now.' },
  { id: 'column-order', date: '2026-12-23', title: 'Reorder columns', text: 'Drag a column by its name to move it, or use Move left and Move right in its menu. What you copy or convert follows the same order.' },
  { id: 'column-widths', date: '2026-12-23', title: 'Change column widths', text: 'Drag the edge beside a column name to make the column wider or narrower, or double-click it to fit the text. Reset widths puts them all back.' },
  {
    id: 'syntax-colors',
    date: '2026-12-23',
    title: 'Colored previews',
    text: 'Converted data now has syntax highlighting. Names, text, numbers and tags each have their own color, the same in every format.',
    sample: { text: '{ "Region": "West", "Revenue": 1200.5, "Paid": true }', format: 'json' },
  },
  { id: 'cell-reader', date: '2026-12-23', title: 'Read long cells', text: 'Rest the pointer on a cell that is cut off to see more, or click it to open the full text and copy it.' },
  { id: 'more-exports', date: '2026-12-23', title: 'More export choices', text: 'Convert to XML, YAML or an HTML table, write SQL for your own database with CREATE TABLE, and turn names like address.city into nested objects.' },
  { id: 'flip', date: '2026-12-23', title: 'Flip wide sheets', text: 'Press Flip above the sheet to list column names down the side and read each row from top to bottom.' },
  { id: 'calculate', date: '2026-12-23', title: 'Calculate, summarize and look up', text: 'Add worked-out columns, group rows like a pivot table, and bring in values from another sheet or file.' },
  { id: 'clean', date: '2026-12-23', title: 'Clean up columns', text: 'Fix spaces, case, dates, blanks and duplicates. You see before and after first, and every change can be undone.' },
  { id: 'install', date: '2026-12-23', title: 'Install it and work offline', text: 'Add Excleysis from your browser menu to open it like any other app, even without a connection.' },
  { id: 'themes', date: '2026-12-23', title: 'Light and dark', text: 'The page follows your device, or you can pick a theme with the button at the top.' },
  { id: 'recipes', date: '2026-12-23', title: 'Recipes', text: 'Save a selection from the Convert panel and repeat it on the next file.' },
]

const KEY = 'excleysis.news.v1'

/** Items added since `seen`, the newest id shown last time. Someone who has never looked gets only the latest one. */
export function unread(news: NewsItem[], seen: string | null): string[] {
  const at = news.findIndex((n) => n.id === seen)
  return news.slice(0, at < 0 ? 1 : at).map((n) => n.id)
}

export function unreadNews(): string[] {
  try {
    return unread(NEWS, localStorage.getItem(KEY))
  } catch {
    // With storage off the mark could never be cleared, so it is not shown.
    return []
  }
}

export function markNewsRead() {
  try {
    localStorage.setItem(KEY, NEWS[0].id)
  } catch {
    // Storage can be off in private windows.
  }
}
