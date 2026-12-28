import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { expect, test as base, type Page } from '@playwright/test'
import * as XLSX from 'xlsx'

// Every test also proves that the page raises no errors and contacts no other site.
const test = base.extend<{ page: Page }>({
  page: async ({ page, baseURL }, use) => {
    const problems: string[] = []
    page.on('pageerror', (e) => problems.push(e.message))
    page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
    page.on('request', (r) => /^https?:/.test(r.url()) && new URL(r.url()).origin !== new URL(baseURL!).origin && problems.push(`Outside request: ${r.url()}`))
    await page.goto('./')
    await use(page)
    expect(problems).toEqual([])
  },
})

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const pickColumn = (page: Page, name: string) => page.getByLabel('Columns', { exact: true }).getByRole('checkbox', { name: `Select ${name}`, exact: true }).click()
const tool = async (page: Page, name: string) => {
  await button(page, 'Tools').click()
  await page.getByRole('dialog', { name: 'Tools' }).getByRole('button', { name, exact: true }).click()
}
const selection = (page: Page) => page.getByLabel('Selection', { exact: true })
const upload = (page: Page, name: string, buffer: Buffer) => page.locator('input[type=file]').setInputFiles({ name, mimeType: 'application/octet-stream', buffer })

function workbook(): Buffer {
  const sheet = XLSX.utils.aoa_to_sheet([['Regional report'], [], ['Region', 'When', 'Revenue'], ['West', 46000, 1200.5], ['East', 46001, 300], ['West', 46002, 88]])
  for (const r of [4, 5, 6]) {
    sheet[`B${r}`].z = 'dd mmm yyyy'
    sheet[`C${r}`].z = '$#,##0.00'
  }
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, sheet, 'Report')
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Key', 'Label'], ['a', 'First']]), 'Lookup')
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })
}

