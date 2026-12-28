import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { CellText, type OpenCell } from './CellText'
import { ColumnEdge } from './ColumnEdge'
import { useColumnMove } from './columnMove'
import { Icon } from './Icon'
import { useKeepPlace, usePort, windowOf } from './scroll'
import { layoutOf, type Settings } from './settings'
import { isNegative, textAt, type Column, type Table, type View } from './table'
import { fitWidth, layOut, type Widths } from './widths'
import { isProse, MOST_LINES, useNameLines, useRowSizes, wrappedWidth } from './wrap'

export const HEAD = 42
export const NAME_TIP = 'Click to copy, double-click to select'
const GUTTER = 64
/** Frozen columns may take up this much of the width, so the others can still be seen. */
const MOST_FROZEN = 0.65

/** Classes and text size shared by both ways of drawing the sheet. */
export const gridLook = (settings: Settings) => {
  const { font, lineHeight, padding, fit } = layoutOf(settings)
  return {
    className: `grid lines-${settings.gridlines} ${settings.stripes ? 'striped' : ''} ${fit ? 'fit' : ''}`,
    style: { fontSize: font, '--lines': fit ? MOST_LINES : settings.lines, '--line-height': `${lineHeight}px`, '--above': `${Math.floor(padding / 2)}px` } as CSSProperties,
  }
}
export const cellLook = (settings: Settings, column: Column, row: number) => `${settings.lines !== '1' && isProse(column, textAt(column, row)) ? 'wrap' : ''} ${settings.negatives && isNegative(column, row) ? 'negative' : ''}`

export interface GridProps {
  table: Table
  rows: number[]
  cols: number[]
  view: View
  settings: Settings
  widths: Widths
  /** Column to scroll to; a new object scrolls again. */
  reveal: { col: number } | null
  /** The column just copied, which lights up for a moment. */
  copied: number | null
  /** A click on a column's name, with the click's count. */
  onName: (col: number, count: number) => void
  onPickRow: (index: number, range: boolean) => void
  onMenu: (col: number, anchor: DOMRect) => void
  onKeep: (col: number, text: string) => void
  onOpen: (cell: OpenCell) => void
  onResize: (col: number, width: number) => void
  /** Move a column to a gap between the ones in view, where 0 is before the first. */
  onMove: (col: number, slot: number) => void
}

