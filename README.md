# Excleysis

Open a spreadsheet, highlight the columns and rows you need, and take them out in another format. It is a static website with no backend: files are read inside the browser and never uploaded.

## Use it

- **Open** Excel (`.xlsx`, `.xlsm`, `.xlsb`, `.xls`), OpenDocument, CSV or TSV files.
- **Pick columns** by clicking their names, and **pick rows** by clicking their numbers (hold Shift for a range).
- **Filter** by clicking any text value, or use the arrow beside a column name to sort and filter.
- **Convert** to JSON, JSON Lines, CSV, SQL, Markdown or Excel. Choose, rename and reorder columns, and check the preview first.
- **Pull out** keeps the selection as a new tab; **Copy** pastes straight into Excel.

## Develop

```bash
npm install
npm run dev
```

`npm test` runs the tests. `npm run build` writes the site to `dist/`, which any static host can serve.

Every change to `main` is tested and published to GitHub Pages by `.github/workflows/site.yml`. The repository's Pages source must be set to **GitHub Actions**.

## How it fits together

| File | Job |
|---|---|
| `src/workbook.ts` | Reads and writes spreadsheet files with SheetJS, and finds the header row |
| `src/worker.ts`, `src/client.ts` | Run that work on a separate thread so the page stays responsive |
| `src/table.ts` | The table in memory: filtering, sorting, extracting |
| `src/convert.ts` | Turns a selection into each output format |
| `src/Grid.tsx` | Draws only the cells on screen |

The built page has a content security policy that blocks network requests from its scripts (`connect-src 'none'`).

## Known limits

- Formulas are read as their last saved results, and exports contain values, not formulas.
- Only the first cell of a merged range has a value.
- Dates in CSV files stay as text.
- Very large files take a while to open: 200,000 rows by 30 columns took about 16 seconds in testing.
