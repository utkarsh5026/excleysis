import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ACCEPT, call } from './client'
import { CellReader } from './CellReader'
import type { OpenCell } from './CellText'
import { CleanPanel, type Mode } from './CleanPanel'
import { carryView, stepLabel, type CleanStep } from './clean'
import { ColumnMenu } from './ColumnMenu'
import { ColumnRail } from './ColumnRail'
import { ConvertPanel } from './ConvertPanel'
import { FlippedGrid } from './FlippedGrid'
import { Grid } from './Grid'
import { HeroDemo } from './HeroDemo'
import { Icon } from './Icon'
import { LookupPanel, type Source } from './LookupPanel'
import { arrange, moveColumn } from './order'
import { RecipePanel } from './RecipePanel'
import { sampleCsv } from './sample'
import { savedSettings, saveSettings, type Settings } from './settings'
import { SettingsPanel } from './SettingsPanel'
import { SummaryPanel } from './SummaryPanel'
import { ThemeButton } from './ThemeButton'
import { describeNumbers, emptyView, extract, plural, serialToIso, toTsv, visibleRows, type Filter, type Table, type View } from './table'
import { WhatsNewButton } from './WhatsNew'
import type { Widths } from './widths'

/** A change made to a sheet. `step` is null when a recipe cannot repeat it. */
interface Done {
  label: string
  step: CleanStep | null
}
const asDone = (step: CleanStep): Done => ({ label: stepLabel(step), step })

interface Tab {
  id: number
  name: string
  /** The workbook sheet behind this tab, or null for a pull-out. */
  sheet: string | null
  /** Loaded the first time the tab is opened. */
  table: Table | null
  view: View
  /** Show column names down the side. Kept per tab, because only wide sheets need it. */
  flipped?: boolean
  widths?: Widths
  /** Column names in the order they were dragged into. */
  order?: string[]
  /** Changes made so far, oldest first. */
  clean: Done[]
  /** Earlier states for Undo. Unchanged columns are shared between them, so they stay small. */
  past: Pick<Tab, 'table' | 'view' | 'clean'>[]
}

