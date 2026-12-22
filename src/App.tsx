import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { carryView, cleanTable, removesRows, type CleanResult, type CleanStep } from './clean'
import { CleanPanel } from './CleanPanel'
import { call } from './client'
import { ColumnMenu } from './ColumnMenu'
import { ColumnRail } from './ColumnRail'
import { ConvertPanel } from './ConvertPanel'
import { Grid } from './Grid'
import { Icon } from './Icon'
import { RecipePanel } from './RecipePanel'
import { sampleCsv } from './sample'
import { ThemeButton } from './ThemeButton'
import { describeNumbers, emptyView, extract, plural, serialToIso, toTsv, visibleRows, type Filter, type Table, type View } from './table'

interface Tab {
  id: number
  name: string
  /** The workbook sheet behind this tab, or null for a pull-out. */
  sheet: string | null
  /** As read from the file. Loaded the first time the tab is opened. */
  source: Table | null
  cleanup: CleanStep[]
  /** What the sheet shows: `source` after the clean-up steps. */
  table: Table | null
  results: (CleanResult | null)[]
  view: View
}

const fresh = { source: null, cleanup: [], table: null, results: [], view: emptyView }
const cleaned = (source: Table, cleanup: CleanStep[]) => ({ source, cleanup, ...cleanTable(source, cleanup) })

const ACCEPT = '.xlsx,.xlsm,.xlsb,.xls,.ods,.csv,.tsv,.txt'

