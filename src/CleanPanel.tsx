import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { applyOp, guessOrder, type Cleaned, type CleanStep, type Op } from './clean'
import { Icon } from './Icon'
import { plural, type Table } from './table'

interface Props {
  table: Table
  /** Columns to clean, or null for all of them. */
  picked: number[] | null
  /** What Undo would take back, if anything. */
  last: string | null
  onApply: (cleaned: Cleaned, step: CleanStep) => void
  onUndo: () => void
  onClose: () => void
}

type Kind = Op['kind']

const GROUPS: { title: string; ops: { kind: Kind; name: string; about: string }[] }[] = [
  {
    title: 'Text',
    ops: [
      { kind: 'trim', name: 'Trim ends', about: 'Removes spaces before and after the text.' },
      { kind: 'squeeze', name: 'Tidy all spaces', about: 'Trims, and turns repeated spaces and line breaks inside the text into one space.' },
      { kind: 'case', name: 'Change case', about: 'Makes spelling such as WEST, west and West the same.' },
      { kind: 'replace', name: 'Find and replace', about: 'Works on text cells. Leave “Replace with” empty to delete what is found.' },
    ],
  },
  {
    title: 'Type',
    ops: [
      { kind: 'number', name: 'Turn into numbers', about: 'Reads text such as $1,200.50, (300) or 25% as real numbers. Leading zeros are lost, so leave codes as text.' },
      { kind: 'date', name: 'Turn into dates', about: 'Reads written dates, and shows them all as year-month-day.' },
      { kind: 'text', name: 'Turn into text', about: 'Keeps exactly what the sheet shows, as text.' },
      { kind: 'round', name: 'Round numbers', about: 'Changes the numbers themselves, not only how they look.' },
    ],
  },
  {
    title: 'Blanks',
    ops: [
      { kind: 'blank', name: 'Empty the placeholders', about: 'Cells holding only one of these become truly blank. Capitals do not matter.' },
      { kind: 'fill', name: 'Fill with a value', about: 'Puts the same value in every blank cell.' },
      { kind: 'down', name: 'Fill from above', about: 'Copies the last filled cell down into the blanks under it, in the file’s own row order.' },
    ],
  },
  {
    title: 'Columns',
    ops: [
      { kind: 'split', name: 'Split a column', about: 'Adds new columns at the end and keeps the original.' },
      { kind: 'join', name: 'Combine columns', about: 'Adds one new column at the end and keeps the originals. Blanks are skipped.' },
    ],
  },
  {
    title: 'Rows',
    ops: [
      { kind: 'dedupe', name: 'Remove duplicates', about: 'Keeps the first row of each set that matches in the columns being cleaned. Rows blank in all of them stay.' },
      { kind: 'dropBlank', name: 'Remove rows with blanks', about: 'Removes a row if any of the columns being cleaned is blank there.' },
    ],
  },
]
const INFO = GROUPS.flatMap((g) => g.ops)

const SPLITS = [
  [',', 'Comma'],
  [' ', 'Space'],
  [';', 'Semicolon'],
  ['-', 'Hyphen'],
  ['/', 'Slash'],
  ['|', 'Bar'],
]

const FIRST: { [K in Kind]: Extract<Op, { kind: K }> } = {
  trim: { kind: 'trim' },
  squeeze: { kind: 'squeeze' },
  case: { kind: 'case', to: 'title' },
  replace: { kind: 'replace', find: '', with: '', whole: false, matchCase: false },
  number: { kind: 'number', decimal: '.' },
  date: { kind: 'date', order: 'dmy' },
  text: { kind: 'text' },
  round: { kind: 'round', digits: 2 },
  blank: { kind: 'blank', words: 'N/A, #N/A, NA, null, none, -, --, ?' },
  fill: { kind: 'fill', value: '' },
  down: { kind: 'down' },
  split: { kind: 'split', by: ',' },
  join: { kind: 'join', by: ' ' },
  dropBlank: { kind: 'dropBlank' },
  dedupe: { kind: 'dedupe' },
}

const outcome = (c: Cleaned) => `${c.unit === 'cell' ? 'Changed' : c.unit === 'row' ? 'Removed' : 'Added'} ${plural(c.changed, c.unit)}`