export function Grid({ table, rows, cols, view, settings, widths, reveal, copied, onName, onPickRow, onMenu, onKeep, onOpen, onResize, onMove }: GridProps) {
  const box = useRef<HTMLDivElement>(null)
  const port = usePort(box)
  const { font, lineHeight, rowHeight, fit: fitted, widthScale, freeze } = useMemo(() => layoutOf(settings), [settings])

  // Results changed, so the old scroll position no longer points at anything meaningful.
  useEffect(() => {
    box.current!.scrollTop = 0
  }, [rows])

  // Kept here until the drag ends, so only the grid is drawn again on every move.
  const [drag, setDrag] = useState<Widths | null>(null)
  const settled = useMemo(() => {
    const columns = cols.map((c) => {
      const column = table.columns[c]
      const width = column.width * widthScale
      return { name: column.name, width: fitted ? wrappedWidth(column, table.rowCount, width, font, port.width - GUTTER) : width }
    })
    return layOut(columns, widths, GUTTER, port.width)
  }, [table, cols, port.width, widths, widthScale, fitted, font])
  const lefts = useMemo(() => {
    if (!drag) return settled
    const columns = cols.map((c, i) => ({ name: table.columns[c].name, width: settled[i + 1] - settled[i] }))
    return layOut(columns, drag, GUTTER, 0)
  }, [table, cols, settled, drag])

  let frozen = Math.min(freeze, cols.length)
  while (frozen && lefts[frozen] > port.width * MOST_FROZEN) frozen--
  /** Where the part that scrolls sideways begins. */
  const side = lefts[frozen]

  const moving = useColumnMove(box, cols, lefts, frozen, onMove)

  const fit = (c: number, head: Element) => {
    const column = table.columns[c]
    const pen = document.createElement('canvas').getContext('2d')!
    const style = getComputedStyle(box.current!)
    const measure = (weight: string) => {
      pen.font = `${weight} ${style.fontSize} ${style.fontFamily}`
      return (text: string) => pen.measureText(text.replace(/\s+/g, ' ')).width
    }
    const name = measure('600')(column.name) + head.querySelector('.head-menu')!.clientWidth + 14
    onResize(c, fitWidth(name, new Set(rows.map((r) => textAt(column, r))), measure(style.fontWeight), 26))
  }

  useEffect(() => {
    if (!reveal) return
    const el = box.current!
    const i = cols.indexOf(reveal.col)
    if (i < frozen) return
    if (lefts[i] < el.scrollLeft + side) el.scrollLeft = lefts[i] - side
    else if (lefts[i + 1] > el.scrollLeft + el.clientWidth) el.scrollLeft = lefts[i + 1] - el.clientWidth
    // Only a new request scrolls; a resize must not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal])

  // Only the cells on screen exist in the page. That is what keeps a huge sheet smooth.
  // Rows take their new heights when a drag ends, so they do not jump about during it.
  const colWidths = cols.map((_c, i) => settled[i + 1] - settled[i])
  const nameLines = useNameLines(
    cols.map((c) => table.columns[c].name),
    colWidths,
    font,
    fitted,
  )
  const headHeight = HEAD + (Math.max(1, ...nameLines) - 1) * lineHeight
  const sizes = useRowSizes({ table, rows, cols, widths: colWidths, font, lineHeight, rowHeight, fit: fitted })
  const down = windowOf(rows.length, sizes, port.height - headHeight, port.top)
  useKeepPlace(box, sizes, down)
  const placed = cols.map((c, i) => ({ c, left: lefts[i], width: lefts[i + 1] - lefts[i] }))
  const still = placed.slice(0, frozen)
  const shown = placed.slice(frozen).filter(({ left, width }) => left + width > port.left + side && left < port.left + port.width)

  const picked = useMemo(() => new Set(view.picks), [view.picks])
  const pickedRows = useMemo(() => new Set(view.rowPicks), [view.rowPicks])
  const filtered = new Set(view.filters.map((f) => f.col))
  const total = lefts[lefts.length - 1]

  const head = ({ c, left, width }: (typeof placed)[number]) => {
    const column = table.columns[c]
    const sorted = view.sort?.col === c ? (view.sort.desc ? 'descending' : 'ascending') : undefined
    return (
      <div key={c} role="columnheader" aria-sort={sorted} aria-selected={picked.has(c)} className={`head ${column.kind} ${picked.has(c) ? 'picked' : ''} ${copied === c ? 'copied' : ''} ${moving.col === c ? 'lifted' : ''}`} style={{ left, width }}>
        <button className="head-name" data-col={c} data-full="" data-tip={NAME_TIP} onClick={(e) => onName(c, e.detail)}>
          {column.name}
        </button>
        <button className={`head-menu ${sorted || filtered.has(c) ? 'active' : ''}`} aria-label={`Sort and filter ${column.name}`} onClick={(e) => onMenu(c, e.currentTarget.getBoundingClientRect())}>
          <Icon name={sorted === 'ascending' ? 'up' : 'down'} />
        </button>
        <ColumnEdge name={column.name} width={width} onDrag={(w) => setDrag(w === null ? null : { [column.name]: w })} onResize={(w) => onResize(c, w)} onFit={(el) => fit(c, el)} />
      </div>
    )
  }
  const cell = (r: number, { c, left, width }: (typeof placed)[number]) => {
    const column = table.columns[c]
    const text = textAt(column, r)
    return (
      <div key={c} role="cell" className={`cell ${column.kind} ${cellLook(settings, column, r)} ${picked.has(c) ? 'picked' : ''} ${moving.col === c ? 'lifted' : ''}`} style={{ left, width }} data-full="" data-from={`${column.name}, row ${r + 1}`}>
        <CellText column={column} text={text} onKeep={() => onKeep(c, text)} onOpen={(anchor) => onOpen({ col: c, row: r, anchor })} />
      </div>
    )
  }
  /** Holds the row numbers and any frozen columns at the left edge. */
  const pinned = (inside: ReactNode) => (
    <div className={`frozen ${frozen ? 'pinned' : ''}`} role="presentation" style={{ width: side }}>
      {inside}
    </div>
  )
  const look = gridLook(settings)

  return (
    <div {...look} ref={box} role="table" aria-rowcount={rows.length + 1} aria-colcount={cols.length + 1} tabIndex={0} aria-label="Sheet">
      <div className={`grid-head ${moving.col === null ? '' : 'moving'}`} role="row" style={{ width: total, height: headHeight }} {...moving.handlers}>
        {pinned(
          <>
            <div className="corner" role="columnheader" style={{ width: GUTTER }}>
              Row
            </div>
            {still.map(head)}
          </>,
        )}
        {shown.map(head)}
        {moving.line !== null && <div className="drop-line" style={{ left: Math.min(moving.line, total - 2) - 1, height: port.height }} />}
        {moving.col !== null && (
          <div ref={moving.label} className="move-label" aria-hidden="true">
            {table.columns[moving.col].name}
          </div>
        )}
      </div>
      <div style={{ position: 'relative', height: down.length, width: total }}>
        {rows.slice(down.first, down.last).map((r, k) => {
          const i = down.first + k
          const on = pickedRows.has(r)
          return (
            <div key={r} role="row" aria-rowindex={i + 2} className={`row ${i % 2 ? 'odd' : ''} ${on ? 'picked' : ''}`} style={{ top: down.at(i), height: down.sizeOf(i), width: total }}>
              {pinned(
                <>
                  <button className="gutter" style={{ width: GUTTER }} aria-pressed={on} aria-label={`Pick row ${r + 1}`} data-tip="Pick this row. Hold Shift to pick a range." onClick={(e) => onPickRow(i, e.shiftKey)}>
                    {(r + 1).toLocaleString('en-US')}
                  </button>
                  {still.map((at) => cell(r, at))}
                </>,
              )}
              {shown.map((at) => cell(r, at))}
            </div>
          )
        })}
      </div>
    </div>
  )
}
