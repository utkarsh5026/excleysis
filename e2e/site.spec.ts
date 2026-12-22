import { readFile } from 'node:fs/promises'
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
const pickColumn = (page: Page, name: string) => page.getByLabel('Columns', { exact: true }).getByRole('button', { name }).click()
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

test('opens a real workbook and exports Excel', async ({ page }) => {
  await upload(page, 'report.xlsx', workbook())
  await expect(page.getByRole('cell', { name: '$1,200.50' })).toBeVisible()
  await expect(page.getByLabel('Headers in row')).toHaveValue('3')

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

test('explains a broken file', async ({ page }) => {
  await upload(page, 'broken.xlsx', Buffer.from('504b0304aaaa', 'hex'))
  await expect(page.getByRole('alert')).toContainText('Could not open broken.xlsx')
})

test('fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await button(page, 'Try sample data').click()
  await expect(page.getByRole('table')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
})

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
  await button(page, 'Recipes').click()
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

  await button(page, 'Recipes').click()
  await recipes.getByRole('button', { name: 'Delete recipe' }).click()
  await recipes.getByRole('button', { name: 'Delete “Monthly West”' }).click()
  await expect(recipes).toContainText('No recipes yet')
})