/** Chrome and Edge hand over files opened with the installed app this way. TypeScript has no types for it yet. */
interface LaunchQueue {
  setConsumer(consumer: (launch: { files?: readonly FileSystemFileHandle[] }) => void): void
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
let nextId = 1

export function App() {
  const [fileName, setFileName] = useState('')
  const [tabs, setTabs] = useState<Tab[]>([])
  const [active, setActive] = useState(0)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  // Only the newest open request may change the screen.
  const request = useRef(0)

  const patchTab = (id: number, patch: Partial<Tab>) => setTabs((all) => all.map((t) => (t.id === id ? { ...t, ...patch } : t)))

  const load = async (tab: Tab, headerRow?: number) => {
    const mine = ++request.current
    setActive(tab.id)
    setError('')
    setBusy(`Reading ${tab.name}`)
    try {
      const table = await call('read', tab.sheet!, headerRow)
      // Clean-up steps stay when the header row changes; a step whose column is gone is skipped.
      if (mine === request.current) patchTab(tab.id, { ...cleaned(table, tab.cleanup), view: emptyView })
    } catch (e) {
      if (mine === request.current) setError(`Could not read ${tab.name}: ${message(e)}`)
    } finally {
      if (mine === request.current) setBusy('')
    }
  }

  const open = async (name: string, read: () => Promise<ArrayBuffer>) => {
    const mine = ++request.current
    setError('')
    setBusy(`Opening ${name}`)
    try {
      const sheets = await call('open', await read(), name)
      if (mine !== request.current) return
      const next = sheets.map((sheet): Tab => ({ ...fresh, id: nextId++, name: sheet, sheet }))
      setFileName(name)
      setTabs(next)
      await load(next[0])
    } catch (e) {
      if (mine !== request.current) return
      setBusy('')
      setError(`Could not open ${name}: ${message(e)}`)
    }
  }
  const openFile = (file: File | undefined) => file && open(file.name, () => file.arrayBuffer())

  const openHandle = (handle: FileSystemFileHandle | undefined) => handle && open(handle.name, async () => (await handle.getFile()).arrayBuffer())

  const latest = useRef({ openFile, openHandle })
  useEffect(() => {
    latest.current = { openFile, openHandle }
  })
  useEffect(() => {
    const over = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return
      e.preventDefault()
      setDragging(true)
    }
    const leave = (e: DragEvent) => !e.relatedTarget && setDragging(false)
    const drop = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return
      e.preventDefault()
      setDragging(false)
      latest.current.openFile(e.dataTransfer.files[0])
    }
    addEventListener('dragover', over)
    addEventListener('dragleave', leave)
    addEventListener('drop', drop)
    return () => {
      removeEventListener('dragover', over)
      removeEventListener('dragleave', leave)
      removeEventListener('drop', drop)
    }
  }, [])

  useEffect(() => {
    const { launchQueue } = window as { launchQueue?: LaunchQueue }
    launchQueue?.setConsumer(({ files }) => void latest.current.openHandle(files?.[0]))
  }, [])

  const tab = tabs.find((t) => t.id === active)
  const pullOut = (table: Table, name: string) => {
    const next: Tab = { ...fresh, ...cleaned(table, []), id: nextId++, name, sheet: null }
    setTabs([...tabs, next])
    setActive(next.id)
  }
  const closeTab = (id: number) => {
    setTabs(tabs.filter((t) => t.id !== id))
    if (id === active) setActive(tabs[0].id)
  }

  const picker = (
    <input
      ref={fileInput}
      type="file"
      accept={ACCEPT}
      hidden
      onChange={(e) => {
        openFile(e.target.files?.[0])
        e.target.value = ''
      }}
    />
  )
  const overlay = dragging && <div className="drop">Drop the file to open it</div>

  if (!tab) {
    return (
      <main className="welcome">
        {picker}
        {overlay}
        <ThemeButton className="theme-corner" />
        <h1>
          Highlight what you need.
          <br />
          <mark>Leave the rest.</mark>
        </h1>
        <p>Open a spreadsheet, pick the columns and rows that matter, and take them out as JSON, CSV, SQL or Excel.</p>
        <div className="welcome-actions">
          <button className="solid big" disabled={!!busy} onClick={() => fileInput.current!.click()}>
            {busy || 'Open a file'}
          </button>
          <button className="outline big" disabled={!!busy} onClick={() => open('Sample orders.csv', async () => new TextEncoder().encode(sampleCsv()).buffer as ArrayBuffer)}>
            Try sample data
          </button>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <p className="quiet">Or drop a file anywhere: Excel, CSV or OpenDocument. It is read inside your browser and never uploaded.</p>
      </main>
    )
  }

  return (
    <div className="app">
      {picker}
      {overlay}
      <header className="top">
        <h1 title={fileName}>{fileName}</h1>
        <nav aria-label="Sheets">
          {tabs.map((t) => (
            <span key={t.id} className={`tab ${t.id === active ? 'on' : ''}`}>
              <button aria-current={t.id === active ? 'page' : undefined} onClick={() => (t.table ? setActive(t.id) : load(t))}>
                {t.name}
              </button>
              {t.sheet === null && (
                <button className="tab-close" aria-label={`Close ${t.name}`} onClick={() => closeTab(t.id)}>
                  <Icon name="close" />
                </button>
              )}
            </span>
          ))}
        </nav>
        <button className="outline" onClick={() => fileInput.current!.click()}>
          Open a file
        </button>
        <ThemeButton />
      </header>
      {error && (
        <p className="error banner" role="alert">
          {error}
        </p>
      )}
      {tab.table ? (
        <Sheet
          key={tab.id}
          fileName={fileName}
          tab={{ ...tab, table: tab.table, source: tab.source! }}
          busy={busy}
          onView={(view) => patchTab(tab.id, { view })}
          onCleanup={(cleanup, view) => {
            const next = cleaned(tab.source!, cleanup)
            const sameRows = next.table.rowCount === tab.table!.rowCount && JSON.stringify(cleanup.filter(removesRows)) === JSON.stringify(tab.cleanup.filter(removesRows))
            patchTab(tab.id, { ...next, view: view ?? carryView(tab.table!, next.table, tab.view, sameRows) })
          }}
          onHeader={(n) => load(tab, n)}
          onPullOut={pullOut}
        />
      ) : (
        <p className="loading" role="status">
          {busy}
        </p>
      )}
    </div>
  )
}

function chipText(table: Table, f: Filter): string {
  const c = table.columns[f.col]
  if (f.kind === 'values') return `${c.name} is ${f.values.length > 2 ? `any of ${f.values.length} values` : f.values.map((v) => v || 'blank').join(' or ')}`
  const show = (n: number) => (c.kind === 'date' ? serialToIso(n, table.date1904) : c.format?.includes('%') ? `${+(n * 100).toPrecision(12)}%` : n.toLocaleString('en-US'))
  if (f.min === null) return `${c.name} up to ${show(f.max!)}`
  return f.max === null ? `${c.name} from ${show(f.min)}` : `${c.name} ${show(f.min)} to ${show(f.max)}`
}

