import { useEffect, useMemo, useRef, useState } from 'react'
import type { CleanStep } from './clean'
import { Code } from './Code'
import { DIALECTS, FORMATS, NESTABLE, SHAPED, styleName, uniqueNames, type Dialect, type Format, type JsonShape, type NameStyle, type Options } from './convert'
import { Icon } from './Icon'
import { copyTable, downloadTable } from './output'
import { makeRecipe, previewText } from './recipe'
import { recipeNamed, saveRecipe } from './recipeStore'
import { extract, plural, type Table, type View } from './table'

interface Props {
  table: Table
  cols: number[]
  /** Chosen rows, in display order. */
  rows: number[]
  /** Where the selection came from, for saving it as a recipe. */
  view: View
  /** Cleaning already done to the table, which the recipe has to repeat. */
  clean: CleanStep[]
  /** Whether some columns came from another sheet, which a recipe cannot repeat. */
  lookedUp: boolean
  name: string
  onClose: () => void
}

interface Field {
  col: number
  use: boolean
  /** Set once the user types a name; until then the name style decides. */
  rename: string | null
}

const PREVIEW_ROWS = 20

export function ConvertPanel({ table, cols, rows, view, clean, lookedUp, name, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [format, setFormat] = useState<Format>('json')
  const [style, setStyle] = useState<NameStyle>('keep')
  const [limit, setLimit] = useState('')
  const [opts, setOpts] = useState<Options>({ shape: 'records', values: 'raw', skipEmpty: false, tableName: styleName(name, 'snake'), dialect: 'postgres', createTable: true, nested: false })
  // Chosen columns come first and ticked; the others are listed below in case they are wanted.
  const [fields, setFields] = useState<Field[]>(() => [
    ...cols.map((col) => ({ col, use: true, rename: null })),
    ...table.columns.flatMap((_, col) => (cols.includes(col) ? [] : [{ col, use: false, rename: null }])),
  ])
  const [status, setStatus] = useState('')
  const [recipeName, setRecipeName] = useState<string | null>(null)

  useEffect(() => dialog.current!.showModal(), [])

  const nameOf = (f: Field) => f.rename ?? styleName(table.columns[f.col].name, style)
  const used = fields.filter((f) => f.use)
  const max = limit === '' ? rows.length : Math.min(rows.length, Math.max(0, Math.floor(Number(limit)) || 0))
  const names = uniqueNames(used.map((f) => nameOf(f).trim() || table.columns[f.col].name))
  const info = FORMATS.find((f) => f.id === format)!

  const build = (count: number): Table => {
    const t = extract(table, used.map((f) => f.col), rows.slice(0, count))
    return { ...t, columns: t.columns.map((c, i) => ({ ...c, name: names[i] })) }
  }
  const ready = used.length > 0 && max > 0
  // CREATE TABLE guesses types from every row, so the preview needs them all.
  const wholeForTypes = format === 'sql' && opts.createTable
  const preview = useMemo(
    () => (ready ? previewText(build(wholeForTypes ? max : Math.min(max, PREVIEW_ROWS)), format, opts) : ''),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fields, style, max, format, opts, wholeForTypes],
  )

  const update = (i: number, patch: Partial<Field>) => setFields(fields.map((f, k) => (k === i ? { ...f, ...patch } : f)))
  const move = (i: number, by: number) => {
    const next = [...fields]
    next.splice(i + by, 0, ...next.splice(i, 1))
    setFields(next)
  }
  const say = (text: string) => {
    setStatus(text)
    setTimeout(() => setStatus(''), 2500)
  }
  const save = () => {
    const title = recipeName!.trim()
    try {
      saveRecipe(makeRecipe(table, view, { clean, fields: used, style, limit: limit === '' ? null : max, format, options: opts }, title))
      setRecipeName(null)
      say(`Saved “${title}”`)
    } catch {
      say('The browser refused to save it.')
    }
  }

  return (
    <dialog ref={dialog} className="convert" aria-labelledby="convert-title" onClose={onClose}>
      <header>
        <h2 id="convert-title">Convert</h2>
        <div className="segments formats">
          {FORMATS.map((f) => (
            <button key={f.id} aria-pressed={f.id === format} onClick={() => setFormat(f.id)}>
              {f.label}
            </button>
          ))}
        </div>
        <button className="icon" aria-label="Close" onClick={() => dialog.current!.close()}>
          <Icon name="close" />
        </button>
      </header>
      <div className="convert-body">
        <section aria-label="Fields" className="fields">
          <div className="fields-top">
            <strong>
              {used.length} of {fields.length} columns
            </strong>
            <span>
              <button className="link" onClick={() => setFields(fields.map((f) => ({ ...f, use: true })))}>
                All
              </button>
              <button className="link" onClick={() => setFields(fields.map((f) => ({ ...f, use: false })))}>
                None
              </button>
            </span>
          </div>
          <ul>
            {fields.map((f, i) => {
              const original = table.columns[f.col].name
              return (
                <li key={f.col} className={f.use ? 'picked' : ''}>
                  <input type="checkbox" aria-label={`Include ${original}`} checked={f.use} onChange={() => update(i, { use: !f.use })} />
                  <input className="field-name" aria-label={`Name for ${original}`} data-tip={`Column in the sheet: ${original}`} value={nameOf(f)} disabled={!f.use} onChange={(e) => update(i, { rename: e.target.value })} />
                  <button className="icon small" aria-label={`Move ${original} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                    <Icon name="up" />
                  </button>
                  <button className="icon small" aria-label={`Move ${original} down`} disabled={i === fields.length - 1} onClick={() => move(i, 1)}>
                    <Icon name="down" />
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
        <section className="output" aria-label="Result">
          <div className="options">
            {SHAPED.includes(format) && (
              <label>
                Shape
                <select value={opts.shape} onChange={(e) => setOpts({ ...opts, shape: e.target.value as JsonShape })}>
                  <option value="records">One object per row</option>
                  <option value="columns">One list per column</option>
                  <option value="keyed">Grouped by first column</option>
                </select>
              </label>
            )}
            {format === 'sql' && (
              <>
                <label>
                  Database
                  <select value={opts.dialect ?? 'postgres'} onChange={(e) => setOpts({ ...opts, dialect: e.target.value as Dialect })}>
                    {DIALECTS.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Table name
                  <input value={opts.tableName} onChange={(e) => setOpts({ ...opts, tableName: e.target.value })} />
                </label>
                <label className="check">
                  <input type="checkbox" checked={opts.createTable ?? false} onChange={(e) => setOpts({ ...opts, createTable: e.target.checked })} />
                  Add CREATE TABLE
                </label>
              </>
            )}
            <label>
              Names
              <select value={style} onChange={(e) => setStyle(e.target.value as NameStyle)}>
                <option value="keep">As in the sheet</option>
                <option value="camel">camelCase</option>
                <option value="snake">snake_case</option>
              </select>
            </label>
            {format !== 'excel' && (
              <label>
                Values
                <select value={opts.values} onChange={(e) => setOpts({ ...opts, values: e.target.value as Options['values'] })}>
                  <option value="raw">Raw numbers, ISO dates</option>
                  <option value="shown">As shown in the sheet</option>
                </select>
              </label>
            )}
            <label>
              Rows
              <input type="number" min={1} max={rows.length} placeholder={`All ${rows.length.toLocaleString('en-US')}`} value={limit} onChange={(e) => setLimit(e.target.value)} style={{ width: 110 }} />
            </label>
            {NESTABLE.includes(format) && names.some((n) => n.includes('.')) && (
              <label className="check" data-tip="Columns named like address.city become a city field inside address">
                <input type="checkbox" checked={opts.nested ?? false} onChange={(e) => setOpts({ ...opts, nested: e.target.checked })} />
                Nest names with dots
              </label>
            )}
            {(format === 'jsonl' || format === 'xml' || (SHAPED.includes(format) && opts.shape !== 'columns')) && (
              <label className="check">
                <input type="checkbox" checked={opts.skipEmpty} onChange={(e) => setOpts({ ...opts, skipEmpty: e.target.checked })} />
                Leave out empty values
              </label>
            )}
          </div>
          <pre tabIndex={0} aria-label="Preview">
            {preview ? <Code text={preview} format={format} /> : (used.length ? 'No rows to convert.' : 'Tick at least one column.')}
          </pre>
          {recipeName !== null && (
            <form
              className="save"
              onSubmit={(e) => {
                e.preventDefault()
                save()
              }}
            >
              <label>
                Recipe name
                <input value={recipeName} maxLength={80} onChange={(e) => setRecipeName(e.target.value)} />
              </label>
              <button className="solid" disabled={!recipeName.trim()}>
                {recipeNamed(recipeName) ? 'Replace' : 'Save'}
              </button>
              <button type="button" className="link" onClick={() => setRecipeName(null)}>
                Cancel
              </button>
              <p>
                Saves these steps in this browser. The values you filter, search or clean by are part of them; the rest of your data is not saved.
                {view.rowPicks.length > 0 && ' Rows picked by hand are not saved, because other files have different rows.'}
                {lookedUp && ' Lookups are not saved either. Do the lookup first on the next file, or the recipe will ask about those columns.'}
              </p>
            </form>
          )}
          <footer>
            <span role="status">{status || (ready ? `${plural(max, 'row')}, ${plural(used.length, 'column')}.${max > PREVIEW_ROWS ? ` Preview shows the first ${PREVIEW_ROWS}.` : ''}` : '')}</span>
            {recipeName === null && (
              <button className="outline" disabled={!ready} onClick={() => setRecipeName(name)}>
                Save as recipe
              </button>
            )}
            {format !== 'excel' && (
              <button className="outline" disabled={!ready} onClick={async () => say(await copyTable(build(max), format, opts))}>
                Copy
              </button>
            )}
            <button className="solid" disabled={!ready} onClick={async () => say(await downloadTable(build(max), format, opts, name))}>
              Download .{info.ext}
            </button>
          </footer>
        </section>
      </div>
    </dialog>
  )
}