test('picks, filters and converts sample data', async ({ page }) => {
  await button(page, 'Try sample data').click()
  for (const name of ['Region', 'Product', 'Revenue']) await pickColumn(page, name)
  await expect(selection(page)).toContainText('3 columns, 2,000 rows')
  await page.getByRole('cell', { name: 'West', exact: true }).getByRole('button').first().click()
  await expect(selection(page)).toContainText('3 columns, 516 rows')

  await button(page, 'Pick row 3').click()
  await expect(selection(page)).toContainText('3 columns, 1 row')
  await button(page, 'Convert').click()
  await page.getByLabel('Name for Revenue').fill('total')
  await page.getByRole('combobox', { name: 'Names' }).selectOption('camel')

  const downloading = page.waitForEvent('download')
  await button(page, 'Download .json').click()
  const rows = JSON.parse(await readFile(await (await downloading).path(), 'utf8'))
  expect(rows).toEqual([{ region: 'West', product: expect.any(String), total: expect.any(Number) }])

  await page.getByRole('dialog').getByRole('button', { name: 'Copy', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText('Copied 1 row')
  expect(JSON.parse(await page.evaluate(() => navigator.clipboard.readText()))).toEqual(rows)
})

test('writes SQL for a chosen database, nested JSON and an HTML page', async ({ page }) => {
  await button(page, 'Try sample data').click()
  for (const name of ['Region', 'Units']) await pickColumn(page, name)
  await button(page, 'Convert').click()
  const preview = page.getByLabel('Preview')

  await button(page, 'SQL').click()
  await page.getByRole('combobox', { name: 'Database' }).selectOption('mysql')
  await expect(preview).toContainText('`Region` TEXT NOT NULL,')
  await expect(preview).toContainText('`Units` INT NOT NULL')
  await expect(preview).toContainText('INSERT INTO `')

  await page.getByLabel('Name for Region').fill('place.region')
  await button(page, 'JSON').click()
  await page.getByLabel('Nest names with dots').check()
  await expect(preview).toContainText('"place": {')

  await button(page, 'HTML table').click()
  const downloading = page.waitForEvent('download')
  await button(page, 'Download .html').click()
  const html = await readFile(await (await downloading).path(), 'utf8')
  expect(html).toMatch(/^<!DOCTYPE html>[\s\S]*<meta charset="utf-8">[\s\S]*<th>place\.region<\/th><th style="text-align: right">Units<\/th>/)
})

test('opens a real workbook and exports Excel', async ({ page }) => {
  await upload(page, 'report.xlsx', workbook())
  await expect(page.getByRole('cell', { name: '$1,200.50' })).toBeVisible()
  await button(page, 'Settings').click()
  const header = page.getByLabel('Headers in row')
  await expect(header).toHaveValue('3')
  // A press outside keeps what was typed.
  await header.fill('4')
  await page.locator('.count').click()
  await expect(page.locator('.count')).toHaveText('2 rows')
  await button(page, 'Settings').click()
  await header.fill('3')
  await header.press('Enter')
  await expect(page.locator('.count')).toHaveText('3 rows')
  await page.keyboard.press('Escape')

  await button(page, 'Sort and filter When').click()
  await page.getByLabel('From').fill('2025-12-10')
  await page.keyboard.press('Escape')
  await expect(page.getByText('2 of 3 rows')).toBeVisible()

  await button(page, 'Convert').click()
  await button(page, 'Excel').click()
  const downloading = page.waitForEvent('download')
  await button(page, 'Download .xlsx').click()
  const book = XLSX.read(await readFile(await (await downloading).path()))
  expect(XLSX.utils.sheet_to_csv(book.Sheets[book.SheetNames[0]])).toBe('Region,When,Revenue\nEast,10 Dec 2025,$300.00\nWest,11 Dec 2025,$88.00')

  await button(page, 'Close').click()
  await button(page, 'Lookup').click()
  await expect(page.getByRole('cell', { name: 'First' })).toBeVisible()
})

test('opens a table pasted anywhere on the page', async ({ page }) => {
  // What Excel and Google Sheets put on the clipboard: tab-separated text, with HTML beside it.
  await page.evaluate(() => {
    const data = new DataTransfer()
    data.setData('text/plain', 'City\tPeople\tCode\r\nPune\t"7,100"\t00123\r\nGoa\t300\t00456\r\n')
    data.setData('text/html', '<table><tr><td>ignored</td></tr></table>')
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(page.getByRole('heading', { name: 'Pasted table.tsv' })).toBeVisible()
  await expect(page.getByRole('cell', { name: '00123' })).toBeVisible()
  await pickColumn(page, 'People')
  await expect(selection(page)).toContainText('People: sum 7,400')

  // A paste into the search box stays there.
  await page.getByLabel('Find in sheet').focus()
  await page.evaluate(() => {
    const data = new DataTransfer()
    data.setData('text/plain', 'a\tb\n1\t2')
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(page.getByRole('cell', { name: '00123' })).toBeVisible()
})

test('opens text typed into the paste panel', async ({ page }) => {
  await button(page, 'Paste a table').click()
  const panel = page.getByRole('dialog', { name: 'Paste a table' })
  await expect(panel.getByLabel('Pasted data')).toBeFocused()
  await panel.getByLabel('Pasted data').fill('Name,Score\nAnn,9\nBo,7')
  await panel.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(panel).toBeHidden()
  await expect(page.getByRole('cell', { name: 'Ann' })).toBeVisible()
  await expect(page.getByText('2 rows', { exact: true })).toBeVisible()
})

test('opens JSON with nested fields as columns and lists as tabs', async ({ page }) => {
  const orders = [
    { id: 'A1', customer: { name: 'Ann', address: { city: 'Pune' } }, tags: ['gift', 'rush'], lines: [{ sku: 'desk', qty: 1 }, { sku: 'lamp', qty: 2 }] },
    { id: 'B2', customer: { name: 'Bo', address: { city: 'Goa' } }, lines: [{ sku: 'chair', qty: 4 }] },
  ]
  await upload(page, 'orders.json', Buffer.from(JSON.stringify(orders)))
  await expect(page.getByLabel('Columns', { exact: true }).getByRole('button', { name: 'customer.address.city' }).first()).toBeVisible()
  await expect(page.getByRole('cell', { name: 'gift, rush' })).toBeVisible()

  await button(page, 'lines').click()
  await expect(page.getByRole('cell', { name: 'chair' })).toBeVisible()
  await expect(page.getByText('3 rows', { exact: true })).toBeVisible()
  await pickColumn(page, 'qty')
  await expect(selection(page)).toContainText('qty: sum 7')

  await upload(page, 'events.jsonl', Buffer.from('{"level":"info","ms":3}\n{"level":"warn","ms":12}\n'))
  await expect(page.getByRole('cell', { name: 'warn' })).toBeVisible()
})

test('flips a wide sheet so it reads top to bottom', async ({ page }) => {
  const names = Array.from({ length: 60 }, (_, i) => `Field ${i + 1}`)
  const lines = [names, ...Array.from({ length: 300 }, (_, r) => names.map((_name, c) => `r${r + 1}c${c + 1}`))]
  await upload(page, 'wide.csv', Buffer.from(lines.map((l) => l.join(',')).join('\n')))
  await button(page, 'Flip').click()
  const sheet = page.getByRole('table', { name: 'Sheet, flipped' })
  const box = async (role: 'cell' | 'rowheader', name: string | RegExp) => (await sheet.getByRole(role, { name, exact: true }).boundingBox())!
  const name = await box('rowheader', /^Field 1 /)
  const first = await box('cell', 'r1c1')
  const below = await box('cell', 'r1c2')
  const beside = await box('cell', 'r2c1')
  expect([first.y, below.x, beside.y]).toEqual([name.y, first.x, first.y])
  expect(below.y).toBeGreaterThan(first.y)
  expect(beside.x).toBeGreaterThan(first.x)

  // Picking a column from the list scrolls down to it, and the far end of the rows can be reached.
  await pickColumn(page, 'Field 60')
  await expect(sheet.getByRole('cell', { name: 'r1c60', exact: true })).toBeInViewport()
  await sheet.evaluate((el) => (el.scrollLeft = el.scrollWidth))
  await expect(sheet.getByRole('cell', { name: 'r300c60', exact: true })).toBeInViewport({ ratio: 1 })
  await expect(sheet.getByRole('rowheader', { name: /^Field 60 / })).toBeInViewport({ ratio: 1 })

  // The menu fits on screen even from the lowest name.
  await button(page, 'Sort and filter Field 60').click()
  await expect(button(page, 'Look it up elsewhere')).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')

  await button(page, 'Pick row 300').click()
  await expect(selection(page)).toContainText('1 column, 1 row')
  await sheet.getByRole('button', { name: 'r300c60', exact: true }).click()
  await expect(page.locator('.count')).toHaveText('1 of 300 rows')
  await button(page, 'Flip').click()
  await expect(page.getByRole('table', { name: 'Sheet', exact: true })).toBeVisible()
  await expect(selection(page)).toContainText('1 column, 1 row')
})

test('changes column widths by dragging, double-clicking and keyboard', async ({ page }) => {
  const long = 'A sentence that is much longer than the widest column a sheet starts with'
  await upload(page, 'widths.csv', Buffer.from(`Id,Note,City\n1,${long},Oslo\n2,Short,Rome`))
  const edge = (name: string) => page.getByRole('separator', { name: `Width of ${name}` })
  const box = async (name: string) => (await page.getByRole('cell', { name, exact: true }).boundingBox())!
  const drag = async (by: number) => {
    const at = (await edge('Note').boundingBox())!
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
    await page.mouse.down()
    await page.mouse.move(at.x + at.width / 2 + by, at.y + 200, { steps: 5 })
  }
  const [note, city] = [await box(long), await box('Oslo')]

  await drag(-150)
  expect((await box(long)).width).toBe(note.width - 150)
  await page.keyboard.press('Escape')
  expect((await box(long)).width).toBe(note.width)
  await page.mouse.up()
  await button(page, 'Settings').click()
  await expect(button(page, 'Reset widths')).toBeHidden()
  await page.keyboard.press('Escape')

  await drag(-150)
  await page.mouse.up()
  expect((await box(long)).width).toBe(note.width - 150)
  // The next column moves over but keeps its size, and dragging does not pick or sort anything.
  expect(await box('Oslo')).toEqual({ ...city, x: city.x - 150 })
  await expect(selection(page)).toContainText('double-click to select it')

  // Widths outlast a flip.
  await button(page, 'Flip').click()
  await button(page, 'Flip').click()
  expect((await box(long)).width).toBe(note.width - 150)

  await edge('Note').dblclick()
  const text = page.getByRole('cell', { name: long }).getByRole('button')
  expect(await text.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  const fitted = (await box(long)).width
  expect(fitted).toBeGreaterThan(note.width - 150)

  await edge('Note').press('ArrowRight')
  expect((await box(long)).width).toBe(fitted + 16)
  await edge('Note').press('Enter')
  expect((await box(long)).width).toBe(fitted)

  await button(page, 'Settings').click()
  await button(page, 'Reset widths').click()
  expect(await box(long)).toEqual(note)
  await expect(button(page, 'Reset widths')).toBeHidden()
})

test('reorders columns by dragging and from the menu', async ({ page }) => {
  const names = Array.from({ length: 30 }, (_, i) => `F${i + 1}`)
  await upload(page, 'order.csv', Buffer.from([names, names.map((n) => `${n} value`)].map((l) => l.join(',')).join('\n')))
  const name = (n: string) => page.locator('.head-name').getByText(n, { exact: true })
  const inRail = () => page.locator('.rail-name').allTextContents()
  const grab = async (n: string) => {
    const at = (await name(n).boundingBox())!
    await page.mouse.move(at.x + 20, at.y + 20)
    await page.mouse.down()
    return at
  }
  const over = async (n: string) => {
    const at = (await name(n).boundingBox())!
    await page.mouse.move(at.x + 5, at.y + 20, { steps: 5 })
  }

  // Escape calls it off.
  await grab('F4')
  await over('F2')
  await expect(page.locator('.drop-line')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.drop-line')).toBeHidden()
  await page.mouse.up()
  expect(await inRail()).toEqual(names)

  await grab('F4')
  await over('F2')
  await page.mouse.up()
  const moved = ['F1', 'F4', 'F2', 'F3', ...names.slice(4)]
  expect(await inRail()).toEqual(moved)
  // The drag does not highlight the column, but a plain click still does.
  await expect(selection(page)).toContainText('double-click to select it')
  await button(page, 'Copy').click()
  await expect(page.locator('.toast')).toHaveText('Copied 30 columns, 1 row')
  expect((await page.evaluate(() => navigator.clipboard.readText())).split('\n')[0].split('\t')).toEqual(moved)
  await name('F2').dblclick()
  await expect(selection(page)).toContainText('1 column')

  // Holding a column at the side scrolls the sheet, right to the last column.
  const start = await grab('F1')
  await page.mouse.move(1270, start.y + 20, { steps: 5 })
  await expect(name('F30')).toBeInViewport({ ratio: 1 })
  await expect.poll(() => page.locator('.grid').evaluate((el) => el.scrollLeft + el.clientWidth >= el.scrollWidth - 1)).toBe(true)
  await page.mouse.up()
  expect(await inRail()).toEqual([...moved.slice(1), 'F1'])

  await button(page, 'Sort and filter F1').click()
  await expect(button(page, 'Move right')).toBeDisabled()
  await button(page, 'Move left').click()
  await button(page, 'Move left').click()
  await page.keyboard.press('Escape')
  expect((await inRail()).slice(-3)).toEqual(['F1', 'F29', 'F30'])

  await button(page, 'Settings').click()
  await button(page, 'Reset order').click()
  expect(await inRail()).toEqual(names)
  await expect(button(page, 'Reset order')).toBeHidden()
})

test('copies a column with one click and selects it with two', async ({ page }) => {
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText())
  const name = (n: string) => page.locator('.head-name').getByText(n, { exact: true })
  const toast = page.locator('.toast')
  await upload(page, 'people.csv', Buffer.from('Name,City\nAnn,Pune\nBo,Goa\nCy,Pune'))
  await name('Name').click()
  await expect(toast).toHaveText('Copied 3 values from Name')
  expect(await clipboard()).toBe('Ann\nBo\nCy')
  await expect(page.getByRole('columnheader', { name: 'Name' })).toHaveAttribute('aria-selected', 'false')

  // Selecting leaves the clipboard alone, even after the wait for a second click is over.
  await name('City').dblclick()
  await expect(selection(page)).toContainText('1 column, 3 rows')
  await page.waitForTimeout(400)
  expect(await clipboard()).toBe('Ann\nBo\nCy')
  await name('City').dblclick()
  await expect(selection(page)).not.toContainText('1 column')

  // Only the rows in view are copied, and the column list works the same way.
  await page.getByRole('cell', { name: 'Pune' }).first().getByRole('button').click()
  const list = page.getByLabel('Columns', { exact: true })
  await list.getByRole('button', { name: 'Name' }).click()
  await expect(toast).toHaveText('Copied 2 values from Name')
  expect(await clipboard()).toBe('Ann\nCy')
  await list.getByRole('button', { name: 'Name' }).dblclick()
  await expect(selection(page)).toContainText('1 column, 2 rows')
  await button(page, 'Clear selection').click()

  // The keyboard and the menu can do both, and so can a flipped sheet.
  await name('City').press('Enter')
  await expect(toast).toHaveText('Copied 2 values from City')
  await button(page, 'Sort and filter Name').click()
  await button(page, 'Select').click()
  await page.keyboard.press('Escape')
  await expect(selection(page)).toContainText('1 column, 2 rows')
  await button(page, 'Flip').click()
  await name('Name').click()
  await expect(toast).toHaveText('Copied 2 values from Name')
})

test('closes the column list and remembers it', async ({ page }) => {
  const list = page.getByLabel('Columns', { exact: true })
  await button(page, 'Try sample data').click()
  await button(page, 'Close column list').click()
  await expect(list).toBeHidden()
  await page.reload()
  await button(page, 'Try sample data').click()
  await expect(page.getByRole('table')).toBeVisible()
  await expect(list).toBeHidden()
  await button(page, 'Columns').click()
  await expect(list).toBeVisible()

  // On a phone it would cover the sheet, so it waits to be asked for.
  await page.setViewportSize({ width: 390, height: 800 })
  await expect(list).toBeHidden()
  await button(page, 'Columns').click()
  await button(page, 'Close column list').click()
  await expect(list).toBeHidden()
})

test('shows long text on hover and opens it on click', async ({ page }) => {
  const note = `First line of a note that is far too long for one cell.\n${'More detail. '.repeat(200)}The end.`
  await upload(page, 'notes.csv', Buffer.from(`Id,Note\n1,"${note}"\n2,Short\n3,Other`))
  const long = page.getByRole('cell', { name: /^First line/ }).getByRole('button')

  await long.hover()
  const tip = page.getByRole('tooltip')
  await expect(tip).toContainText('Note, row 1')
  await expect(tip).toContainText('First line of a note')
  await expect(tip).toBeInViewport({ ratio: 1 })

  await long.click()
  await expect(tip).toBeHidden()
  const reader = page.getByRole('dialog', { name: 'Note, row 1' })
  await expect(reader).toBeInViewport({ ratio: 1 })
  expect(await reader.getByRole('document').evaluate((el) => el.textContent)).toBe(note)
  await expect(page.getByRole('status').first()).toHaveText('3 rows')
  await reader.getByRole('button', { name: 'Copy text' }).click()
  await expect(reader.getByRole('button', { name: 'Copied' })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(note)
  await page.keyboard.press('Escape')
  await expect(reader).toBeHidden()
  await expect(long).toBeFocused()

  // The filter chip stays one line tall however long the value is.
  await long.click()
  await reader.getByRole('button', { name: 'Keep matching rows' }).click()
  await expect(page.getByRole('status').first()).toHaveText('1 of 3 rows')
  const chip = page.locator('.chip')
  expect(await chip.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true)
  await chip.click()

  // Text that fits still filters at once.
  await page.getByRole('cell', { name: 'Short', exact: true }).getByRole('button').click()
  await expect(reader).toBeHidden()
  await expect(page.getByRole('status').first()).toHaveText('1 of 3 rows')
})

for (const theme of ['light', 'dark'] as const) {
  test(`keeps the hover card and cell reader readable in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await upload(page, 'notes.csv', Buffer.from(`Id,Note\n1,"${'A long note. '.repeat(40)}"`))
    const long = page.getByRole('cell', { name: /^A long note/ }).getByRole('button')
    await long.hover()
    await expect(page.getByRole('tooltip')).toBeVisible()
    expect(await page.evaluate(lowContrast, ['.tip strong', '.tip p', '.tip small'])).toEqual([])
    await long.click()
    expect(await page.evaluate(lowContrast, ['.reader strong', '.reader small', '.reader-text', '.reader .outline', '.reader .plain'])).toEqual([])
  })
}

test('lets people try highlighting before opening a file', async ({ page }) => {
  const demo = page.getByLabel('Try it: highlight a column')
  await expect(demo).toContainText('{ "Region": "North", "Revenue": 345 }')
  await button(page, 'Highlight Revenue').click()
  await button(page, 'Highlight Product').click()
  await expect(demo).toContainText('{ "Region": "North", "Product": "Desk lamp" }')
})

test('gives repeated values the same color in the sidebar and the filter menu', async ({ page }) => {
  await button(page, 'Try sample data').click()
  const colors = (all: Element[]) => all.map((el) => getComputedStyle(el).backgroundColor)
  const region = page.locator('.rail-item', { hasText: 'Region' }).locator('.bars i')
  await expect(region).toHaveCount(4)
  const bars = await region.evaluateAll(colors)
  expect(new Set(bars).size).toBe(4)
  await button(page, 'Sort and filter Region').click()
  expect(await page.getByRole('dialog').locator('.dot').evaluateAll(colors)).toEqual(bars)
})

test('explains a broken file', async ({ page }) => {
  await upload(page, 'broken.xlsx', Buffer.from('504b0304aaaa', 'hex'))
  await expect(page.getByRole('alert')).toContainText('Could not open broken.xlsx')
})

test('explains broken JSON', async ({ page }) => {
  await upload(page, 'broken.jsonl', Buffer.from('{"a":1}\n{"a":'))
  await expect(page.getByRole('alert')).toContainText('Could not open broken.jsonl: Line 2 is not valid JSON')
})

test('fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await button(page, 'Try sample data').click()
  await expect(page.getByRole('table')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  // The buttons beside the sheet tabs must leave them room.
  expect((await page.getByLabel('Sheets').boundingBox())!.width).toBeGreaterThan(50)
})

const themeButton = (page: Page) => page.getByRole('button', { name: /^Theme:/ })
const background = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
const LIGHT_BG = 'rgb(250, 252, 249)'
const DARK_BG = 'rgb(33, 42, 38)'

test('follows the system theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  expect(await background(page)).toBe(LIGHT_BG)
  await page.emulateMedia({ colorScheme: 'dark' })
  expect(await background(page)).toBe(DARK_BG)
  await expect(themeButton(page)).toHaveAccessibleName('Theme: Match system. Switch to Light')
})

test('remembers a picked theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await themeButton(page).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect(await background(page)).toBe(DARK_BG)

  // The pick survives a reload, and the app screen offers the same switch.
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect(await background(page)).toBe(DARK_BG)
  await button(page, 'Try sample data').click()
  await expect(themeButton(page)).toHaveAccessibleName('Theme: Dark. Switch to Light')

  await themeButton(page).click()
  expect(await background(page)).toBe(LIGHT_BG)
  await themeButton(page).click()
  await expect(page.locator('html')).not.toHaveAttribute('data-theme')
  expect(await page.evaluate(() => localStorage.getItem('excleysis-theme'))).toBeNull()
})

// Checks text against the first solid background behind it.
function lowContrast(selectors: string[]): string[] {
  const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number)
  const luminance = (c: number[]) => {
    const [r, g, b] = c.slice(0, 3).map((n) => {
      const v = n / 255
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const bad: string[] = []
  for (const selector of selectors) {
    const el = document.querySelector(selector)
    if (!el) {
      bad.push(`${selector}: missing`)
      continue
    }
    let back: number[] = []
    for (let node: Element | null = el; node; node = node.parentElement) {
      const c = rgb(getComputedStyle(node).backgroundColor)
      if (c.length === 3 || c[3] === 1) {
        back = c
        break
      }
    }
    if (!back.length) back = rgb(getComputedStyle(document.body).backgroundColor)
    const [hi, lo] = [luminance(rgb(getComputedStyle(el).color)), luminance(back)].sort((a, b) => b - a)
    const ratio = (hi + 0.05) / (lo + 0.05)
    if (ratio < 4.5) bad.push(`${selector}: ${ratio.toFixed(2)}`)
  }
  return bad
}

for (const [theme, system] of [['light', 'dark'], ['dark', 'light']] as const) {
  test(`keeps every screen readable in the ${theme} theme`, async ({ page }) => {
    // The picked theme wins over the opposite system setting.
    await page.emulateMedia({ colorScheme: system })
    await page.evaluate((t) => localStorage.setItem('excleysis-theme', t), theme)
    await page.reload()
    expect(await background(page)).toBe(theme === 'dark' ? DARK_BG : LIGHT_BG)
    expect(await page.evaluate(lowContrast, ['.welcome h1', '.welcome p', '.welcome .quiet', '.welcome .quiet a', '.solid.big', '.outline.big'])).toEqual([])

    await button(page, 'Try sample data').click()
    await pickColumn(page, 'Region')
    await button(page, 'Pick row 3').click()
    const sheet = ['.top h1', '.tab.on button', '.count', '.chip', '.rail-name', '.rail-about', '.head-name', '.head.picked .head-name', '.cell', '.cell.picked', '.row.picked .gutter', '.selection strong', '.selection span', '.status .link', '.tools .plain', '.tools .outline', '.tools .solid']
    expect(await page.evaluate(lowContrast, sheet)).toEqual([])

    await button(page, 'Flip').click()
    expect(await page.evaluate(lowContrast, ['.flipped .corner', '.record button', '.record.picked button', '.flipped .head-name', '.flipped .head.picked .head-name', '.flipped .cell', '.flipped .cell.picked', '.flipped .cell.both'])).toEqual([])

    await button(page, 'Sort and filter Region').click()
    expect(await page.evaluate(lowContrast, ['.menu .segments button', '.menu-list span', '.menu-list small'])).toEqual([])
    await page.keyboard.press('Escape')

    await button(page, 'Convert').click()
    expect(await page.evaluate(lowContrast, ['.convert h2', '.formats button[aria-pressed="true"]', '.fields .field-name', '.options label', '.output pre', '.output footer span'])).toEqual([])
    await button(page, 'SQL').click()
    expect(await page.evaluate(lowContrast, ['name', 'string', 'tag'].map((k) => `.output pre .code-${k}`))).toEqual([])
    await button(page, 'JSON').click()
    await button(page, 'Save as recipe').click()
    expect(await page.evaluate(lowContrast, ['.save label', '.save p'])).toEqual([])
    await button(page, 'Close').click()

    await tool(page, 'Recipes')
    expect(await page.evaluate(lowContrast, ['.recipe-on', '.recipes-empty h3', '.recipes-empty p'])).toEqual([])
    await button(page, 'Close').click()

    await button(page, 'Paste').click()
    expect(await page.evaluate(lowContrast, ['.paste h2', '.paste > p', '.paste textarea', '.paste footer span', '.paste .outline'])).toEqual([])
  })
}

for (const theme of ['light', 'dark'] as const) {
  test(`shows what is new until it is seen, in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    const corner = (await themeButton(page).boundingBox())!
    expect(corner.y).toBeLessThan(20)
    expect(corner.x).toBeGreaterThan(1200)
    await button(page, "What's new (1 unread)").click()
    const panel = page.getByRole('dialog', { name: "What's new" })
    await expect(panel.getByText('New', { exact: true })).toHaveCount(1)
    expect(await page.evaluate(lowContrast, ['.news h2', '.news time', '.news h3', '.news-tag', '.news p', ...['name', 'string', 'number', 'literal'].map((k) => `.news .code-${k}`)])).toEqual([])
    await button(page, 'Close').click()
    await expect(panel).toBeHidden()
    await expect(button(page, "What's new")).toBeVisible()

    // Still read after a reload, and reachable while a sheet is open.
    await page.reload()
    await button(page, 'Try sample data').click()
    await button(page, "What's new").click()
    await expect(panel).toBeVisible()
  })
}

test('saves a recipe and repeats it on another file', async ({ page }) => {
  const recipes = page.getByRole('dialog', { name: 'Recipes' })
  await upload(page, 'september.csv', Buffer.from('Region,Product,Revenue\nWest,Desk,30\nEast,Desk,20\nWest,Lamp,10'))
  await pickColumn(page, 'Product')
  await pickColumn(page, 'Revenue')
  await page.getByRole('cell', { name: 'West', exact: true }).getByRole('button').first().click()
  await button(page, 'Convert').click()
  await page.getByLabel('Name for Revenue').fill('total')
  await button(page, 'Save as recipe').click()
  await page.getByLabel('Recipe name').fill('Monthly West')
  await button(page, 'Save').click()
  await expect(page.getByText('Saved “Monthly West”')).toBeVisible()

  // A reload proves the recipe outlives the page. This file has moved columns, and one is renamed.
  await page.reload()
  await upload(page, 'october.csv', Buffer.from('revenue,Item,Region\n70,Chair,West\n5,Desk,East'))
  await tool(page, 'Recipes')
  await expect(recipes).toContainText('Product is missing')
  await expect(recipes.getByRole('button', { name: 'Download .json' })).toBeDisabled()
  await recipes.getByRole('combobox').selectOption({ label: 'Use Item' })
  await expect(recipes.getByLabel('Preview')).toContainText('"total": 70')

  const downloading = page.waitForEvent('download')
  await recipes.getByRole('button', { name: 'Download .json' }).click()
  const file = await downloading
  expect(file.suggestedFilename()).toBe('Monthly West.json')
  expect(JSON.parse(await readFile(await file.path(), 'utf8'))).toEqual([{ Product: 'Chair', total: 70 }])

  await recipes.getByRole('button', { name: 'Show in sheet' }).click()
  await expect(page.getByText('1 of 2 rows')).toBeVisible()

  await tool(page, 'Recipes')
  await recipes.getByRole('button', { name: 'Delete recipe' }).click()
  await recipes.getByRole('button', { name: 'Delete “Monthly West”' }).click()
  await expect(recipes).toContainText('No recipes yet')
})

test('cleans columns, undoes it, and repeats it from a recipe', async ({ page }) => {
  const clean = page.getByRole('dialog', { name: 'Clean' })
  const messy = 'Name,Pay\n  ann lee ,"$1,200.50"\nbo roe,$30\nbo roe,$30\n'
  await upload(page, 'messy.csv', Buffer.from(messy))
  await tool(page, 'Clean')
  await expect(clean).toContainText('Will change 1 cell.')
  await clean.getByRole('button', { name: 'Apply' }).click()
  await expect(clean.getByRole('status')).toHaveText('Changed 1 cell.')
  await expect(clean.getByRole('button', { name: 'Apply' })).toBeDisabled()
  await clean.getByRole('button', { name: 'Remove duplicates' }).click()
  await expect(clean.getByLabel('Preview')).toContainText('Row 3: bo roe, $30')
  await clean.getByRole('button', { name: 'Apply' }).click()
  await clean.getByRole('button', { name: 'Undo' }).click()
  await expect(clean).toContainText('Undid: Remove duplicate rows, all columns.')
  await clean.getByRole('button', { name: 'Apply' }).click()
  await clean.getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('.count')).toHaveText('2 rows')

  await button(page, 'Sort and filter Pay').click()
  await button(page, 'Clean this column').click()
  await clean.getByRole('button', { name: 'Turn into numbers' }).click()
  await clean.getByRole('button', { name: 'Apply' }).click()
  await clean.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('cell', { name: '1200.5', exact: true })).toBeVisible()
  await button(page, 'Undo change').click()
  await expect(page.getByRole('cell', { name: '$1,200.50' })).toBeVisible()

  await button(page, 'Convert').click()
  await button(page, 'Save as recipe').click()
  await page.getByLabel('Recipe name').fill('Tidy')
  await button(page, 'Save').click()
  await page.reload()
  await upload(page, 'next.csv', Buffer.from(messy))
  await tool(page, 'Recipes')
  await button(page, 'Show in sheet').click()
  await expect(page.locator('.count')).toHaveText('2 rows')
  await expect(page.getByRole('cell', { name: 'ann lee', exact: true })).toBeVisible()
  await button(page, 'Undo change').click()
  await expect(page.locator('.count')).toHaveText('3 rows')
})

for (const theme of ['light', 'dark'] as const) {
  test(`keeps the Clean panel readable in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await button(page, 'Try sample data').click()
    await tool(page, 'Clean')
    await page.getByRole('dialog').getByRole('button', { name: 'Change case' }).click()
    // The preview is drawn a moment after the choice.
    await expect(page.getByRole('columnheader', { name: 'After' })).toBeVisible()
    expect(await page.evaluate(lowContrast, ['.clean-list h3', '.clean-list button', '.clean-list button[aria-current]', '.clean-about', '.options label', '.examples th', '.examples td span', '.examples td:last-child span', '.output footer span'])).toEqual([])
  })
}

test('opens and reads files offline', async ({ page, context }) => {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => null))
  await context.setOffline(true)
  await page.reload()
  await upload(page, 'report.xlsx', workbook())
  await expect(page.getByRole('cell', { name: '$1,200.50' })).toBeVisible()
  expect(await page.evaluate(() => document.fonts.check('16px "IBM Plex Sans Variable"'))).toBe(true)
})

test('downloads as one file that works when opened from disk', async ({ page, context }, info) => {
  const link = page.getByRole('link', { name: 'Download it as one file' })
  const downloading = page.waitForEvent('download')
  await link.click()
  const download = await downloading
  expect(download.suggestedFilename()).toBe('Excleysis.html')
  // Alone in a folder with no connection, so anything it still needs from the site would be missing.
  const path = info.outputPath('Excleysis.html')
  await download.saveAs(path)
  await context.setOffline(true)
  const requests: string[] = []
  page.on('request', (r) => /^(data|blob):/.test(r.url()) || requests.push(r.url()))
  const url = pathToFileURL(path).href
  await page.goto(url)
  await expect(link).toBeHidden()

  await upload(page, 'report.xlsx', workbook())
  await expect(page.getByRole('cell', { name: '$1,200.50' })).toBeVisible()
  expect(await page.evaluate(() => document.fonts.check('16px "IBM Plex Sans Variable"'))).toBe(true)
  await button(page, 'Convert').click()
  await button(page, 'Excel').click()
  const exporting = page.waitForEvent('download')
  await button(page, 'Download .xlsx').click()
  const book = XLSX.read(await readFile(await (await exporting).path()))
  expect(XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]])).toHaveLength(3)
  expect(requests).toEqual([url])
})

test('has a manifest the browser accepts', async ({ page, context }) => {
  const cdp = await context.newCDPSession(page)
  const { errors, data } = await cdp.send('Page.getAppManifest')
  expect(errors).toEqual([])
  const manifest = JSON.parse(data!)
  for (const { src } of manifest.icons) expect((await page.request.get(src)).headers()['content-type']).toBe('image/png')
  const accept = await page.locator('input[type=file]').getAttribute('accept')
  for (const extension of Object.values(manifest.file_handlers[0].accept).flat()) expect(accept!.split(',')).toContain(extension)
})

test('opens a file handed over by the system', async ({ page }) => {
  // Tests cannot use the system's "Open with" menu, so this stands in for what the browser passes on.
  await page.addInitScript(() => {
    const handle = { name: 'cities.csv', getFile: async () => new File(['City,People\nOslo,700'], 'cities.csv') }
    Object.defineProperty(window, 'launchQueue', { value: { setConsumer: (consumer: (launch: object) => void) => consumer({ files: [handle] }) } })
  })
  await page.reload()
  await expect(page.getByRole('heading', { name: 'cities.csv' })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Oslo' })).toBeVisible()
})

test('calculates a column, then summarizes it by group', async ({ page }) => {
  const calculate = page.getByRole('dialog', { name: 'Calculate' })
  const summary = page.getByRole('dialog', { name: 'Summarize' })
  await upload(page, 'sales.csv', Buffer.from('Region,Revenue,Cost\nWest,30,10\nEast,20,5\nWest,12,2'))
  await pickColumn(page, 'Revenue')
  await pickColumn(page, 'Cost')
  await tool(page, 'Calculate')
  await calculate.getByLabel('Calculation').selectOption('-')
  await expect(calculate.getByRole('row', { name: '30 | 10 20' })).toBeVisible()
  await calculate.getByRole('button', { name: 'Apply' }).click()
  await expect(calculate.getByRole('status')).toContainText('Added 1 column.')
  await calculate.getByRole('button', { name: 'Close' }).click()

  await tool(page, 'Summarize')
  await summary.getByLabel('Use Region').selectOption('group')
  await summary.getByLabel('Use Revenue − Cost').selectOption('sum')
  await summary.getByLabel('Use Revenue', { exact: true }).selectOption('')
  await summary.getByLabel('Use Cost', { exact: true }).selectOption('')
  await expect(summary.getByRole('row', { name: 'West 2 30' })).toBeVisible()
  await summary.getByRole('button', { name: 'Open as a tab' }).click()
  await expect(page.getByRole('button', { name: 'By Region', exact: true })).toBeVisible()
  await expect(page.locator('.count')).toHaveText('2 rows')
})

test('looks values up in another sheet, then in another file', async ({ page }) => {
  const lookup = page.getByRole('dialog', { name: 'Look up' })
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Order', 'Customer ID'], ['a', 2], ['b', 1], ['c', 9]]), 'Orders')
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['ID', 'Name'], ['1', 'Ann'], ['2', 'Bo']]), 'Customers')
  await upload(page, 'shop.xlsx', XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }))

  await tool(page, 'Calculate')
  await button(page, 'Look up from another sheet').click()
  await expect(lookup.getByRole('status')).toHaveText('Found 2 of 3 rows. Not found, and left blank: 9.')
  await expect(lookup.getByRole('row', { name: '2 Bo' })).toBeVisible()
  await lookup.getByRole('button', { name: 'Add 1 column' }).click()
  await expect(page.getByRole('cell', { name: 'Bo', exact: true })).toBeVisible()

  await button(page, 'Sort and filter Name').click()
  await button(page, 'Look it up elsewhere').click()
  await lookup.getByLabel('File to look in').setInputFiles({ name: 'cities.csv', mimeType: 'text/csv', buffer: Buffer.from('Who,City\nann ,Oslo\nBO,Pune') })
  await expect(lookup.getByRole('row', { name: 'Bo Pune' })).toBeVisible()
  await lookup.getByRole('button', { name: 'Add 1 column' }).click()
  await expect(page.getByRole('cell', { name: 'Pune' })).toBeVisible()

  // The second file must not replace the first.
  await button(page, 'Customers').click()
  await expect(page.getByRole('cell', { name: 'Ann', exact: true })).toBeVisible()
  await button(page, 'Orders').click()
  await button(page, 'Undo change').click()
  await expect(page.getByRole('cell', { name: 'Pune' })).toBeHidden()
  await button(page, 'Convert').click()
  await button(page, 'Save as recipe').click()
  await expect(page.getByText('Lookups are not saved either.')).toBeVisible()
})

for (const theme of ['light', 'dark'] as const) {
  test(`keeps the Look up panel readable in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await upload(page, 'report.xlsx', workbook())
    await tool(page, 'Calculate')
    await button(page, 'Look up from another sheet').click()
    await expect(page.getByLabel('In its column')).toBeVisible()
    expect(await page.evaluate(lowContrast, ['.lookup-setup label', '.lookup-setup legend', '.lookup-take', '.examples p', '.output footer span'])).toEqual([])
  })
}

const setting = (page: Page, group: string, name: string) => page.getByRole('dialog', { name: 'Settings' }).getByRole('group', { name: group }).getByRole('button', { name, exact: true })

test('changes how the sheet looks and remembers it', async ({ page }) => {
  const note = 'A note that needs more than one line to be read in full. '.repeat(4).trim()
  const names = Array.from({ length: 30 }, (_, i) => `Field ${i + 1}`)
  const lines = [['Id', 'Change', 'Note', ...names], ...Array.from({ length: 200 }, (_, r) => [`id${r + 1}`, r ? r : -5, note, ...names.map((_n, c) => `r${r + 1}c${c + 1}`)])]
  const file = Buffer.from(lines.map((l) => l.join(',')).join('\n'))
  const cell = (name: string) => page.getByRole('cell', { name, exact: true })
  await upload(page, 'wide.csv', file)
  const before = (await cell('id1').boundingBox())!

  await button(page, 'Settings').click()
  await setting(page, 'Row spacing', 'Extra').click()
  expect((await cell('id1').boundingBox())!.height).toBeGreaterThan(before.height + 20)
  await setting(page, 'Freeze first columns', '1').click()
  await setting(page, 'Lines of text in a cell', '3').click()
  await setting(page, 'Gridlines', 'All').click()
  await page.getByLabel('Show negative numbers in red').check()
  await page.getByLabel('Shade every other row').check()
  const wrapped = cell(note).first().getByRole('button')
  expect((await wrapped.boundingBox())!.height).toBeGreaterThan(50)
  expect(await cell('-5').evaluate((el) => getComputedStyle(el).color)).not.toBe(await cell('1').evaluate((el) => getComputedStyle(el).color))

  // Pressing the button again closes the panel rather than opening it twice.
  await button(page, 'Settings').click()
  await expect(page.getByRole('dialog')).toBeHidden()

  // A note that is still cut off after wrapping opens to read instead of filtering.
  await wrapped.click()
  await expect(page.getByRole('dialog', { name: 'Note, row 1' })).toBeVisible()
  await page.keyboard.press('Escape')

  // The settings outlive the page, and the frozen column stays while the rest scrolls to its end.
  await page.reload()
  await upload(page, 'wide.csv', file)
  const sheet = page.getByRole('table', { name: 'Sheet' })
  const start = (await cell('id1').boundingBox())!
  await sheet.evaluate((el) => (el.scrollLeft = el.scrollWidth))
  await expect(cell('r1c30')).toBeInViewport({ ratio: 1 })
  expect((await cell('id1').boundingBox())!.x).toBe(start.x)

  // The same rows stay on screen when their height changes.
  await sheet.evaluate((el) => (el.scrollTop = el.scrollHeight / 2))
  await expect(cell('id101')).toBeInViewport()
  await button(page, 'Settings').click()
  await button(page, 'Reset settings').click()
  // Reset also lets go of the frozen column.
  await expect(cell('id101')).toBeHidden()
  await expect(cell('r101c30')).toBeInViewport()
})

test('wraps text so long cells can be read without opening them', async ({ page }) => {
  const long = 'A note that needs a few lines before all of it can be read. '.repeat(6).trim()
  const rows = Array.from({ length: 300 }, (_, r) => [`id${r + 1}`, r % 2 ? 'Short' : long, r === 2 ? '"First line\nSecond line"' : 'x'])
  await upload(page, 'notes.csv', Buffer.from([['Id', 'Note', 'Other'], ...rows].map((l) => l.join(',')).join('\n')))
  const cell = (name: string) => page.getByRole('cell', { name, exact: true })
  const height = async (name: string) => (await cell(name).boundingBox())!.height
  const hidden = () => page.locator('.cell button').evaluateAll((all) => all.filter((el) => el.scrollHeight > el.clientHeight + 4 || el.parentElement!.scrollHeight > el.parentElement!.clientHeight + 4).length)
  const plain = await height('id1')

  await button(page, 'Wrap text').click()
  await expect(button(page, 'Wrap text')).toHaveAttribute('aria-pressed', 'true')
  expect(await height('id1')).toBeGreaterThan(plain * 2)
  expect(await height('id2')).toBe(plain)
  expect(await hidden()).toBe(0)

  // Making the column wider makes the row shorter.
  const tall = await height('id1')
  const edge = (await page.getByRole('separator', { name: 'Note' }).boundingBox())!
  await page.mouse.move(edge.x + edge.width / 2, edge.y + 10)
  await page.mouse.down()
  await page.mouse.move(edge.x + 400, edge.y + 10, { steps: 3 })
  await page.mouse.up()
  expect(await height('id1')).toBeLessThan(tall)
  expect(await hidden()).toBe(0)

  // The last row can be reached, and the same rows stay on screen when wrapping is turned off and on.
  const sheet = page.getByRole('table', { name: 'Sheet' })
  await sheet.evaluate((el) => (el.scrollTop = el.scrollHeight))
  await expect(cell('id300')).toBeInViewport({ ratio: 1 })
  await sheet.evaluate((el) => (el.scrollTop = el.scrollHeight / 2))
  await expect(cell('id152')).toBeInViewport()
  await button(page, 'Wrap text').click()
  await expect(cell('id152')).toBeInViewport()
  await button(page, 'Wrap text').click()
  await expect(cell('id152')).toBeInViewport()

  await button(page, 'Flip').click()
  expect(await hidden()).toBe(0)

  // Text shown in full filters when pressed, line breaks and all.
  await cell('First line Second line').getByRole('button').click()
  await expect(page.getByText('1 of 300 rows')).toBeVisible()
})

test('gives long notes and long names room when text is wrapped', async ({ page }) => {
  const name = 'What the customer said when we asked them about their last delivery'
  const note = 'The parcel came two days late and the box was damaged. '.repeat(12).trim()
  const rows = Array.from({ length: 50 }, (_, r) => `${r + 1},${note},a,b,c,d,e,f`)
  await upload(page, 'long.csv', Buffer.from([`Id,${name},A,B,C,D,E,F`, ...rows].join('\n')))
  const cell = page.getByRole('cell', { name: note }).first()
  const heading = page.locator('.head-name').getByText(name)
  const before = (await cell.boundingBox())!.width
  await button(page, 'Wrap text').click()
  expect((await cell.boundingBox())!.width).toBeGreaterThan(before + 100)
  const whole = (el: Element) => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth
  expect(await heading.evaluate(whole)).toBe(true)
  expect(await cell.getByRole('button').evaluate(whole)).toBe(true)

  // A narrow column wraps its name onto more lines, and the headings grow to hold them.
  const edge = (await page.getByRole('separator', { name: `Width of ${name}` }).boundingBox())!
  await page.mouse.move(edge.x + 5, edge.y + 10)
  await page.mouse.down()
  await page.mouse.move(edge.x - 250, edge.y + 10, { steps: 3 })
  await page.mouse.up()
  expect((await page.locator('.grid-head').boundingBox())!.height).toBeGreaterThan(60)
  expect(await heading.evaluate(whole)).toBe(true)

  await button(page, 'Flip').click()
  expect(await heading.evaluate(whole)).toBe(true)
  await button(page, 'Flip').click()
  await button(page, 'Wrap text').click()
  expect((await page.locator('.grid-head').boundingBox())!.height).toBe(42)
})

test('moves a column in among the frozen ones while scrolled', async ({ page }) => {
  const names = Array.from({ length: 30 }, (_, i) => `F${i + 1}`)
  await upload(page, 'order.csv', Buffer.from([names, names.map((n) => `${n} value`)].map((l) => l.join(',')).join('\n')))
  await button(page, 'Settings').click()
  await setting(page, 'Freeze first columns', '2').click()
  await page.keyboard.press('Escape')
  await page.locator('.grid').evaluate((el) => (el.scrollLeft = el.scrollWidth))
  const name = (n: string) => page.locator('.head-name').getByText(n, { exact: true })
  const [from, to] = [(await name('F30').boundingBox())!, (await name('F2').boundingBox())!]
  await page.mouse.move(from.x + 20, from.y + 20)
  await page.mouse.down()
  await page.mouse.move(to.x + 5, to.y + 20, { steps: 3 })
  await expect.poll(async () => Math.abs((await page.locator('.drop-line').boundingBox())!.x - to.x)).toBeLessThan(3)
  await page.mouse.up()
  expect((await page.locator('.rail-name').allTextContents()).slice(0, 3)).toEqual(['F1', 'F30', 'F2'])
})

for (const theme of ['light', 'dark'] as const) {
  test(`keeps the settings readable, and on a phone, in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await page.setViewportSize({ width: 390, height: 640 })
    await button(page, 'Try sample data').click()
    await button(page, 'Settings').click()
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeInViewport({ ratio: 1 })
    expect(await page.evaluate(lowContrast, ['.settings legend', '.settings small', '.settings label', '.settings .segments button', '.settings .segments [aria-pressed="true"]', '.settings .outline'])).toEqual([])
    await button(page, 'Reset settings').click()
  })
}

const csv = (name: string, text: string) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) })

test('shows several files side by side', async ({ page }) => {
  const files = [csv('may.csv', 'City,Sales\nOslo,10\nPune,20'), csv('june.csv', 'City,Sales\nOslo,30\nLima,40')]
  await page.locator('input[type=file]').setInputFiles(files)
  const may = page.getByRole('region', { name: /^may\.csv/ })
  const june = page.getByRole('region', { name: /^june\.csv/ })
  await expect(may.getByRole('cell', { name: 'Pune' })).toBeVisible()
  await expect(june.getByRole('cell', { name: 'Lima' })).toBeVisible()
  const [a, b] = [(await may.boundingBox())!, (await june.boundingBox())!]
  expect([b.y, b.width]).toEqual([a.y, a.width])
  expect(b.x).toBeGreaterThanOrEqual(a.x + a.width)

  // Each pane has its own filters and selection.
  await june.getByRole('cell', { name: 'Oslo' }).getByRole('button').click()
  await expect(june.locator('.count')).toHaveText('1 of 2 rows')
  await expect(may.locator('.count')).toHaveText('2 rows')

  // Another file replaces only the pane in use, and the others can be brought back.
  await upload(page, 'july.csv', Buffer.from('City,Sales\nRome,50'))
  const july = page.getByRole('region', { name: /^july\.csv/ })
  await expect(july.getByRole('cell', { name: 'Rome' })).toBeVisible()
  await expect(may).toBeVisible()
  await expect(june).toBeHidden()
  await page.getByRole('group', { name: 'june.csv' }).getByRole('button', { name: /beside the others$/ }).click()
  await expect(june.locator('.count')).toHaveText('1 of 2 rows')
  await expect(page.getByRole('table')).toHaveCount(3)

  // Values can be looked up in the other open files.
  await july.getByRole('button', { name: 'Tools', exact: true }).click()
  await button(page, 'Calculate').click()
  await button(page, 'Look up from another sheet').click()
  await expect(page.getByLabel('Look in').getByRole('option', { name: /^may\.csv, / })).toHaveCount(1)
  await page.getByRole('dialog', { name: 'Look up' }).getByRole('button', { name: 'Close' }).click()

  await button(page, 'Close may.csv').click()
  await expect(may).toBeHidden()
  await june.getByRole('button', { name: /^Hide june/ }).click()
  await expect(page.getByRole('table')).toHaveCount(1)
  await button(page, 'Side by side').click()
  await expect(june.locator('.count')).toHaveText('1 of 2 rows')
  await button(page, 'Side by side').click()
  await expect(page.getByRole('cell', { name: 'Rome' })).toBeVisible()
  await expect(page.getByRole('table')).toHaveCount(1)
})

test('moves to the pane that was pressed, even while a menu is open in another', async ({ page }) => {
  await page.locator('input[type=file]').setInputFiles([csv('a.csv', 'City\nOslo'), csv('b.csv', 'Town\nLima')])
  const b = page.getByRole('region', { name: /^b\.csv/ })
  await expect(b.getByRole('table')).toBeVisible()
  await button(page, 'Sort and filter City').click()
  await b.locator('.count').click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(b).toHaveClass(/\bon\b/)
})

test('opens the good files when one of several is broken', async ({ page }) => {
  await page.locator('input[type=file]').setInputFiles([{ name: 'broken.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('504b0304aaaa', 'hex') }, csv('ok.csv', 'City\nOslo')])
  await expect(page.getByRole('cell', { name: 'Oslo' })).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('Could not open broken.xlsx')
})

for (const theme of ['light', 'dark'] as const) {
  test(`keeps files side by side readable, and on a phone, in the ${theme} theme`, async ({ page }) => {
    await page.evaluate((t) => localStorage.setItem('excleysis-theme', t), theme)
    await page.reload()
    await page.locator('input[type=file]').setInputFiles([csv('a.csv', 'City\nOslo'), csv('b.csv', 'Town\nLima')])
    await expect(page.getByRole('table')).toHaveCount(2)
    expect(await page.evaluate(lowContrast, ['.pane.on .pane-head strong', '.pane:not(.on) .pane-head strong', '.tab.shown button', '.split-button'])).toEqual([])

    await page.setViewportSize({ width: 390, height: 800 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
    expect((await page.getByLabel('Sheets').boundingBox())!.width).toBeGreaterThan(300)
    await expect(page.locator('.tab.on')).toBeInViewport({ ratio: 1 })
    const [a, b] = await Promise.all(['a', 'b'].map((n) => page.getByRole('region', { name: new RegExp(`^${n}\\.csv`) }).boundingBox()))
    expect(b!.y).toBeGreaterThanOrEqual(a!.y + a!.height)
  })
}
