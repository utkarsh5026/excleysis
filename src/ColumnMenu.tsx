import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { usePopup } from './popup'
import { countValues, isoToSerial, serialToIso, tagColor, type Filter, type Table, type View } from './table'

interface Props {
  table: Table
  col: number
  anchor: DOMRect
  view: View
  /** Where the column stands among the `count` in view. */
  place: number
  count: number
  flipped: boolean
  /** Move to a gap between the columns in view, where 0 is before the first. */
  onMove: (slot: number) => void
  onChange: (patch: Partial<View>) => void
  onCopy: () => void
  onSelect: () => void
  onClean: () => void
  onCalculate: () => void
  onLookUp: () => void
  onClose: () => void
}

const LIMIT = 200

export function ColumnMenu({ table, col, anchor, view, place, count, flipped, onMove, onChange, onCopy, onSelect, onClean, onCalculate, onLookUp, onClose }: Props) {
  const column = table.columns[col]
  const box = useRef<HTMLDivElement>(null)
  const [find, setFind] = useState('')
  const values = useMemo(() => (column.kind === 'text' ? countValues(column, table.rowCount) : []), [column, table.rowCount])
  const filter = view.filters.find((f) => f.col === col)
  const chosen = filter?.kind === 'values' ? filter.values : []
  const matches = values.filter(([t]) => t.toLowerCase().includes(find.trim().toLowerCase()))

  // Names near the bottom of a flipped sheet have no room below them, so the menu moves up to fit.
  useLayoutEffect(() => {
    const el = box.current!
    el.style.top = `${Math.max(8, Math.min(anchor.bottom + 6, window.innerHeight - el.offsetHeight - 8))}px`
  }, [anchor])

  usePopup(box, 'input, button', onClose)

  const setFilter = (next: Filter | null) => {
    const rest = view.filters.filter((f) => f.col !== col)
    onChange({ filters: next ? [...rest, next] : rest })
  }
  const toggle = (t: string) => {
    const next = chosen.includes(t) ? chosen.filter((x) => x !== t) : [...chosen, t]
    setFilter(next.length ? { col, kind: 'values', values: next } : null)
  }
  const range = filter?.kind === 'range' ? filter : { min: null, max: null }
  const isDate = column.kind === 'date'
  const percent = !isDate && column.format?.includes('%') ? 100 : 1
  const show = (n: number | null) => (n === null ? '' : isDate ? serialToIso(n, table.date1904) : String(+(n * percent).toPrecision(12)))
  const setRange = (end: 'min' | 'max', raw: string) => {
    // A last day includes its whole day, so times on that date still match.
    const n = raw === '' ? null : isDate ? isoToSerial(raw, table.date1904) + (end === 'max' ? 0.999999 : 0) : Number(raw) / percent
    const next = { min: range.min, max: range.max, [end]: n !== null && Number.isNaN(n) ? null : n }
    setFilter(next.min === null && next.max === null ? null : { col, kind: 'range', ...next })
  }
  const sort = (desc: boolean) => onChange({ sort: view.sort?.col === col && view.sort.desc === desc ? null : { col, desc } })
  const [up, down] = isDate ? ['Oldest first', 'Newest first'] : column.kind === 'number' ? ['Smallest first', 'Largest first'] : ['A to Z', 'Z to A']

  return (
    <div ref={box} className="menu" role="dialog" aria-label={`Sort and filter ${column.name}`} style={{ top: anchor.bottom + 6, left: Math.max(8, Math.min(anchor.right - 272, window.innerWidth - 280)) }}>
      <div className="segments">
        <button onClick={onCopy}>Copy</button>
        <button aria-pressed={view.picks.includes(col)} onClick={onSelect}>
          {view.picks.includes(col) ? 'Selected' : 'Select'}
        </button>
      </div>
      <div className="segments">
        <button aria-pressed={view.sort?.col === col && !view.sort.desc} onClick={() => sort(false)}>
          {up}
        </button>
        <button aria-pressed={view.sort?.col === col && view.sort.desc} onClick={() => sort(true)}>
          {down}
        </button>
      </div>
      {column.kind === 'text' ? (
        <>
          <input type="search" aria-label="Find a value" placeholder="Find a value" value={find} onChange={(e) => setFind(e.target.value)} />
          <div className="menu-list">
            {matches.slice(0, LIMIT).map(([t, n]) => (
              <label key={t}>
                <input type="checkbox" checked={chosen.includes(t)} onChange={() => toggle(t)} />
                {tagColor(column, t) && <i className="dot" style={{ background: tagColor(column, t) }} />}
                <span data-full="">{t || '(blank)'}</span>
                <small>{n.toLocaleString('en-US')}</small>
              </label>
            ))}
            {matches.length > LIMIT && <p className="quiet">{(matches.length - LIMIT).toLocaleString('en-US')} more. Search to narrow them down.</p>}
            {!matches.length && <p className="quiet">No value matches.</p>}
          </div>
        </>
      ) : (
        <div className="range">
          {(['min', 'max'] as const).map((end) => (
            <label key={end}>
              {end === 'min' ? 'From' : 'To'}
              {percent === 100 && ' (%)'}
              <input type={isDate ? 'date' : 'number'} step="any" defaultValue={show(range[end])} onChange={(e) => setRange(end, e.target.value)} />
            </label>
          ))}
        </div>
      )}
      <div className="segments">
        <button disabled={place < 1} onClick={() => onMove(place - 1)}>
          {flipped ? 'Move up' : 'Move left'}
        </button>
        <button disabled={place < 0 || place >= count - 1} onClick={() => onMove(place + 2)}>
          {flipped ? 'Move down' : 'Move right'}
        </button>
      </div>
      <button className="outline" onClick={onClean}>
        Clean this column
      </button>
      <button className="outline" onClick={onCalculate}>
        Calculate from it
      </button>
      <button className="outline" onClick={onLookUp}>
        Look it up elsewhere
      </button>
    </div>
  )
}