interface SheetProps {
  fileName: string
  tab: Tab & { table: Table; source: Table }
  busy: string
  onView: (view: View) => void
  /** New clean-up steps. Without a view, the current one is carried over. */
  onCleanup: (cleanup: CleanStep[], view?: View) => void
  onHeader: (row: number) => void
  onPullOut: (table: Table, name: string) => void
}

function Sheet({ fileName, tab, busy, onView, onCleanup, onHeader, onPullOut }: SheetProps) {
  const { table, view } = tab
  const [dense, setDense] = useState(false)
  const [rail, setRail] = useState(() => window.innerWidth > 760)
  const [menu, setMenu] = useState<{ col: number; anchor: DOMRect } | null>(null)
  const [reveal, setReveal] = useState<{ col: number } | null>(null)
  const [converting, setConverting] = useState(false)
  const [recipes, setRecipes] = useState(false)
  // The column to start with, or '' for none; null while the panel is closed.
  const [cleaning, setCleaning] = useState<string | null>(null)
  const [copied, setCopied] = useState('')
  const lastRow = useRef(0)

  const set = (patch: Partial<View>) => onView({ ...view, ...patch })
  const { filters, sort } = view
  // Typing stays instant; the search catches up a moment later on big sheets.
  const query = useDeferredValue(view.query)
  const rows = useMemo(() => visibleRows(table, { ...emptyView, filters, sort, query }), [table, filters, sort, query])

  const picks = useMemo(() => [...view.picks].sort((a, b) => a - b), [view.picks])
  const all = useMemo(() => table.columns.map((_, i) => i), [table])
  const cols = view.onlyPicks && picks.length ? picks : all
  // What Copy, Convert and Pull out act on: highlighted parts, or everything in view where nothing is highlighted.
  const outCols = picks.length ? picks : all
  const outRows = useMemo(() => {
    if (!view.rowPicks.length) return rows
    const wanted = new Set(view.rowPicks)
    return rows.filter((r) => wanted.has(r))
  }, [rows, view.rowPicks])
  const facts = useMemo(() => picks.map((c) => describeNumbers(table, c, outRows)).filter((x) => x !== null), [table, picks, outRows])

  const pickColumn = (c: number) => set({ picks: view.picks.includes(c) ? view.picks.filter((x) => x !== c) : [...view.picks, c] })
  const pickRow = (index: number, range: boolean) => {
    const next = new Set(view.rowPicks)
    if (range) for (let i = Math.min(index, lastRow.current); i <= Math.min(rows.length - 1, Math.max(index, lastRow.current)); i++) next.add(rows[i])
    else if (!next.delete(rows[index])) next.add(rows[index])
    lastRow.current = index
    set({ rowPicks: [...next] })
  }
  const keep = (col: number, text: string) => set({ filters: [...filters.filter((f) => f.col !== col), { col, kind: 'values', values: [text] }] })
  const label = filters.flatMap((f) => (f.kind === 'values' && f.values.length === 1 && f.values[0] ? f.values : [])).join(', ') || `${tab.name} pull-out`
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(toTsv(extract(table, outCols, outRows)))
      setCopied('Copied')
    } catch {
      setCopied('Copy was blocked')
    }
    setTimeout(() => setCopied(''), 1800)
  }

  const chip = (key: string, text: string, drop: () => void): ReactNode => (
    <button key={key} className="chip" aria-label={`Remove: ${text}`} onClick={drop}>
      {text}
      <Icon name="close" />
    </button>
  )

  return (
    <div className="sheet">
      {rail && (
        <ColumnRail
          table={table}
          picks={view.picks}
          onPick={(c) => {
            pickColumn(c)
            setReveal({ col: c })
          }}
          onPickAll={(next) => set({ picks: next })}
        />
      )}
      <main>
        <div className="tools">
          <button className="plain" aria-pressed={rail} onClick={() => setRail(!rail)}>
            Columns
          </button>
          <button className="plain" onClick={() => setCleaning('')}>
            Clean up{tab.cleanup.length > 0 && ` (${tab.cleanup.length})`}
          </button>
          <label className="search">
            <Icon name="search" />
            <input type="search" aria-label="Find in sheet" placeholder="Find in sheet" value={view.query} onChange={(e) => set({ query: e.target.value })} />
          </label>
          {filters.map((f) => chip(`f${f.col}`, chipText(table, f), () => set({ filters: filters.filter((x) => x !== f) })))}
          {view.rowPicks.length > 0 && chip('rows', `${plural(view.rowPicks.length, 'row')} picked by hand`, () => set({ rowPicks: [] }))}
          <span className="count" role="status">
            {busy || (rows.length === table.rowCount ? plural(rows.length, 'row') : `${rows.length.toLocaleString('en-US')} of ${plural(table.rowCount, 'row')}`)}
          </span>
          {tab.sheet !== null && (
            <label className="header-row" title="0 means the sheet has no headers">
              Headers in row
              <input key={table.headerRow} type="number" min={0} defaultValue={table.headerRow} onBlur={(e) => e.target.value !== '' && Number(e.target.value) !== table.headerRow && onHeader(Math.max(0, Math.floor(Number(e.target.value))))} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
            </label>
          )}
          <button className="plain" aria-pressed={dense} onClick={() => setDense(!dense)}>
            Tight rows
          </button>
        </div>
        {!table.columns.length || !table.rowCount ? (
          <p className="loading">This sheet has no rows.</p>
        ) : (
          <>
            <Grid table={table} rows={rows} cols={cols} view={view} rowHeight={dense ? 27 : 37} reveal={reveal} onPickColumn={pickColumn} onPickRow={pickRow} onMenu={(col, anchor) => setMenu({ col, anchor })} onKeep={keep} />
            {!rows.length && (
              <p className="none">
                Nothing matches.{' '}
                <button className="link" onClick={() => set({ filters: [], query: '' })}>
                  Clear search and filters
                </button>
              </p>
            )}
          </>
        )}
        <section className="bar" aria-label="Selection">
          <div className="bar-text">
            <strong>
              {picks.length ? plural(picks.length, 'column') : 'All columns'}, {plural(outRows.length, 'row')}
            </strong>
            <span>{facts.length ? facts.slice(0, 3).join('; ') : picks.length ? picks.map((c) => table.columns[c].name).join(', ') : 'Click a column name to highlight it, or a row number to pick that row.'}</span>
          </div>
          {picks.length > 0 && (
            <button className="outline" onClick={() => set({ onlyPicks: !view.onlyPicks })}>
              {view.onlyPicks ? 'Show all columns' : 'Hide the rest'}
            </button>
          )}
          <button className="outline" disabled={!outRows.length} onClick={copy}>
            {copied || 'Copy'}
          </button>
          <button className="outline" disabled={!outRows.length} onClick={() => onPullOut(extract(table, outCols, outRows), label)}>
            Pull out
          </button>
          <button className="outline" onClick={() => setRecipes(true)}>
            Recipes
          </button>
          <button className="solid" disabled={!outRows.length} onClick={() => setConverting(true)}>
            Convert
          </button>
        </section>
      </main>
      {menu && (
        <ColumnMenu
          key={menu.col}
          table={table}
          col={menu.col}
          anchor={menu.anchor}
          view={view}
          onChange={set}
          onClean={() => {
            setCleaning(table.columns[menu.col].name)
            setMenu(null)
          }}
          onClose={() => setMenu(null)}
        />
      )}
      {cleaning !== null && <CleanPanel table={table} startRows={tab.source.rowCount} sheetName={tab.name} steps={tab.cleanup} results={tab.results} column={cleaning || null} onChange={(steps) => onCleanup(steps)} onClose={() => setCleaning(null)} />}
      {converting && <ConvertPanel table={table} cols={outCols} rows={outRows} view={view} cleanup={tab.cleanup} name={label} onClose={() => setConverting(false)} />}
      {recipes && <RecipePanel table={tab.source} fileName={fileName} sheetName={tab.name} onShow={(shown, cleanup) => onCleanup(cleanup, shown)} onClose={() => setRecipes(false)} />}
    </div>
  )
}
