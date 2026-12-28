import { useEffect, useMemo, useRef } from 'react'
import { CellText } from './CellText'
import { cellLook, gridLook, HEAD, NAME_TIP, type GridProps } from './Grid'
import { Icon } from './Icon'
import { useKeepPlace, usePort, windowOf } from './scroll'
import { layoutOf } from './settings'
import { textAt } from './table'
import { useNameLines, useRowSizes } from './wrap'

/** The sheet turned on its side: column names run down the left, and each row of the sheet is a column. */
export function FlippedGrid({ table, rows, cols, view, settings, reveal, copied, onName, onPickRow, onMenu, onKeep, onOpen }: GridProps) {
  const box = useRef<HTMLDivElement>(null)
  const port = usePort(box)
  const { font, lineHeight, rowHeight, fit, textScale, widthScale } = useMemo(() => layoutOf(settings), [settings])

  useEffect(() => {
    box.current!.scrollLeft = 0
  }, [rows])

  const [nameWidth, natural] = useMemo(() => {
    let name = 0
    let value = 0
    for (const c of cols) {
      name = Math.max(name, table.columns[c].name.length)
      value = Math.max(value, table.columns[c].width)
    }
    return [Math.min(280, Math.max(120, Math.round(name * 8.2 * textScale + 52))), Math.round(Math.min(240, value) * widthScale)]
  }, [table, cols, textScale, widthScale])
  // On a phone the names must leave room for the values. styles.css places the "Nothing matches" note by the same limits.
  const side = Math.min(nameWidth, Math.floor(port.width * 0.45))
  const room = port.width - side
  // A few rows share the whole screen, so long text has space.
  const width = Math.max(natural, Math.min(640, Math.floor(room / (rows.length || 1))))

  const across = windowOf(rows.length, width, room, port.left)
  const nameLines = useNameLines(
    cols.map((c) => table.columns[c].name),
    cols.map(() => side),
    font,
    fit,
  )
  const sizes = useRowSizes({ table, rows, cols, widths: cols.map(() => width), font, lineHeight, rowHeight, fit, flipped: true, nameLines })
  const down = windowOf(cols.length, sizes, port.height - HEAD, port.top)
  useKeepPlace(box, sizes, down)
  const shown = rows.slice(across.first, across.last).map((r, k) => ({ r, i: across.first + k, left: side + across.at(across.first + k) }))
  const total = side + across.length

  useEffect(() => {
    if (!reveal) return
    const el = box.current!
    const i = cols.indexOf(reveal.col)
    if (i < 0) return
    const top = down.scrollTo(i)
    const height = down.sizeOf(i)
    const space = el.clientHeight - HEAD
    if (top < el.scrollTop) el.scrollTop = top
    else if (top + height > el.scrollTop + space) el.scrollTop = Math.min(top, top + height - space)
    // Only a new request scrolls; a resize must not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal])

  const picked = useMemo(() => new Set(view.picks), [view.picks])
  const pickedRows = useMemo(() => new Set(view.rowPicks), [view.rowPicks])
  const filtered = new Set(view.filters.map((f) => f.col))

  const look = gridLook(settings)

  return (
    <div className={`${look.className} flipped`} style={look.style} ref={box} role="table" aria-rowcount={cols.length + 1} aria-colcount={rows.length + 1} tabIndex={0} aria-label="Sheet, flipped">
      <div className="grid-head" role="row" style={{ width: total, height: HEAD }}>
        <div className="corner" role="columnheader" style={{ width: side }}>
          Row
        </div>
        {shown.map(({ r, i, left }) => {
          const on = pickedRows.has(r)
          return (
            <div key={r} role="columnheader" aria-colindex={i + 2} className={`record ${on ? 'picked' : ''}`} style={{ left, width }}>
              <button aria-pressed={on} aria-label={`Pick row ${r + 1}`} data-tip="Pick this row. Hold Shift to pick a range." onClick={(e) => onPickRow(i, e.shiftKey)}>
                {(r + 1).toLocaleString('en-US')}
              </button>
            </div>
          )
        })}
      </div>
      <div style={{ position: 'relative', height: down.length, width: total }}>
        {cols.slice(down.first, down.last).map((c, k) => {
          const i = down.first + k
          const column = table.columns[c]
          const on = picked.has(c)
          const sorted = view.sort?.col === c ? (view.sort.desc ? 'descending' : 'ascending') : undefined
          return (
            <div key={c} role="row" aria-rowindex={i + 2} className={`row ${i % 2 ? 'odd' : ''}`} style={{ top: down.at(i), height: down.sizeOf(i), width: total }}>
              <div role="rowheader" aria-sort={sorted} aria-selected={on} className={`head ${on ? 'picked' : ''} ${copied === c ? 'copied' : ''}`} style={{ width: side }}>
                <button className="head-name" data-full="" data-tip={NAME_TIP} onClick={(e) => onName(c, e.detail)}>
                  {column.name}
                </button>
                <button className={`head-menu ${sorted || filtered.has(c) ? 'active' : ''}`} aria-label={`Sort and filter ${column.name}`} onClick={(e) => onMenu(c, e.currentTarget.getBoundingClientRect())}>
                  <Icon name={sorted === 'ascending' ? 'up' : 'down'} />
                </button>
              </div>
              {shown.map(({ r, left }) => {
                const text = textAt(column, r)
                const marks = Number(on) + Number(pickedRows.has(r))
                return (
                  <div key={r} role="cell" className={`cell ${cellLook(settings, column, r)} ${marks ? 'picked' : ''} ${marks === 2 ? 'both' : ''}`} style={{ left, width }} data-full="" data-from={`${column.name}, row ${r + 1}`}>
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