export function CleanPanel({ table, picked, last, onApply, onUndo, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [op, setOp] = useState<Op>(FIRST.trim)
  const [other, setOther] = useState(false)
  const [status, setStatus] = useState('')
  // Undoing a split can take away the very column this panel was opened on.
  const cols = useMemo(() => (picked ?? table.columns.map((_, i) => i)).filter((i) => i < table.columns.length), [picked, table])

  useEffect(() => dialog.current!.showModal(), [])

  // Typing stays instant on big sheets; the preview catches up.
  const settled = useDeferredValue(op)
  const need = op.kind === 'split' && cols.length !== 1 ? 'Splitting works on one column. Highlight just one, or use the arrow beside its name.' : op.kind === 'join' && cols.length < 2 ? 'Highlight at least two columns to combine them.' : ''
  const preview = useMemo(() => (settled.kind === 'split' && cols.length !== 1 ? null : applyOp(table, cols, settled)), [table, cols, settled])
  const ready = !need && preview !== null && preview.changed > 0

  const names = cols.map((i) => table.columns[i].name)
  const about = INFO.find((o) => o.kind === op.kind)!
  const choose = (kind: Kind) => {
    setOp(kind === 'date' ? { kind, order: guessOrder(table, cols, navigator.language) } : FIRST[kind])
    setOther(false)
    setStatus('')
  }
  const edit = (next: Op) => {
    setOp(next)
    setStatus('')
  }
  const apply = () => {
    const cleaned = applyOp(table, cols, op)
    if (!cleaned.changed) return
    onApply(cleaned, { columns: picked && names, op })
    setStatus(`${outcome(cleaned)}.`)
  }

  return (
    <dialog ref={dialog} className="convert" aria-labelledby="clean-title" onClose={onClose}>
      <header>
        <h2 id="clean-title">Clean</h2>
        <span className="recipe-on">{picked ? names.join(', ') : 'All columns'}, every row</span>
        <button className="icon" aria-label="Close" onClick={() => dialog.current!.close()}>
          <Icon name="close" />
        </button>
      </header>
      <div className="convert-body">
        <nav className="fields recipe-list clean-list" aria-label="Ways to clean">
          {GROUPS.map((g) => (
            <div key={g.title} role="group" aria-label={g.title}>
              <h3>{g.title}</h3>
              {g.ops.map((o) => (
                <button key={o.kind} aria-current={o.kind === op.kind ? 'true' : undefined} onClick={() => choose(o.kind)}>
                  {o.name}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <section className="output" aria-label="Cleaning">
          <p className="clean-about">{about.about}</p>
          <div className="options">
            {op.kind === 'case' && (
              <label>
                Case
                <select value={op.to} onChange={(e) => edit({ ...op, to: e.target.value as typeof op.to })}>
                  <option value="title">Capitalize Each Word</option>
                  <option value="upper">UPPER CASE</option>
                  <option value="lower">lower case</option>
                </select>
              </label>
            )}
            {op.kind === 'replace' && (
              <>
                <label>
                  Find
                  <input value={op.find} onChange={(e) => edit({ ...op, find: e.target.value })} />
                </label>
                <label>
                  Replace with
                  <input value={op.with} onChange={(e) => edit({ ...op, with: e.target.value })} />
                </label>
                <label className="check">
                  <input type="checkbox" checked={op.whole} onChange={(e) => edit({ ...op, whole: e.target.checked })} />
                  Whole cell only
                </label>
                <label className="check">
                  <input type="checkbox" checked={op.matchCase} onChange={(e) => edit({ ...op, matchCase: e.target.checked })} />
                  Match case
                </label>
              </>
            )}
            {op.kind === 'number' && (
              <label>
                Written like
                <select value={op.decimal} onChange={(e) => edit({ ...op, decimal: e.target.value as typeof op.decimal })}>
                  <option value=".">1,234.56</option>
                  <option value=",">1.234,56</option>
                </select>
              </label>
            )}
            {op.kind === 'date' && (
              <label>
                03/04/2026 means
                <select value={op.order} onChange={(e) => edit({ ...op, order: e.target.value as typeof op.order })}>
                  <option value="dmy">3 April (day first)</option>
                  <option value="mdy">March 4 (month first)</option>
                </select>
              </label>
            )}
            {op.kind === 'round' && (
              <label>
                Decimals
                <input type="number" min={0} max={10} value={op.digits} onChange={(e) => edit({ ...op, digits: Math.min(10, Math.max(0, Math.floor(Number(e.target.value)) || 0)) })} />
              </label>
            )}
            {op.kind === 'blank' && (
              <label className="wide">
                Placeholders, separated by commas
                <input value={op.words} onChange={(e) => edit({ ...op, words: e.target.value })} />
              </label>
            )}
            {op.kind === 'fill' && (
              <label>
                Value
                <input value={op.value} onChange={(e) => edit({ ...op, value: e.target.value })} />
              </label>
            )}
            {op.kind === 'split' && (
              <label>
                Split at
                <select
                  value={other ? 'other' : op.by}
                  onChange={(e) => {
                    setOther(e.target.value === 'other')
                    edit({ ...op, by: e.target.value === 'other' ? '' : e.target.value })
                  }}
                >
                  {SPLITS.map(([by, name]) => (
                    <option key={by} value={by}>
                      {name}
                    </option>
                  ))}
                  <option value="other">Something else</option>
                </select>
              </label>
            )}
            {(op.kind === 'join' || (op.kind === 'split' && other)) && (
              <label>
                {op.kind === 'join' ? 'Put between' : 'Separator'}
                <input value={op.by} onChange={(e) => edit({ ...op, by: e.target.value })} />
              </label>
            )}
          </div>
          <div className="examples" role="region" tabIndex={0} aria-label="Preview">
            {ready ? (
              <table>
                <thead>
                  <tr>
                    <th>Before</th>
                    <th>After</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.examples.map((x, i) => (
                    <tr key={i}>
                      <td>{x.before ? <span>{x.before}</span> : <em>blank</em>}</td>
                      <td>{x.after ? <span>{x.after}</span> : <em>blank</em>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="quiet">{need || 'Nothing to change here.'}</p>
            )}
          </div>
          <footer>
            <span role="status">
              {status || (ready ? `Will ${preview.unit === 'cell' ? 'change' : preview.unit === 'row' ? 'remove' : 'add'} ${plural(preview.changed, preview.unit)}.` : '')}
              {!need && preview !== null && preview.left > 0 && ` ${plural(preview.left, 'cell')} could not be read and ${preview.left === 1 ? 'stays as it is' : 'stay as they are'}.`}
            </span>
            {last && (
              <button
                className="outline"
                title={last}
                onClick={() => {
                  onUndo()
                  setStatus(`Undid: ${last}.`)
                }}
              >
                Undo
              </button>
            )}
            <button className="solid" disabled={!ready} onClick={apply}>
              Apply
            </button>
          </footer>
        </section>
      </div>
    </dialog>
  )
}
