import { useEffect, useMemo, useRef, useState } from 'react'
import { applyClean, cleanLabel, describeChange, guessOrder, splitParts, type CaseTo, type CleanResult, type CleanStep, type DayOrder } from './clean'
import { Icon } from './Icon'
import { plural, type Table } from './table'

interface Props {
  /** The sheet as it is now, with every step applied. New steps act on it. */
  table: Table
  /** Rows in the sheet before any step. */
  startRows: number
  sheetName: string
  steps: CleanStep[]
  results: (CleanResult | null)[]
  /** Column to start with, when opened from a column's menu. */
  column: string | null
  onChange: (steps: CleanStep[]) => void
  onClose: () => void
}

type Action = CleanStep['op'] | 'fill'

const ACTIONS: { id: Action; label: string }[] = [
  { id: 'trim', label: 'Trim spaces' },
  { id: 'replace', label: 'Find and replace' },
  { id: 'fill', label: 'Fill empty cells' },
  { id: 'case', label: 'Change case' },
  { id: 'split', label: 'Split a column' },
  { id: 'dates', label: 'Turn text into dates' },
  { id: 'dedupe', label: 'Remove duplicate rows' },
  { id: 'blank', label: 'Remove empty rows' },
]
// Steps that can also work on every column at once.
const ANY_COLUMN: Action[] = ['trim', 'replace', 'fill', 'blank']

const SEPARATORS = [
  { by: ',', label: 'Comma' },
  { by: ';', label: 'Semicolon' },
  { by: ' ', label: 'Spaces' },
  { by: '-', label: 'Dash' },
  { by: '/', label: 'Slash' },
  { by: '|', label: 'Bar ( | )' },
]

// Only a few places write the month first.
const defaultOrder = (): DayOrder => (/^(en-US|en-PH|es-US)$/.test(navigator.language) ? 'mdy' : 'dmy')

