import { useEffect, useMemo, useRef, useState } from 'react'
import { CellText, type OpenCell } from './CellText'
import { ColumnEdge } from './ColumnEdge'
import { useColumnMove } from './columnMove'
import { Icon } from './Icon'
import { usePort, windowOf } from './scroll'
import { textAt, type Table, type View } from './table'
import { fitWidth, layOut, type Widths } from './widths'

export const HEAD = 42
const GUTTER = 64

export interface GridProps {
  table: Table
  rows: number[]
  cols: number[]
  view: View
  rowHeight: number
  widths: Widths
  /** Column to scroll to; a new object scrolls again. */
  reveal: { col: number } | null
  onPickColumn: (col: number) => void
  onPickRow: (index: number, range: boolean) => void
  onMenu: (col: number, anchor: DOMRect) => void
  onKeep: (col: number, text: string) => void
  onOpen: (cell: OpenCell) => void
  onResize: (col: number, width: number) => void
  /** Move a column to a gap between the ones in view, where 0 is before the first. */
  onMove: (col: number, slot: number) => void
}

export function Grid({ table, rows, cols, view, rowHeight, widths, reveal, onPickColumn, onPickRow, onMenu, onKeep, onOpen, onResize, onMove }: GridProps) {
  const box = useRef<HTMLDivElement>(null)
  const port = usePort(box)

  // Results changed, so the old scroll position no longer points at anything meaningful.
  useEffect(() => {
    box.current!.scrollTop = 0
  }, [rows])

  // Kept here until the drag ends, so only the grid is drawn again on every move.
  const [drag, setDrag] = useState<Widths | null>(null)
  const lefts = useMemo(
    () => layOut(cols.map((c) => table.columns[c]), { ...widths, ...drag }, GUTTER, port.width),
    [table, cols, port.width, widths, drag],
  )

  const moving = useColumnMove(box, cols, lefts, onMove)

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
    if (i < 0) return
    if (lefts[i] < el.scrollLeft + GUTTER) el.scrollLeft = lefts[i] - GUTTER
    else if (lefts[i + 1] > el.scrollLeft + el.clientWidth) el.scrollLeft = lefts[i + 1] - el.clientWidth
    // Only a new request scrolls; a resize must not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal])

  // Only the cells on screen exist in the page. That is what keeps a huge sheet smooth.
  const down = windowOf(rows.length, rowHeight, port.height - HEAD, port.top)
  const shown = cols.map((c, i) => ({ c, left: lefts[i], width: lefts[i + 1] - lefts[i] })).filter(({ left, width }) => left + width > port.left && left < port.left + port.width)

  const picked = useMemo(() => new Set(view.picks), [view.picks])
  const pickedRows = useMemo(() => new Set(view.rowPicks), [view.rowPicks])
  const filtered = new Set(view.filters.map((f) => f.col))
  const total = lefts[lefts.length - 1]

  return (
    <div className="grid" ref={box} role="table" aria-rowcount={rows.length + 1} aria-colcount={cols.length + 1} tabIndex={0} aria-label="Sheet">
      <div className={`grid-head ${moving.col === null ? '' : 'moving'}`} role="row" style={{ width: total, height: HEAD }} {...moving.handlers}>
        <div className="corner" role="columnheader" style={{ width: GUTTER }}>
          Row
        </div>
        {shown.map(({ c, left, width }) => {
          const column = table.columns[c]
          const sorted = view.sort?.col === c ? (view.sort.desc ? 'descending' : 'ascending') : undefined
          return (
            <div key={c} role="columnheader" aria-sort={sorted} className={`head ${column.kind} ${picked.has(c) ? 'picked' : ''} ${moving.col === c ? 'lifted' : ''}`} style={{ left, width }}>
              <button className="head-name" data-col={c} aria-pressed={picked.has(c)} data-full="" onClick={() => onPickColumn(c)}>
                {column.name}
              </button>
              <button className={`head-menu ${sorted || filtered.has(c) ? 'active' : ''}`} aria-label={`Sort and filter ${column.name}`} onClick={(e) => onMenu(c, e.currentTarget.getBoundingClientRect())}>
                <Icon name={sorted === 'ascending' ? 'up' : 'down'} />
              </button>
              <ColumnEdge name={column.name} width={width} onDrag={(w) => setDrag(w === null ? null : { [column.name]: w })} onResize={(w) => onResize(c, w)} onFit={(head) => fit(c, head)} />
            </div>
          )
        })}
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
            <div key={r} role="row" aria-rowindex={i + 2} className={`row ${on ? 'picked' : ''}`} style={{ top: down.at(i), height: rowHeight, width: total }}>
              <button className="gutter" style={{ width: GUTTER }} aria-pressed={on} aria-label={`Pick row ${r + 1}`} data-tip="Pick this row. Hold Shift to pick a range." onClick={(e) => onPickRow(i, e.shiftKey)}>
                {(r + 1).toLocaleString('en-US')}
              </button>
              {shown.map(({ c, left, width }) => {
                const column = table.columns[c]
                const text = textAt(column, r)
                return (
                  <div key={c} role="cell" className={`cell ${column.kind} ${picked.has(c) ? 'picked' : ''} ${moving.col === c ? 'lifted' : ''}`} style={{ left, width }} data-full="" data-from={`${column.name}, row ${r + 1}`}>
                    <CellText column={column} text={text} onKeep={() => onKeep(c, text)} onOpen={(anchor) => onOpen({ col: c, row: r, anchor })} />
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>
    </div>
  )
}
