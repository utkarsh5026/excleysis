import { useState } from 'react'
import { Code } from './Code'

const NAMES = ['Order', 'Region', 'Product', 'Revenue']
const ROWS: (string | number)[][] = [
  ['SO-1001', 'North', 'Desk lamp', 345],
  ['SO-1002', 'South', 'Task chair', 2600],
  ['SO-1003', 'West', 'Monitor arm', 3978],
  ['SO-1004', 'East', 'Cable tray', 154],
]

/** A tiny sheet on the start page: press a column to highlight it and watch the JSON below change. */
export function HeroDemo() {
  const [picks, setPicks] = useState([1, 3])
  const toggle = (c: number) => setPicks(picks.includes(c) ? picks.filter((x) => x !== c) : [...picks, c].sort((a, b) => a - b))
  const line = (row: (string | number)[]) => `{ ${picks.map((c) => `"${NAMES[c]}": ${JSON.stringify(row[c])}`).join(', ')} }`
  return (
    <section className="demo" aria-label="Try it: highlight a column">
      <div className="demo-sheet">
        {NAMES.map((name, c) => (
          <button key={name} className={picks.includes(c) ? 'picked' : ''} aria-pressed={picks.includes(c)} aria-label={`Highlight ${name}`} onClick={() => toggle(c)}>
            <strong>{name}</strong>
            {ROWS.map((row) => (
              <span key={row[0]}>{row[c].toLocaleString('en-US')}</span>
            ))}
          </button>
        ))}
      </div>
      <pre>{picks.length ? <Code text={ROWS.slice(0, 3).map(line).join('\n')} format="json" /> : 'Press a column to highlight it.'}</pre>
    </section>
  )
}