export function CleanPanel({ table, startRows, sheetName, steps, results, column: preset, onChange, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [action, setAction] = useState<Action>('trim')
  const [column, setColumn] = useState(preset ?? '')
  const [to, setTo] = useState<CaseTo>('title')
  const [find, setFind] = useState('')
  const [replacement, setReplacement] = useState('')
  const [matchCase, setMatchCase] = useState(false)
  const [wholeCell, setWholeCell] = useState(false)
  const [separator, setSeparator] = useState(',')
  const [other, setOther] = useState('')
  const [order, setOrder] = useState<DayOrder | null>(null)
  const [compare, setCompare] = useState<string[]>([])

  useEffect(() => dialog.current!.showModal(), [])

  const col = table.columns.findIndex((c) => c.name === column)
  const anyColumn = ANY_COLUMN.includes(action)
  const by = separator === 'other' ? other : separator
  const guessed = useMemo(() => (action === 'dates' && col >= 0 ? guessOrder(table, col) : null), [action, col, table])
  const dayOrder = order ?? guessed ?? defaultOrder()

  const draft = ((): CleanStep | null => {
    if (!anyColumn && action !== 'dedupe' && col < 0) return null
    const where = col >= 0 ? column : null
    switch (action) {
      case 'trim':
      case 'blank':
        return { op: action, column: where }
      case 'replace':
        return find ? { op: 'replace', column: where, find, with: replacement, matchCase, wholeCell } : null
      case 'fill':
        return replacement ? { op: 'replace', column: where, find: '', with: replacement, matchCase: false, wholeCell: true } : null
      case 'case':
        return { op: 'case', column, to }
      case 'split':
        return by ? { op: 'split', column, by, parts: splitParts(table, col, by) } : null
      case 'dates':
        return { op: 'dates', column, order: dayOrder }
      case 'dedupe':
        return { op: 'dedupe', columns: compare.filter((c) => table.columns.some((x) => x.name === c)) }
    }
  })()

  const preview = useMemo(() => {
    if (!draft) return ''
    const result = applyClean(table, draft, (name) => {
      const i = table.columns.findIndex((c) => c.name === name)
      return i < 0 ? null : i
    })
    return result ? `${describeChange(result)}.` : ''
    // `draft` is rebuilt on every render, so its text stands in for it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, JSON.stringify(draft)])

  const add = () => {
    if (!draft) return
    onChange([...steps, draft])
    setFind('')
    setReplacement('')
  }

  let rows = startRows
  const done = steps.map((step, i) => {
    const result = results[i]
    if (result) rows = result.table.rowCount
    return { step, rows, note: result ? describeChange(result) : 'Skipped: its column is not in the sheet' }
  })

  const columnPicker = (
    <label>
      Column
      <select value={column} onChange={(e) => setColumn(e.target.value)}>
        {anyColumn ? <option value="">{action === 'blank' ? 'Every cell in the row' : 'Every column'}</option> : <option value="">Choose…</option>}
        {table.columns.map((c) => (
          <option key={c.name} value={c.name}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  )

  return (
    <dialog ref={dialog} className="convert" aria-labelledby="clean-title" onClose={onClose}>
      <header>
        <h2 id="clean-title">Clean up</h2>
        <span className="recipe-on">{sheetName}</span>
        <button className="icon" aria-label="Close" onClick={() => dialog.current!.close()}>
          <Icon name="close" />
        </button>
      </header>
      <div className="convert-body">
        <section className="fields clean-steps" aria-label="Clean-up steps">
          <ol className="steps">
            <li>
              <span className="step-name">Start with {sheetName}</span>
              <span>{plural(startRows, 'row')}</span>
            </li>
            {done.map(({ step, rows, note }, i) => (
              <li key={i}>
                <span className="step-name">
                  <span>
                    {cleanLabel(step)}
                    <small className="step-note">{note}</small>
                  </span>
                </span>
                <span>{plural(rows, 'row')}</span>
                <button className="icon small" aria-label={`Remove step: ${cleanLabel(step)}`} onClick={() => onChange(steps.filter((_, k) => k !== i))}>
                  <Icon name="close" />
                </button>
              </li>
            ))}
          </ol>
          {!steps.length && <p className="quiet">No steps yet. Each step you add changes the sheet straight away.</p>}
        </section>
        <section className="output" aria-label="Add a step">
          <form
            className="clean-form"
            onSubmit={(e) => {
              e.preventDefault()
              add()
            }}
          >
            <label>
              Step
              <select value={action} onChange={(e) => setAction(e.target.value as Action)}>
                {ACTIONS.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
            </label>
            {action !== 'dedupe' && columnPicker}

            {action === 'replace' && (
              <>
                <label>
                  Find
                  <input value={find} onChange={(e) => setFind(e.target.value)} />
                </label>
                <label>
                  Replace with
                  <input value={replacement} placeholder="Nothing, to remove it" onChange={(e) => setReplacement(e.target.value)} />
                </label>
                <label className="check">
                  <input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} />
                  Match case
                </label>
                <label className="check">
                  <input type="checkbox" checked={wholeCell} onChange={(e) => setWholeCell(e.target.checked)} />
                  Only when it is the whole cell
                </label>
              </>
            )}
            {action === 'fill' && (
              <label>
                Fill with
                <input value={replacement} onChange={(e) => setReplacement(e.target.value)} />
              </label>
            )}
            {action === 'case' && (
              <label>
                Change to
                <select value={to} onChange={(e) => setTo(e.target.value as CaseTo)}>
                  <option value="title">Title Case</option>
                  <option value="upper">UPPER CASE</option>
                  <option value="lower">lower case</option>
                </select>
              </label>
            )}
            {action === 'split' && (
              <>
                <label>
                  Split at
                  <select value={separator} onChange={(e) => setSeparator(e.target.value)}>
                    {SEPARATORS.map((s) => (
                      <option key={s.by} value={s.by}>
                        {s.label}
                      </option>
                    ))}
                    <option value="other">Other…</option>
                  </select>
                </label>
                {separator === 'other' && (
                  <label>
                    Split at this text
                    <input value={other} onChange={(e) => setOther(e.target.value)} />
                  </label>
                )}
              </>
            )}
            {action === 'dates' && (
              <label>
                Dates like 03/04/2026 are
                <select value={dayOrder} onChange={(e) => setOrder(e.target.value as DayOrder)}>
                  <option value="dmy">Day first: 3 April</option>
                  <option value="mdy">Month first: March 4</option>
                </select>
              </label>
            )}
            {action === 'dedupe' && (
              <fieldset className="clean-cols">
                <legend>Rows count as the same when these match (none ticked: the whole row)</legend>
                {table.columns.map((c) => (
                  <label key={c.name} className="check">
                    <input type="checkbox" checked={compare.includes(c.name)} onChange={() => setCompare(compare.includes(c.name) ? compare.filter((x) => x !== c.name) : [...compare, c.name])} />
                    {c.name}
                  </label>
                ))}
              </fieldset>
            )}

            <p className="clean-help">
              {action === 'trim' && 'Removes spaces at the start and end of each cell, and turns runs of spaces into one. Text that is then a plain number becomes a number.'}
              {action === 'replace' && 'Changes text in cells, not numbers. Text that is then a plain number becomes a number, so removing “$” makes prices sortable.'}
              {action === 'fill' && 'Puts the same value in every empty cell.'}
              {action === 'split' && draft?.op === 'split' && `Adds ${plural(draft.parts, 'column')} at the end of the sheet and keeps ${column}. Pieces beyond the last column stay together in it.`}
              {action === 'split' && !draft && 'Adds new columns at the end of the sheet and keeps the original.'}
              {action === 'dates' && (guessed ? `The dates here only make sense ${guessed === 'dmy' ? 'day' : 'month'} first.` : 'Years written first, such as 2026-04-03, are always read year, month, day. Cells that are not dates stay as they are.')}
              {action === 'dedupe' && 'Keeps the first of each set of matching rows.'}
              {action === 'blank' && 'Removes rows that have nothing in them, or nothing in the column you choose.'}
            </p>
            <p className="clean-preview" role="status">
              {preview || (draft ? '' : 'Fill in the step to see what it would change.')}
            </p>
          </form>
          <footer>
            <span>Steps change the sheet here, never your file. Save a recipe from Convert to repeat them on another file.</span>
            <button className="outline" onClick={() => dialog.current!.close()}>
              Done
            </button>
            <button className="solid" disabled={!draft} onClick={add}>
              Add step
            </button>
          </footer>
        </section>
      </div>
    </dialog>
  )
}
