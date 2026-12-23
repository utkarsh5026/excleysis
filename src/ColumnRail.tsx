import { useState } from 'react'
import type { Table } from './table'

interface Props {
  table: Table
  /** Column indexes in the order the sheet shows them. */
  order: number[]
  picks: number[]
  onPick: (col: number) => void
  onPickAll: (cols: number[]) => void
}

export function ColumnRail({ table, order, picks, onPick, onPickAll }: Props) {
  const [find, setFind] = useState('')
  const list = order.map((i) => ({ c: table.columns[i], i })).filter(({ c }) => c.name.toLowerCase().includes(find.trim().toLowerCase()))
  return (
    <aside className="rail" aria-label="Columns">
      <div className="rail-top">
        <input type="search" aria-label="Find a column" placeholder={`Find in ${table.columns.length} columns`} value={find} onChange={(e) => setFind(e.target.value)} />
        <div className="rail-actions">
          <button className="link" onClick={() => onPickAll([...new Set([...picks, ...list.map((x) => x.i)])])}>
            {find ? 'Pick these' : 'Pick all'}
          </button>
          <button className="link" disabled={!picks.length} onClick={() => onPickAll([])}>
            Clear
          </button>
        </div>
      </div>
      <div className="rail-list">
        {list.map(({ c, i }) => {
          const on = picks.includes(i)
          const top = Math.max(1, ...c.summary.bars)
          return (
            <button key={i} className={`rail-item ${on ? 'picked' : ''}`} aria-pressed={on} onClick={() => onPick(i)}>
              <span className="rail-text">
                <span className="rail-name" data-full="">
                  <mark>{c.name}</mark>
                </span>
                <span className="rail-about">{c.summary.about}</span>
              </span>
              <span className={`bars ${c.kind}`} aria-hidden="true">
                {c.summary.bars.map((n, k) => (
                  <i key={k} style={{ height: Math.max(2, (n / top) * 24), background: c.kind === 'text' ? `var(--c${k})` : undefined, animationDelay: `${k * 35}ms` }} />
                ))}
              </span>
            </button>
          )
        })}
        {!list.length && <p className="quiet">No column matches.</p>}
      </div>
    </aside>
  )
}
