# Excleysis

[![Site](https://github.com/utkarsh5026/excleysis/actions/workflows/site.yml/badge.svg)](https://github.com/utkarsh5026/excleysis/actions/workflows/site.yml)

**[Open the site](https://utkarsh5026.github.io/excleysis/)**

Open a spreadsheet, highlight the columns and rows you need, and take them out in another format. It is a static website with no backend: files are read inside the browser and never uploaded.

## Use it

- **Open** Excel (`.xlsx`, `.xlsm`, `.xlsb`, `.xls`), OpenDocument, CSV, TSV, JSON or JSON Lines (`.jsonl`, `.ndjson`) files.
- **Paste** cells copied from Excel, Google Sheets or a table on a web page: press Ctrl+V (⌘V on a Mac) anywhere on the page, or use **Paste a table**. CSV or JSON text works too.
- **JSON** nested fields become columns named by their path, such as `address.city`. A list of records inside each record, such as an order's lines, gets its own tab with a `Row in …` column pointing back to its parent row. Lists of plain values, such as tags, are joined into one cell. A single object, such as an API reply, opens its lists of records first and its other fields on a last tab.
- **Pick columns** by clicking their names, and **pick rows** by clicking their numbers (hold Shift for a range).
- **Filter** by clicking any text value, or use the arrow beside a column name to sort and filter.
- **Convert** to JSON, JSON Lines, CSV, SQL, Markdown or Excel. Choose, rename and reorder columns, and check the preview first.
- **Recipes** repeat a selection on another file. Save one from the Convert panel, open the next file, and run it. If a column is missing, you choose what to use instead. Recipes are stored in your browser and hold only the steps, including the values you filter or search by.
- **Pull out** keeps the selection as a new tab; **Copy** pastes straight into Excel.
- **Light or dark**: the page follows your device's setting. The sun or moon button at the top switches between Light, Dark and Match system, and remembers your pick.
- **Install** it from the browser's address bar or menu to use it like any other app.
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
| `npm run build` | Writes the site to `dist/`, which any static host can serve |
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
| `src/table.ts` | The table in memory: filtering, sorting, extracting |
| `src/convert.ts` | Turns a selection into each output format |
| `src/recipe.ts`, `src/recipeStore.ts` | Runs a saved recipe on a table, and keeps recipes in the browser |
| `src/Grid.tsx` | Draws only the cells on screen |
| `src/styles.css`, `src/theme.ts`, `public/theme.js` | Colors live in CSS variables with a light and a dark set; `theme.js` applies a saved pick before the page draws |
| `public/manifest.webmanifest` | Name, icons and file types for the installed app |
| `public/sw.js` | Service worker that saves the site for offline use; `vite.config.ts` fills in its file list at build time. It does not run under `npm run dev` |

The built page has a content security policy that blocks network requests from its scripts (`connect-src 'none'`). The service worker is outside that policy because it has to download the site, but it requests only the site's own files and is never given a spreadsheet.

## Known limits

- Formulas are read as their last saved results, and exports contain values, not formulas.
- Only the first cell of a merged range has a value.
- Dates in CSV files stay as text.
- Very large files take a while to open: 200,000 rows by 30 columns took about 16 seconds in testing.
