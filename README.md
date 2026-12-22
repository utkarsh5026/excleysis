# Excleysis

[![Site](https://github.com/utkarsh5026/excleysis/actions/workflows/site.yml/badge.svg)](https://github.com/utkarsh5026/excleysis/actions/workflows/site.yml)

**[Open the site](https://utkarsh5026.github.io/excleysis/)**

Open a spreadsheet, highlight the columns and rows you need, and take them out in another format. It is a static website with no backend: files are read inside the browser and never uploaded.

## Use it

- **Open** Excel (`.xlsx`, `.xlsm`, `.xlsb`, `.xls`), OpenDocument, CSV or TSV files.
- **Pick columns** by clicking their names, and **pick rows** by clicking their numbers (hold Shift for a range).
- **Filter** by clicking any text value, or use the arrow beside a column name to sort and filter.
- **Clean up** messy data before you convert it: trim spaces, find and replace, fill empty cells, change case, split a column, turn text into dates, and remove duplicate or empty rows. Each step shows what it changed, can be taken back, and changes only the copy in your browser. Open it from the toolbar, or from a column's arrow menu.
- **Convert** to JSON, JSON Lines, CSV, SQL, Markdown or Excel. Choose, rename and reorder columns, and check the preview first.
- **Recipes** repeat a selection on another file, clean-up steps included. Save one from the Convert panel, open the next file, and run it. If a column is missing, you choose what to use instead. Recipes are stored in your browser and hold only the steps, including the values you filter or search by.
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
| `src/worker.ts`, `src/client.ts` | Run that work on a separate thread so the page stays responsive |
| `src/table.ts` | The table in memory: filtering, sorting, extracting |
| `src/convert.ts` | Turns a selection into each output format |
| `src/clean.ts`, `src/CleanPanel.tsx` | Clean-up steps, and the panel that adds them |
| `src/recipe.ts`, `src/recipeStore.ts` | Runs a saved recipe on a table, and keeps recipes in the browser |
| `src/Grid.tsx` | Draws only the cells on screen |
| `src/styles.css`, `src/theme.ts`, `public/theme.js` | Colors live in CSS variables with a light and a dark set; `theme.js` applies a saved pick before the page draws |
| `public/manifest.webmanifest` | Name, icons and file types for the installed app |
| `public/sw.js` | Service worker that saves the site for offline use; `vite.config.ts` fills in its file list at build time. It does not run under `npm run dev` |

The built page has a content security policy that blocks network requests from its scripts (`connect-src 'none'`). The service worker is outside that policy because it has to download the site, but it requests only the site's own files and is never given a spreadsheet.

## Known limits

- Formulas are read as their last saved results, and exports contain values, not formulas.
- Only the first cell of a merged range has a value.
- Dates in CSV files stay as text until you turn them into dates with Clean up.
- Clean-up runs in the page itself, so on very large sheets each step can take a moment.
- Very large files take a while to open: 200,000 rows by 30 columns took about 16 seconds in testing.
