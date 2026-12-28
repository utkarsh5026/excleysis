import { useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { ACCEPT, call } from './client'
import { CellReader } from './CellReader'
import type { OpenCell } from './CellText'
import { CleanPanel, type Mode } from './CleanPanel'
import { carryView, stepLabel, type CleanStep } from './clean'
import { useColumnClick } from './columnClick'
import { ColumnMenu } from './ColumnMenu'
import { ColumnRail } from './ColumnRail'
import { ConvertPanel } from './ConvertPanel'
import { FlippedGrid } from './FlippedGrid'
import { Grid } from './Grid'
import { HeroDemo } from './HeroDemo'
import { HOSTED } from './hosted'
import { Icon } from './Icon'
import { fromClipboard } from './paste'
import { PastePanel } from './PastePanel'
import { LookupPanel, type Source } from './LookupPanel'
import { arrange, moveColumn } from './order'
import { addBeside, companions, MAX_PANES, paneColumns, remove, showTab, type Shown } from './panes'
import { RecipePanel } from './RecipePanel'
import { sampleCsv } from './sample'
import { savedSettings, saveSettings, type Settings } from './settings'
import { SettingsPanel } from './SettingsPanel'
import { SummaryPanel } from './SummaryPanel'
import { ThemeButton } from './ThemeButton'
import { columnText, describeNumbers, emptyView, extract, plural, serialToIso, toTsv, visibleRows, type Filter, type Table, type View } from './table'
import { ToolsMenu } from './ToolsMenu'
import { WhatsNewButton } from './WhatsNew'
import type { Widths } from './widths'

/** A change made to a sheet. `step` is null when a recipe cannot repeat it. */
interface Done {
  label: string
  step: CleanStep | null
}
const asDone = (step: CleanStep): Done => ({ label: stepLabel(step), step })

interface Book {
  id: number
  /** The file's name. */
  name: string
}

/** A file on its way in. */
interface Incoming {
  name: string
  read: () => Promise<ArrayBuffer>
}

interface Tab {
  id: number
  /** The file it came from. */
  book: number
  name: string
  /** The workbook sheet behind this tab, or null for a pull-out. */
  sheet: string | null
  /** Loaded the first time the tab is opened. */
  table: Table | null
  /** What to say while the sheet is being read. */
  busy?: string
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

const watchSize = (changed: () => void) => {
  addEventListener('resize', changed)
  return () => removeEventListener('resize', changed)
}

export function App() {
  const [books, setBooks] = useState<Book[]>([])
  const [tabs, setTabs] = useState<Tab[]>([])
  const [shown, setShown] = useState<Shown>({ panes: [], active: 0 })
  /** Names of the files still being opened. */
  const [opening, setOpening] = useState<string[]>([])
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)
  const [pasting, setPasting] = useState(false)
  const [settings, setSettings] = useState(savedSettings)
  const width = useSyncExternalStore(watchSize, () => window.innerWidth)
  const fileInput = useRef<HTMLInputElement>(null)
  const sheetTabs = useRef<HTMLElement>(null)

  const patchTab = (id: number, patch: Partial<Tab>) => setTabs((all) => all.map((t) => (t.id === id ? { ...t, ...patch } : t)))
  // Several files can fail together, and each one needs its reason.
  const fail = (text: string) => setError((before) => (before ? `${before}. ${text}` : text))

  const load = async (tab: Tab, headerRow?: number) => {
    patchTab(tab.id, { busy: `Reading ${tab.name}` })
    try {
      const table = await call('read', tab.book, tab.sheet!, headerRow)
      patchTab(tab.id, { table, view: emptyView, clean: [], past: [], busy: '' })
    } catch (e) {
      patchTab(tab.id, { busy: '' })
      fail(`Could not read ${tab.name}: ${message(e)}`)
    }
  }
  /** Changes what is on screen, reading any sheet that has not been opened before. */
  const display = (next: Shown) => {
    setError('')
    setShown(next)
    for (const t of tabs) if (next.panes.includes(t.id) && !t.table && !t.busy) void load(t)
  }

  /** Adds files to the ones already open. Several at once are shown side by side. */
  const open = async (files: Incoming[]) => {
    setError('')
    setOpening((all) => [...all, ...files.map((f) => f.name)])
    let opened = 0
    for (const { name, read } of files) {
      try {
        const book: Book = { id: nextId++, name }
        const sheets = await call('open', book.id, await read(), name)
        const next = sheets.map((sheet): Tab => ({ id: nextId++, book: book.id, name: sheet, sheet, table: null, view: emptyView, clean: [], past: [] }))
        const first = next[0]
        setBooks((all) => [...all, book])
        setTabs((all) => [...all, ...next])
        if (opened < MAX_PANES) {
          const place = opened
          setShown((now) => (files.length === 1 ? showTab(now, first.id) : place ? addBeside(now, first.id) : { panes: [first.id], active: first.id }))
          void load(first)
        }
        opened++
      } catch (e) {
        fail(`Could not open ${name}: ${message(e)}`)
      }
      setOpening((all) => all.toSpliced(all.indexOf(name), 1))
    }
  }
  const openFiles = (files: Iterable<File>) => open(Array.from(files, (file) => ({ name: file.name, read: () => file.arrayBuffer() })))

  const openHandles = (handles: readonly FileSystemFileHandle[]) => open(handles.map((h) => ({ name: h.name, read: async () => (await h.getFile()).arrayBuffer() })))

  const latest = useRef({ openFiles, openHandles, open })
  useEffect(() => {
    latest.current = { openFiles, openHandles, open }
  })
  // A paste anywhere on the page opens what was copied, unless it is going into a box or an open panel.
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const target = e.target instanceof Element ? e.target : null
      if (!e.clipboardData || target?.closest('input, textarea, select, [contenteditable], dialog')) return
      const pasted = fromClipboard({ text: e.clipboardData.getData('text/plain'), html: e.clipboardData.getData('text/html') })
      if (!pasted) return
      e.preventDefault()
      void latest.current.open([{ name: pasted.name, read: async () => pasted.data }])
    }
    addEventListener('paste', paste)
    return () => removeEventListener('paste', paste)
  }, [])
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
      void latest.current.openFiles(e.dataTransfer.files)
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
    launchQueue?.setConsumer(({ files }) => void latest.current.openHandles(files ?? []))
  }, [])

  // With a few files open, the tab in use can be past the end of the row.
  useEffect(() => {
    sheetTabs.current?.querySelector('.tab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [shown.active])

  const { panes, active } = shown
  const tab = tabs.find((t) => t.id === active)
  const split = panes.length > 1
  const busy = opening.length ? `Opening ${opening[0]}` : ''
  const bookName = (id: number) => books.find((b) => b.id === id)!.name

  const pullOut = (from: Tab, table: Table, name: string) => {
    const next: Tab = { id: nextId++, book: from.book, name, sheet: null, table, view: emptyView, clean: [], past: [] }
    setTabs((all) => [...all, next])
    setShown((now) => showTab(now, next.id))
  }
  const closeTabs = (gone: Tab[]) => {
    const left = tabs.filter((t) => !gone.includes(t))
    const ids = gone.map((t) => t.id)
    setTabs((all) => all.filter((t) => !ids.includes(t.id)))
    display(remove(shown, ids, (left.find((t) => t.book === tab!.book) ?? left[0]).id))
  }
  const closeBook = (id: number) => {
    closeTabs(tabs.filter((t) => t.book === id))
    setBooks((all) => all.filter((b) => b.id !== id))
    void call('close', id)
  }
  /** The sheets a tab can look values up in, its own file's first. */
  const sourcesFor = (own: Tab): Source[] =>
    tabs
      .filter((t) => t.id !== own.id)
      .sort((a, b) => Number(b.book === own.book) - Number(a.book === own.book))
      .map((t) => ({ id: String(t.id), name: t.book === own.book ? t.name : `${bookName(t.book)}, ${t.name}`, table: t.table, read: () => call('read', t.book, t.sheet!) }))

  const picker = (
    <input
      ref={fileInput}
      type="file"
      multiple
      accept={ACCEPT}
      hidden
      onChange={(e) => {
        void openFiles(e.target.files ?? [])
        e.target.value = ''
      }}
    />
  )
  const overlay = (
    <>
      {dragging && <div className="drop">Drop files to open them</div>}
      {pasting && <PastePanel onOpen={(p) => void open([{ name: p.name, read: async () => p.data }])} onClose={() => setPasting(false)} />}
    </>
  )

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
              {busy || 'Open files'}
            </button>
            <button className="outline big" disabled={!!busy} onClick={() => setPasting(true)}>
              Paste a table
            </button>
            <button className="outline big" disabled={!!busy} onClick={() => open([{ name: 'Sample orders.csv', read: async () => new TextEncoder().encode(sampleCsv()).buffer as ArrayBuffer }])}>
              Try sample data
            </button>
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <p className="quiet">Or drop files anywhere: Excel, CSV, JSON or OpenDocument. Open several to see them side by side. You can also paste cells copied from another sheet or a web page. They are read inside your browser and never uploaded.</p>
          {HOSTED && (
            <p className="quiet">
              Want your own copy? <a href="excleysis.html" download="Excleysis.html">Download it as one file</a> (1 MB) and double-click to open it. Nothing to install, and it works without internet.
            </p>
          )}
        </div>
        <HeroDemo />
      </main>
    )
  }

  const columns = paneColumns(panes.length, width)
  const compact = width / columns <= 760

  return (
    <div className="app">
      {picker}
      {overlay}
      <header className="top">
        <nav aria-label="Sheets" ref={sheetTabs}>
          {books.map((b) => (
            <div key={b.id} className="file" role="group" aria-label={b.name}>
              <div className="file-name">
                <h1 data-full="">{b.name}</h1>
                {books.length > 1 && (
                  <button className="tab-close" aria-label={`Close ${b.name}`} data-tip="Close this file and its tabs" onClick={() => closeBook(b.id)}>
                    <Icon name="close" />
                  </button>
                )}
              </div>
              {tabs
                .filter((t) => t.book === b.id)
                .map((t) => (
                  <span key={t.id} className={`tab ${t.id === active ? 'on' : panes.includes(t.id) ? 'shown' : ''}`}>
                    <button aria-current={t.id === active ? 'page' : undefined} onClick={() => display(showTab(shown, t.id))}>
                      {t.name}
                    </button>
                    {split && panes.length < MAX_PANES && !panes.includes(t.id) && (
                      <button className="tab-close" aria-label={`Show ${t.name} beside the others`} data-tip="Show beside the others" onClick={() => display(addBeside(shown, t.id))}>
                        <Icon name="split" />
                      </button>
                    )}
                    {t.sheet === null && (
                      <button className="tab-close" aria-label={`Close ${t.name}`} onClick={() => closeTabs([t])}>
                        <Icon name="close" />
                      </button>
                    )}
                  </span>
                ))}
            </div>
          ))}
        </nav>
        {tabs.length > 1 && (
          <button
            className="plain split-button"
            aria-label="Side by side"
            aria-pressed={split}
            data-tip={split ? 'Go back to one sheet' : books.length > 1 ? 'See your open files at the same time' : 'See two sheets at the same time'}
            onClick={() => display({ panes: split ? [active] : [active, ...companions(tabs, active)], active })}
          >
            <Icon name="split" />
            <span>Side by side</span>
          </button>
        )}
        <button className="plain paste-open" onClick={() => setPasting(true)}>
          Paste
        </button>
        <button className="outline" onClick={() => fileInput.current!.click()}>
          Open files
        </button>
        <WhatsNewButton />
        <ThemeButton />
      </header>
      {error && (
        <p className="error banner" role="alert">
          {error}
        </p>
      )}
      <main className={`panes ${split ? 'split' : ''} ${compact ? 'compact' : ''}`} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {panes.map((id, i) => {
          const t = tabs.find((x) => x.id === id)!
          const title = `${bookName(t.book)}, ${t.name}`
          const use = () => setShown((now) => (now.panes.includes(id) && now.active !== id ? { ...now, active: id } : now))
          const status = t.busy || (id === active ? busy : '')
          return (
            // The click matters as well as the press: a menu closing in another pane takes the focus back there in between.
            <section key={id} className={`pane ${id === active ? 'on' : ''}`} aria-label={split ? title : undefined} style={{ gridColumn: columns === 2 && i === panes.length - 1 && i % 2 === 0 ? 'span 2' : undefined }} onPointerDownCapture={use} onClickCapture={use} onFocusCapture={use}>
              {split && (
                <header className="pane-head">
                  <strong data-full="">{bookName(t.book)}</strong>
                  <span data-full="">{t.name}</span>
                  <button className="tab-close" aria-label={`Hide ${title}`} data-tip="Hide this pane. The file stays open." onClick={() => display(remove(shown, [id], id))}>
                    <Icon name="close" />
                  </button>
                </header>
              )}
              {t.table ? (
                <Sheet
                  fileName={bookName(t.book)}
                  tab={{ ...t, table: t.table }}
                  sheets={sourcesFor(t)}
                  busy={status}
                  compact={compact}
                  settings={settings}
                  onSettings={(next) => {
                    setSettings(next)
                    saveSettings(next)
                  }}
                  onChange={(patch) => patchTab(id, patch)}
                  onHeader={(n) => {
                    setError('')
                    void load(t, n)
                  }}
                  onPullOut={(table, name) => pullOut(t, table, name)}
                />
              ) : (
                <p className="loading" role="status">
                  {status}
                </p>
              )}
            </section>
          )
        })}
      </main>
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
  /** There is little width, on a phone or beside other sheets. */
  compact: boolean
  settings: Settings
  onSettings: (settings: Settings) => void
  onChange: (patch: Partial<Tab>) => void
  onHeader: (row: number) => void
  onPullOut: (table: Table, name: string) => void
}

function Sheet({ fileName, tab, sheets, busy, compact, settings, onSettings, onChange, onHeader, onPullOut }: SheetProps) {
  const { table, view, flipped = false, widths = NO_WIDTHS, order = NO_ORDER } = tab
  const Layout = flipped ? FlippedGrid : Grid
  const [adjusting, setAdjusting] = useState<DOMRect | null>(null)
  const [tooling, setTooling] = useState<DOMRect | null>(null)
  // With little width the column list covers the sheet, so there it opens only when asked.
  const [railOver, setRailOver] = useState(false)
  const rail = compact ? railOver : settings.sidebar
  const setRail = (open: boolean) => (compact ? setRailOver(open) : onSettings({ ...settings, sidebar: open }))
  const [menu, setMenu] = useState<{ col: number; anchor: DOMRect } | null>(null)
  const [reading, setReading] = useState<OpenCell | null>(null)
  const [reveal, setReveal] = useState<{ col: number } | null>(null)
  const [converting, setConverting] = useState(false)
  /** Open on these columns, or on all of them when `cols` is null. */
  const [cleaning, setCleaning] = useState<{ mode: Mode; cols: number[] | null } | null>(null)
  const [looking, setLooking] = useState<{ col: number | null } | null>(null)
  const [summing, setSumming] = useState(false)
  const [recipes, setRecipes] = useState(false)
  /** What was just copied, with its column if it was a single one. */
  const [copied, setCopied] = useState<{ text: string; col: number | null } | null>(null)
  const copiedTimer = useRef(0)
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
  const toClipboard = async (text: string, done: string, col: number | null = null) => {
    let said = { text: done, col }
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      said = { text: 'The browser blocked copying', col: null }
    }
    setCopied(said)
    clearTimeout(copiedTimer.current)
    copiedTimer.current = window.setTimeout(() => setCopied(null), 1800)
  }
  const copy = () => toClipboard(toTsv(extract(table, outCols, outRows)), `Copied ${plural(outCols.length, 'column')}, ${plural(outRows.length, 'row')}`)
  const copyColumn = (c: number) => toClipboard(columnText(table.columns[c], outRows), `Copied ${plural(outRows.length, 'value')} from ${table.columns[c].name}`, c)
  const onName = useColumnClick(copyColumn, pickColumn)
  const onRailName = useColumnClick(
    (c) => {
      setReveal({ col: c })
      void copyColumn(c)
    },
    (c) => {
      setReveal({ col: c })
      pickColumn(c)
    },
  )
  const selected = picks.length > 0 || view.rowPicks.length > 0

  const chip = (key: string, text: string, drop: () => void): ReactNode => (
    <button key={key} className="chip" aria-label={`Remove: ${text}`} onClick={drop}>
      <span data-full="">{text}</span>
      <Icon name="close" />
    </button>
  )

  return (
    <div className="sheet">
      <div className="tools" role="toolbar" aria-label="Sheet tools">
        <button className="plain with-icon" aria-pressed={rail} data-tip={rail ? 'Close the column list' : 'Open the column list'} onClick={() => setRail(!rail)}>
          <Icon name="sidebar" />
          Columns
        </button>
        <label className="search">
          <Icon name="search" />
          <input type="search" aria-label="Find in sheet" placeholder="Find in sheet" value={view.query} onChange={(e) => set({ query: e.target.value })} />
        </label>
        <div className="tools-view">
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
            data-tip="Row spacing, column width, text size, gridlines, frozen columns, header row and more"
            // Otherwise this press closes the open panel, and the click right after it opens it again.
            onPointerDown={(e) => adjusting && e.stopPropagation()}
            onClick={(e) => setAdjusting(adjusting ? null : e.currentTarget.getBoundingClientRect())}
          >
            Settings
          </button>
        </div>
        <div className="tools-data">
          <button className="plain with-icon" aria-haspopup="dialog" aria-expanded={!!tooling} onPointerDown={(e) => tooling && e.stopPropagation()} onClick={(e) => setTooling(tooling ? null : e.currentTarget.getBoundingClientRect())}>
            Tools
            <Icon name="down" />
          </button>
          <button className="outline" disabled={!outRows.length} data-tip={selected ? 'Copy what is selected' : 'Copy the whole sheet, as filtered'} onClick={copy}>
            Copy
          </button>
        </div>
        <button className="solid" disabled={!outRows.length} onClick={() => setConverting(true)}>
          Convert
        </button>
      </div>
      <div className="status">
        <span className="count" role="status">
          {busy || (rows.length === table.rowCount ? plural(rows.length, 'row') : `${rows.length.toLocaleString('en-US')} of ${plural(table.rowCount, 'row')}`)}
        </span>
        {filters.map((f) => chip(`f${f.col}`, chipText(table, f), () => set({ filters: filters.filter((x) => x !== f) })))}
        {view.rowPicks.length > 0 && chip('rows', `${plural(view.rowPicks.length, 'row')} picked by hand`, () => set({ rowPicks: [] }))}
        <section className="selection" aria-label="Selection">
          {selected ? (
            <>
              <strong>
                {picks.length ? plural(picks.length, 'column') : 'All columns'}, {plural(outRows.length, 'row')}
              </strong>
              <span data-full="">{facts.length ? facts.slice(0, 3).join('; ') : picks.map((c) => table.columns[c].name).join(', ')}</span>
            </>
          ) : (
            <span data-full="">Click a column name to copy it, or double-click to select it</span>
          )}
        </section>
        {picks.length > 0 && (
          <button className="link" onClick={() => set({ onlyPicks: !view.onlyPicks })}>
            {view.onlyPicks ? 'Show all columns' : 'Hide the rest'}
          </button>
        )}
        {selected && (
          <button className="link" onClick={() => set({ picks: [], rowPicks: [], onlyPicks: false })}>
            Clear selection
          </button>
        )}
        {last && (
          <button className="link" data-tip={last} onClick={undo}>
            Undo change
          </button>
        )}
      </div>
      <div className="sheet-body">
        {rail && (
          <ColumnRail
            table={table}
            order={all}
            picks={view.picks}
            onName={onRailName}
            onPick={(c) => {
              pickColumn(c)
              setReveal({ col: c })
            }}
            onPickAll={(next) => set({ picks: next })}
            onClose={() => setRail(false)}
          />
        )}
        <div className="sheet-main">
          {!table.columns.length || !table.rowCount ? (
            <p className="loading">This sheet has no rows.</p>
          ) : (
            <>
              <Layout table={table} rows={rows} cols={cols} view={view} settings={settings} widths={widths} reveal={reveal} copied={copied?.col ?? null} onName={onName} onPickRow={pickRow} onMenu={(col, anchor) => setMenu({ col, anchor })} onKeep={keep} onOpen={setReading} onResize={(c, width) => onChange({ widths: { ...widths, [table.columns[c].name]: width } })} onMove={move} />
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
          <div className="toast" role="status">
            {copied && <p>{copied.text}</p>}
          </div>
        </div>
      </div>
      {tooling && (
        <ToolsMenu
          anchor={tooling}
          onClose={() => setTooling(null)}
          tools={[
            { name: 'Clean', about: 'Fix spaces, case, dates, blanks and duplicates', disabled: !table.rowCount, run: () => setCleaning({ mode: 'clean', cols: picks.length ? picks : null }) },
            { name: 'Calculate', about: 'Add a column worked out from others', disabled: !table.rowCount, run: () => setCleaning({ mode: 'calculate', cols: picks.length ? picks : null }) },
            { name: 'Summarize', about: 'Group rows and total them, like a pivot table', disabled: !outRows.length, run: () => setSumming(true) },
            { name: 'Pull out', about: 'Open what is selected or in view as a new tab', disabled: !outRows.length, run: () => onPullOut(extract(table, outCols, outRows), label) },
            { name: 'Recipes', about: 'Repeat saved steps on this sheet', run: () => setRecipes(true) },
          ]}
        />
      )}
      {adjusting && (
        <SettingsPanel
          settings={settings}
          anchor={adjusting}
          flipped={flipped}
          headerRow={tab.sheet === null ? null : table.headerRow}
          onHeader={onHeader}
          onResetWidths={!flipped && table.columns.some((c) => Object.hasOwn(widths, c.name)) ? () => onChange({ widths: NO_WIDTHS }) : undefined}
          onResetOrder={all.some((c, i) => c !== i) ? () => onChange({ order: NO_ORDER }) : undefined}
          onChange={onSettings}
          onClose={() => setAdjusting(null)}
        />
      )}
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
          onCopy={() => {
            setMenu(null)
            void copyColumn(menu.col)
          }}
          onSelect={() => pickColumn(menu.col)}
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