const UNDO_LIMIT = 20
const NO_WIDTHS: Widths = {}
const NO_ORDER: string[] = []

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
  const [settings, setSettings] = useState(savedSettings)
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
      if (mine === request.current) patchTab(tab.id, { table, view: emptyView, clean: [], past: [] })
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
      const next = sheets.map((sheet): Tab => ({ id: nextId++, name: sheet, sheet, table: null, view: emptyView, clean: [], past: [] }))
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
    const next: Tab = { id: nextId++, name, sheet: null, table, view: emptyView, clean: [], past: [] }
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
        <div className="welcome-corner">
          <WhatsNewButton labelled />
          <ThemeButton />
        </div>
        <div className="welcome-text">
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
        </div>
        <HeroDemo />
      </main>
    )
  }

  return (
    <div className="app">
      {picker}
      {overlay}
      <header className="top">
        <h1 data-full="">{fileName}</h1>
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
        <WhatsNewButton />
        <ThemeButton />
      </header>
      {error && (
        <p className="error banner" role="alert">
          {error}
        </p>
      )}
      {tab.table ? (
        <Sheet key={tab.id} fileName={fileName} tab={{ ...tab, table: tab.table }} sheets={tabs.filter((t) => t.id !== tab.id).map((t) => ({ id: String(t.id), name: t.name, table: t.table, read: () => call('read', t.sheet!) }))} busy={busy} settings={settings} onSettings={(next) => {
          setSettings(next)
          saveSettings(next)
        }} onChange={(patch) => patchTab(tab.id, patch)} onHeader={(n) => load(tab, n)} onPullOut={pullOut} />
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
  tab: Tab & { table: Table }
  /** The other tabs, for looking values up. */
  sheets: Source[]
  busy: string
  settings: Settings
  onSettings: (settings: Settings) => void
  onChange: (patch: Partial<Tab>) => void
  onHeader: (row: number) => void
  onPullOut: (table: Table, name: string) => void
}

function Sheet({ fileName, tab, sheets, busy, settings, onSettings, onChange, onHeader, onPullOut }: SheetProps) {
  const { table, view, flipped = false, widths = NO_WIDTHS, order = NO_ORDER } = tab
  const Layout = flipped ? FlippedGrid : Grid
  const [adjusting, setAdjusting] = useState<DOMRect | null>(null)
  const [rail, setRail] = useState(() => window.innerWidth > 760)
  const [menu, setMenu] = useState<{ col: number; anchor: DOMRect } | null>(null)
  const [reading, setReading] = useState<OpenCell | null>(null)
  const [reveal, setReveal] = useState<{ col: number } | null>(null)
  const [converting, setConverting] = useState(false)
  /** Open on these columns, or on all of them when `cols` is null. */
  const [cleaning, setCleaning] = useState<{ mode: Mode; cols: number[] | null } | null>(null)
  const [looking, setLooking] = useState<{ col: number | null } | null>(null)
  const [summing, setSumming] = useState(false)
  const [recipes, setRecipes] = useState(false)
  const [copied, setCopied] = useState('')
  const lastRow = useRef(0)

  const set = (patch: Partial<View>) => onChange({ view: { ...view, ...patch } })
  const change = (next: Table, nextView: View, steps: Done[]) =>
    onChange({ table: next, view: nextView, clean: [...tab.clean, ...steps], past: [...tab.past, { table, view, clean: tab.clean }].slice(-UNDO_LIMIT) })
  const undo = () => onChange({ ...tab.past.at(-1)!, past: tab.past.slice(0, -1) })
  // Running a recipe can add several steps at once, and Undo takes them back together.
  const undoable = tab.past.length ? tab.clean.slice(tab.past.at(-1)!.clean.length) : []
  const last = undoable.length ? undoable.map((d) => d.label).join('; ') : null
  const { filters, sort } = view
  // Typing stays instant; the search catches up a moment later on big sheets.
  const query = useDeferredValue(view.query)
  const rows = useMemo(() => visibleRows(table, { ...emptyView, filters, sort, query }), [table, filters, sort, query])

  // Copy, Convert and Pull out follow the order on screen too.
  const all = useMemo(() => arrange(table.columns, order), [table, order])
  const picks = useMemo(() => {
    const wanted = new Set(view.picks)
    return all.filter((c) => wanted.has(c))
  }, [all, view.picks])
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
  const move = (col: number, slot: number) => {
    const next = moveColumn(all, cols, col, slot)
    if (next !== all) onChange({ order: next.map((c) => table.columns[c].name) })
  }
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
      <span data-full="">{text}</span>
      <Icon name="close" />
    </button>
  )

  return (
    <div className="sheet">
      {rail && (
        <ColumnRail
          table={table}
          order={all}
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
          <label className="search">
            <Icon name="search" />
            <input type="search" aria-label="Find in sheet" placeholder="Find in sheet" value={view.query} onChange={(e) => set({ query: e.target.value })} />
          </label>
          {filters.map((f) => chip(`f${f.col}`, chipText(table, f), () => set({ filters: filters.filter((x) => x !== f) })))}
          {view.rowPicks.length > 0 && chip('rows', `${plural(view.rowPicks.length, 'row')} picked by hand`, () => set({ rowPicks: [] }))}
          <span className="count" role="status">
            {busy || (rows.length === table.rowCount ? plural(rows.length, 'row') : `${rows.length.toLocaleString('en-US')} of ${plural(table.rowCount, 'row')}`)}
          </span>
          {last && (
            <button className="plain" data-tip={last} onClick={undo}>
              Undo change
            </button>
          )}
          {tab.sheet !== null && (
            <label className="header-row" data-tip="0 means the sheet has no headers">
              Headers in row
              <input key={table.headerRow} type="number" min={0} defaultValue={table.headerRow} onBlur={(e) => e.target.value !== '' && Number(e.target.value) !== table.headerRow && onHeader(Math.max(0, Math.floor(Number(e.target.value))))} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
            </label>
          )}
          {!flipped && table.columns.some((c) => Object.hasOwn(widths, c.name)) && (
            <button className="plain" data-tip="Put every column back to its first width" onClick={() => onChange({ widths: NO_WIDTHS })}>
              Reset widths
            </button>
          )}
          {all.some((c, i) => c !== i) && (
            <button className="plain" data-tip="Put the columns back in the order they came in" onClick={() => onChange({ order: NO_ORDER })}>
              Reset order
            </button>
          )}
          <button className="plain" aria-pressed={flipped} data-tip="Show column names down the side and each row as a column. Easier to read when a sheet is very wide." onClick={() => onChange({ flipped: !flipped })}>
            Flip
          </button>
          <button className="plain" aria-pressed={settings.lines !== '1'} data-tip="Show long text in full, on as many lines as it needs, instead of cutting it off" onClick={() => onSettings({ ...settings, lines: settings.lines === '1' ? 'all' : '1' })}>
            Wrap text
          </button>
          <button
            className="plain"
            aria-haspopup="dialog"
            aria-expanded={!!adjusting}
            data-tip="Row spacing, column width, text size, gridlines, frozen columns and more"
            // Otherwise this press closes the open panel, and the click right after it opens it again.
            onPointerDown={(e) => adjusting && e.stopPropagation()}
            onClick={(e) => setAdjusting(adjusting ? null : e.currentTarget.getBoundingClientRect())}
          >
            Settings
          </button>
        </div>
        {!table.columns.length || !table.rowCount ? (
          <p className="loading">This sheet has no rows.</p>
        ) : (
          <>
            <Layout table={table} rows={rows} cols={cols} view={view} settings={settings} widths={widths} reveal={reveal} onPickColumn={pickColumn} onPickRow={pickRow} onMenu={(col, anchor) => setMenu({ col, anchor })} onKeep={keep} onOpen={setReading} onResize={(c, width) => onChange({ widths: { ...widths, [table.columns[c].name]: width } })} onMove={move} />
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
            <span data-full="">{facts.length ? facts.slice(0, 3).join('; ') : picks.length ? picks.map((c) => table.columns[c].name).join(', ') : 'Click a column name to highlight it, or a row number to pick that row.'}</span>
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
          <button className="outline" disabled={!table.rowCount} onClick={() => setCleaning({ mode: 'clean', cols: picks.length ? picks : null })}>
            Clean
          </button>
          <button className="outline" disabled={!table.rowCount} onClick={() => setCleaning({ mode: 'calculate', cols: picks.length ? picks : null })}>
            Calculate
          </button>
          <button className="outline" disabled={!outRows.length} onClick={() => setSumming(true)}>
            Summarize
          </button>
          <button className="outline" onClick={() => setRecipes(true)}>
            Recipes
          </button>
          <button className="solid" disabled={!outRows.length} onClick={() => setConverting(true)}>
            Convert
          </button>
        </section>
      </main>
      {adjusting && <SettingsPanel settings={settings} anchor={adjusting} flipped={flipped} onChange={onSettings} onClose={() => setAdjusting(null)} />}
      {reading && <CellReader table={table} cell={reading} onKeep={keep} onClose={() => setReading(null)} />}
      {menu && (
        <ColumnMenu
          key={menu.col}
          table={table}
          col={menu.col}
          anchor={menu.anchor}
          view={view}
          place={cols.indexOf(menu.col)}
          count={cols.length}
          flipped={flipped}
          onMove={(slot) => {
            move(menu.col, slot)
            setReveal({ col: menu.col })
          }}
          onChange={set}
          onClean={() => {
            setMenu(null)
            setCleaning({ mode: 'clean', cols: [menu.col] })
          }}
          onCalculate={() => {
            setMenu(null)
            setCleaning({ mode: 'calculate', cols: [menu.col] })
          }}
          onLookUp={() => {
            setMenu(null)
            setLooking({ col: menu.col })
          }}
          onClose={() => setMenu(null)}
        />
      )}
      {cleaning && (
        <CleanPanel
          mode={cleaning.mode}
          table={table}
          picked={cleaning.cols}
          last={last}
          onApply={(cleaned, step) => change(cleaned.table, carryView(view, table, cleaned), [asDone(step)])}
          onUndo={undo}
          onLookUp={() => {
            setCleaning(null)
            setLooking({ col: cleaning.cols?.length === 1 ? cleaning.cols[0] : null })
          }}
          onClose={() => setCleaning(null)}
        />
      )}
      {looking && (
        <LookupPanel
          table={table}
          col={looking.col}
          sheets={sheets}
          onApply={(found, done) => {
            change(found.table, view, [{ label: done, step: null }])
            setReveal({ col: table.columns.length })
          }}
          onClose={() => setLooking(null)}
        />
      )}
      {summing && <SummaryPanel table={table} rows={outRows} picks={picks} onOpen={onPullOut} onClose={() => setSumming(false)} />}
      {converting && <ConvertPanel table={table} cols={outCols} rows={outRows} view={view} clean={tab.clean.flatMap((d) => d.step ?? [])} lookedUp={tab.clean.some((d) => !d.step)} name={label} onClose={() => setConverting(false)} />}
      {recipes && <RecipePanel table={table} fileName={fileName} sheetName={tab.name} onShow={(run) => (run.table === table ? onChange({ view: run.view }) : change(run.table, run.view, run.cleaned.map(asDone)))} onClose={() => setRecipes(false)} />}
    </div>
  )
}
