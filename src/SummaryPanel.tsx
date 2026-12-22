import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from './Icon'
import { HOWS, howsFor, summarize, type How } from './summary'
import { isPercent, plural, textAt, type Table } from './table'

interface Props {
  table: Table
  rows: number[]
  picks: number[]
  onOpen: (table: Table, name: string) => void
  onClose: () => void
}

const PREVIEW_ROWS = 50

export function SummaryPanel({ table, rows, picks, onOpen, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  // Highlighted words and dates become groups; highlighted numbers are added up.
  const [hows, setHows] = useState<Record<number, How>>(() =>
    Object.fromEntries(picks.map((c) => [c, table.columns[c].kind !== 'number' ? 'group' : isPercent(table.columns[c]) ? 'average' : 'sum'])),
  )
  useEffect(() => dialog.current!.showModal(), [])

  const uses = useMemo(() => table.columns.flatMap((_, col) => (hows[col] ? [{ col, how: hows[col] }] : [])), [table, hows])
  const result = useMemo(() => (uses.length ? summarize(table, rows, uses) : null), [table, rows, uses])
  const groups = uses.filter((u) => u.how === 'group').map((u) => table.columns[u.col].name)

  return (
    <dialog ref={dialog} className="convert" aria-labelledby="summary-title" onClose={onClose}>
      <header>
        <h2 id="summary-title">Summarize</h2>
        <span className="recipe-on">{plural(rows.length, 'row')} in view</span>
        <button className="icon" aria-label="Close" onClick={() => dialog.current!.close()}>
          <Icon name="close" />
        </button>
      </header>
      <div className="convert-body">
        <section className="fields summary-list" aria-label="Columns to use">
          <div className="fields-top">
            <strong>What to do with each column</strong>
          </div>
          <ul>
            {table.columns.map((c, i) => (
              <li key={i} className={hows[i] ? 'picked' : ''}>
                <span title={c.name}>{c.name}</span>
                <select
                  aria-label={`Use ${c.name}`}
                  value={hows[i] ?? ''}
                  onChange={(e) => {
                    const { [i]: _, ...rest } = hows
                    setHows(e.target.value ? { ...rest, [i]: e.target.value as How } : rest)
                  }}
                >
                  <option value="">Leave out</option>
                  {howsFor(c.kind).map((how) => (
                    <option key={how} value={how}>
                      {HOWS[how]}
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
        </section>
        <section className="output" aria-label="Result">
          <div className="examples" role="region" tabIndex={0} aria-label="Preview">
            {result ? (
              <table className="summary-table">
                <thead>
                  <tr>
                    {result.columns.map((c, i) => (
                      <th key={i} className={c.kind}>
                        {c.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: Math.min(PREVIEW_ROWS, result.rowCount) }, (_, r) => (
                    <tr key={r}>
                      {result.columns.map((c, i) => (
                        <td key={i} className={c.kind}>
                          {textAt(c, r) || <em>blank</em>}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="quiet">Choose “Group by” for a column such as Region, and “Sum” for one such as Revenue.</p>
            )}
          </div>
          <footer>
            <span role="status">{result && `${plural(result.rowCount, 'row')}.${result.rowCount > PREVIEW_ROWS ? ` Preview shows the first ${PREVIEW_ROWS}.` : ''}`}</span>
            <button
              className="solid"
              disabled={!result}
              onClick={() => {
                onOpen(result!, groups.length ? `By ${groups.join(', ')}` : 'Totals')
                dialog.current!.close()
              }}
            >
              Open as a tab
            </button>
          </footer>
        </section>
      </div>
    </dialog>
  )
}
