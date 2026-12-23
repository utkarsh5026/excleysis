import { useEffect, useMemo, useRef } from 'react'
import { Icon } from './Icon'
import { usePort, windowOf } from './scroll'
import { textAt, type Table, type View } from './table'

export const HEAD = 42
const GUTTER = 64

export interface GridProps {
  table: Table
  rows: number[]
  cols: number[]
  view: View
  rowHeight: number
  /** Column to scroll to; a new object scrolls again. */
  reveal: { col: number } | null
  onPickColumn: (col: number) => void
  onPickRow: (index: number, range: boolean) => void
  onMenu: (col: number, anchor: DOMRect) => void
  onKeep: (col: number, text: string) => void
}

export function Grid({ table, rows, cols, view, rowHeight, reveal, onPickColumn, onPickRow, onMenu, onKeep }: GridProps) {
  const box = useRef<HTMLDivElement>(null)
  const port = usePort(box)

  // Results changed, so the old scroll position no longer points at anything meaningful.
  useEffect(() => {
    box.current!.scrollTop = 0
  }, [rows])

  // Spare room is shared out so a narrow table still fills the screen.
  const lefts = useMemo(() => {
    const natural = cols.reduce((n, c) => n + table.columns[c].width, 0)
    const stretch = Math.min(1.8, Math.max(1, (port.width - GUTTER) / (natural || 1)))
    const out = [GUTTER]
    for (const c of cols) out.push(out[out.length - 1] + Math.floor(table.columns[c].width * stretch))
    return out
  }, [table, cols, port.width])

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
      <div className="grid-head" role="row" style={{ width: total, height: HEAD }}>
        <div className="corner" role="columnheader" style={{ width: GUTTER }}>
          Row
        </div>
        {shown.map(({ c, left, width }) => {
          const column = table.columns[c]
          const sorted = view.sort?.col === c ? (view.sort.desc ? 'descending' : 'ascending') : undefined
          return (
            <div key={c} role="columnheader" aria-sort={sorted} className={`head ${column.kind} ${picked.has(c) ? 'picked' : ''}`} style={{ left, width }}>
              <button className="head-name" aria-pressed={picked.has(c)} title={column.name} onClick={() => onPickColumn(c)}>
                {column.name}
              </button>
              <button className={`head-menu ${sorted || filtered.has(c) ? 'active' : ''}`} aria-label={`Sort and filter ${column.name}`} onClick={(e) => onMenu(c, e.currentTarget.getBoundingClientRect())}>
                <Icon name={sorted === 'ascending' ? 'up' : 'down'} />
              </button>
            </div>
          )
        })}
      </div>
      <div style={{ position: 'relative', height: down.length, width: total }}>
        {rows.slice(down.first, down.last).map((r, k) => {
          const i = down.first + k
          const on = pickedRows.has(r)
          return (
            <div key={r} role="row" aria-rowindex={i + 2} className={`row ${on ? 'picked' : ''}`} style={{ top: down.at(i), height: rowHeight, width: total }}>
              <button className="gutter" style={{ width: GUTTER }} aria-pressed={on} aria-label={`Pick row ${r + 1}`} title="Pick this row. Hold Shift to pick a range." onClick={(e) => onPickRow(i, e.shiftKey)}>
                {(r + 1).toLocaleString('en-US')}
              </button>
              {shown.map(({ c, left, width }) => {
                const column = table.columns[c]
                const text = textAt(column, r)
                return (
                  <div key={c} role="cell" className={`cell ${column.kind} ${picked.has(c) ? 'picked' : ''}`} style={{ left, width }} title={text.length > 30 ? text : undefined}>
                    {column.kind === 'text' && text ? (
                      <button title={text.length > 30 ? text : `Keep only rows where ${column.name} is ${text}`} onClick={() => onKeep(c, text)}>
                        {text}
                      </button>
                    ) : (
                      text
                    )}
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
