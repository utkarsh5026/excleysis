# Excleysis

[![Site](https://github.com/utkarsh5026/excleysis/actions/workflows/site.yml/badge.svg)](https://github.com/utkarsh5026/excleysis/actions/workflows/site.yml)

**[Open the site](https://utkarsh5026.github.io/excleysis/)**

Open a spreadsheet, highlight the columns and rows you need, and take them out in another format. It is a static website with no backend: files are read inside the browser and never uploaded.

## Use it

- **Open** Excel (`.xlsx`, `.xlsm`, `.xlsb`, `.xls`), OpenDocument, CSV, TSV, JSON or JSON Lines (`.jsonl`, `.ndjson`) files. Opening another file keeps the ones already open.
- **Paste** cells copied from Excel, Google Sheets or a table on a web page: press Ctrl+V (⌘V on a Mac) anywhere on the page, or use **Paste a table**. CSV or JSON text works too.
- **JSON** nested fields become columns named by their path, such as `address.city`. A list of records inside each record, such as an order's lines, gets its own tab with a `Row in …` column pointing back to its parent row. Lists of plain values, such as tags, are joined into one cell. A single object, such as an API reply, opens its lists of records first and its other fields on a last tab.
- **See several files at once**: open or drop a few together and they appear side by side, up to four at a time. **Side by side** at the top turns this on or off, and also works for two sheets of one file. Click a pane, then a sheet name, to change what it shows. Each pane picks, filters and converts on its own.
- **Copy a column** by clicking its name, in the sheet or the column list. Its values are copied without the name, and only for the rows in view (or the rows you picked).
- **Select columns** by double-clicking their names or ticking them in the column list, and **pick rows** by clicking their numbers (hold Shift for a range).
- **Spot repeated values** by color: a text column with two to eight short values has a color for each one, matched in the column list and the filter menu.
- **Close the column list** with its × for more room, and bring it back with **Columns**. The page remembers your choice.
- **Tools** at the top holds Clean, Calculate, Summarize, Pull out and Recipes.
- **Read long text** by resting the pointer on a cell that is cut off, or click it to open the full text, copy it, or keep only the rows that match.
- **Change a column's width** by dragging the edge beside its name, or double-click the edge to fit the text. With the keyboard, tab to the edge and use the left and right arrow keys, or Enter to fit. **Reset widths** in Settings puts every column back.
- **Reorder columns** by dragging their names, or with **Move left** and **Move right** in the menu beside a name (the way to do it on a touch screen). Copy, Convert and Pull out follow the order you see. **Reset order** in Settings puts them back.
- **Wrap text** to read long cells right in the sheet. Each row grows to fit its own text, up to 20 lines, columns with long notes get wider, and long column names wrap too; **Settings** can limit it to 2, 3 or 4.
- **Filter** by clicking any text value that fits its cell, or use the arrow beside a column name to sort and filter.
- **Flip** a very wide sheet to read it top to bottom: column names run down the left and each row becomes a column. Only the view changes, so picking, filtering and exporting work as before.
- **Settings** change how the sheet looks: row spacing, column width, text size, wrapped text, gridlines, frozen first columns, shaded rows and red negative numbers. It also has the row your column names are in. They are remembered in your browser and never change your data or exports.
- **Clean** columns: trim and tidy spaces, change case, find and replace, turn text into numbers or dates, round, fill or empty blanks, split or combine columns, and remove duplicate or incomplete rows. It works on the selected columns (or all of them), shows before and after first, and can be undone. Your file is never changed.
- **Calculate** new columns: add, subtract, multiply or divide columns, days between dates, running totals, shares and ranks, part of a text or date, and if/then labels.
- **Look up** values in another sheet or another file, like VLOOKUP. It suggests which columns to match, ignores capitals and stray spaces, and says which values were not found.
- **Summarize** by group, like a pivot table: pick the columns to group by and what to do with the others (sum, average, count, smallest, largest). It uses the rows in view and opens as a new tab.
- **Convert** to JSON, JSON Lines, CSV, SQL, Markdown, HTML table, XML, YAML or Excel. Choose, rename and reorder columns, and check the preview first, colored so names, text and numbers are easy to tell apart.
- **SQL** is written for PostgreSQL, MySQL / MariaDB, SQLite or SQL Server, with each one's quoting, and can start with `CREATE TABLE` using column types guessed from the values.
- **Nested output**: columns named like `address.city` can become an `address` object holding `city` in JSON, JSON Lines, YAML and XML.
- **Recipes** repeat a selection on another file. Save one from the Convert panel, open the next file, and run it. If a column is missing, you choose what to use instead. Recipes are stored in your browser and hold only the steps, cleaning included, along with the values you filter, search or clean by.
- **Pull out** keeps the selection as a new tab; **Copy** pastes straight into Excel.
- **Light or dark**: the page follows your device's setting. The sun or moon button at the top switches between Light, Dark and Match system, and remembers your pick.
- **What's new**: the star button at the top lists recent features, with a dot when there is one you have not seen.
- **Install** it from the browser's address bar or menu to use it like any other app.
- **Keep a copy without installing**: [download Excleysis as one file](https://utkarsh5026.github.io/excleysis/excleysis.html) (use the link on the start page, or right-click this one and choose Save link as), then double-click it. It opens in your browser, needs no internet, and can be passed on by USB stick, shared drive or email. It does not update itself, so download it again for new features. Settings and recipes are kept separately from the site's.
- **Offline**: after the first visit the site opens without a connection.
- **Open with Excleysis**: once installed with Chrome or Edge on a computer, it appears under "Open with" for Excel, OpenDocument, CSV and TSV files. Each file opens in its own window.

## Develop

```bash
npm install
npm run dev
```

| Command | Does |
|---|---|
| `npm run lint` | Looks for likely bugs |
| `npm run typecheck` | Checks types |
| `npm test` | Unit tests |
| `npm run build` | Writes the site to `dist/`, which any static host can serve, and the one-file copy to `dist/excleysis.html` |
| `npm run e2e` | Tests the built site in a browser (first time: `npx playwright install chromium`) |

### Publishing

Pull requests run every check above. A push to `main` runs them again, publishes the tested build to GitHub Pages, then runs the browser tests against the live site. See `.github/workflows/site.yml`.

Dependabot proposes updates every Monday. It may not cover SheetJS (`xlsx`), which comes from the SheetJS site rather than npm, so check [its releases](https://cdn.sheetjs.com/) by hand.

## How it fits together

| File | Job |
|---|---|
| `src/workbook.ts` | Reads and writes spreadsheet files with SheetJS, and finds the header row |
| `src/jsonImport.ts` | Turns JSON and JSON Lines into tabs, flattening nested fields |
| `src/paste.ts`, `src/PastePanel.tsx` | Work out what was pasted (copied cells, a web table, CSV or JSON) and open it |
| `src/worker.ts`, `src/client.ts` | Run that work on a separate thread so the page stays responsive |
| `vite.config.ts`, `src/startWorker.single.ts` | Build the site, then pack the same code, styles and font into `excleysis.html` |
| `src/table.ts` | The table in memory: filtering, sorting, extracting |
| `src/convert.ts` | Turns a selection into each output format |
| `src/highlight.ts`, `src/Code.tsx` | Color the converted text in previews |
| `src/summary.ts` | Groups rows and works out sums, averages and counts |
| `src/lookup.ts` | Matches rows with another sheet and brings its columns over |
| `src/clean.ts` | The cleaning and calculating operations, each a function from one table to a new one |
| `src/recipe.ts`, `src/recipeStore.ts` | Runs a saved recipe on a table, and keeps recipes in the browser |
| `src/widths.ts`, `src/ColumnEdge.tsx` | Work out column widths, and the edge that changes them |
| `src/order.ts`, `src/columnMove.ts` | Work out the column order, and dragging a column to change it |
| `src/columnClick.ts`, `src/ToolsMenu.tsx` | Tell a click on a column name (copy) from a double click (select), and the Tools menu |
| `src/panes.ts` | Works out which sheets are side by side, and how they are laid out |
| `src/Grid.tsx`, `src/FlippedGrid.tsx` | Draw the sheet, upright or flipped |
| `src/settings.ts`, `src/SettingsPanel.tsx` | The display settings, the sizes they add up to, and the panel that changes them |
| `src/Tip.tsx`, `src/CellReader.tsx` | The hover card used across the page, and the box that opens a long cell to read |
| `src/news.ts`, `src/WhatsNew.tsx` | The list of new features and the panel that shows it. Add an entry with every change people would notice |
| `src/wrap.ts` | Works out how many lines each text takes, so rows can grow to fit |
| `src/scroll.ts` | Works out which cells are on screen, so only those are drawn |
| `src/styles.css`, `src/theme.ts`, `public/theme.js` | Colors live in CSS variables with a light and a dark set; `theme.js` applies a saved pick before the page draws |
| `public/manifest.webmanifest` | Name, icons and file types for the installed app |
| `public/sw.js` | Service worker that saves the site for offline use; `vite.config.ts` fills in its file list at build time. It does not run under `npm run dev` |

The built page has a content security policy that blocks network requests from its scripts (`connect-src 'none'`). The service worker is outside that policy because it has to download the site, but it requests only the site's own files and is never given a spreadsheet. The one-file copy has the same block and no service worker.

## Known limits

- Recipes repeat cleaning and calculations, but not lookups or summaries.
- Formulas are read as their last saved results, and exports contain values, not formulas.
- Only the first cell of a merged range has a value.
- Dates in CSV files stay as text until you turn them into dates with Clean.
- Very large files take a while to open: 200,000 rows by 30 columns took about 16 seconds in testing.
