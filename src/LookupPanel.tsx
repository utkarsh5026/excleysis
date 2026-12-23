import { useEffect, useMemo, useRef, useState } from 'react'
import { ACCEPT, call } from './client'
import { Icon } from './Icon'
import { guessKeys, lookUp, type Found, type LookupChoice } from './lookup'
import { plural, textAt, type Table } from './table'

export interface Source {
  id: string
  name: string
  /** Null until it is needed. */
  table: Table | null
  read: () => Promise<Table>
}

interface Props {
  table: Table
  /** Column the panel was opened on, or null to work it out. */
  col: number | null
  sheets: Source[]
  onApply: (found: Found, label: string) => void
  onClose: () => void
}

/** The worker's id for the file opened here. The page numbers its own files from 1. */
const LOOKUP_BOOK = 0
const PREVIEW_ROWS = 50
/** Unmatched values named before the rest are only counted. */
const SHOWN = 5
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function LookupPanel({ table, col, sheets, onApply, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const [others, setOthers] = useState<Source[]>([])
  const [chosen, setChosen] = useState<{ source: Source; table: Table } | null>(null)
  const [choice, setChoice] = useState<LookupChoice | null>(null)
  const [status, setStatus] = useState(sheets.length ? `Reading ${sheets[0].name}` : '')
  // Only the newest load may change the panel.
  const request = useRef(0)

  useEffect(() => () => void call('close', LOOKUP_BOOK), [])

  const read = (source: Source) => {
    const mine = ++request.current
    return Promise.resolve(source.table ?? source.read())
      .then((other) => {
        if (mine !== request.current) return
        if (!other.columns.length || !other.rowCount) {
          setStatus(`${source.name} has no rows.`)
          return
        }
        const keys = guessKeys(table, other, col)
        const first = other.columns.findIndex((_, i) => i !== keys.match)
        setChoice({ ...keys, take: first < 0 ? [] : [first] })
        setChosen({ source: { ...source, table: other }, table: other })
        setStatus('')
      })
      .catch((e) => {
        if (mine === request.current) setStatus(`Could not read ${source.name}: ${reason(e)}`)
      })
  }
  const load = (source: Source) => {
    setChosen(null)
    setStatus(`Reading ${source.name}`)
    return read(source)
  }
  const openFile = async (picked: File | undefined) => {
    if (!picked) return
    const mine = ++request.current
    setChosen(null)
    setStatus(`Opening ${picked.name}`)
    try {
      const names = await call('open', LOOKUP_BOOK, await picked.arrayBuffer(), picked.name)
      if (mine !== request.current) return
      const next = names.map((sheet, i): Source => ({ id: `other-${i}`, name: names.length > 1 ? `${picked.name}, ${sheet}` : picked.name, table: null, read: () => call('read', LOOKUP_BOOK, sheet) }))
      setOthers(next)
      await load(next[0])
    } catch (e) {
      if (mine === request.current) setStatus(`Could not open ${picked.name}: ${reason(e)}`)
    }
  }

  useEffect(() => {
    dialog.current!.showModal()
    if (sheets.length) read(sheets[0])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const other = chosen?.table
  const found = useMemo(() => (other && choice ? lookUp(table, other, choice) : null), [table, other, choice])
  const added = found ? found.table.columns.slice(table.columns.length) : []
  const update = (patch: Partial<LookupChoice>) => setChoice({ ...choice!, ...patch })
  const all = [...sheets, ...others]

  return (
    <dialog ref={dialog} className="convert" aria-labelledby="lookup-title" onClose={onClose}>
      <header>
        <h2 id="lookup-title">Look up</h2>
        <span className="recipe-on">Bring in columns from another sheet or file</span>
        <button className="icon" aria-label="Close" onClick={() => dialog.current!.close()}>
          <Icon name="close" />
        </button>
      </header>
      <input
        ref={file}
        type="file"
        accept={ACCEPT}
        hidden
        aria-label="File to look in"
        onChange={(e) => {
          openFile(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <div className="convert-body">
        <section className="fields lookup-setup" aria-label="Lookup settings">
          {all.length > 0 && (
            <label>
              Look in
              <select value={chosen?.source.id ?? ''} onChange={(e) => load(all.find((s) => s.id === e.target.value)!)}>
                {!chosen && <option value="">Choose…</option>}
                {all.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button className="outline" onClick={() => file.current!.click()}>
            Use another file
          </button>
          {other && choice && (
            <>
              <label>
                Find each
                <select value={choice.key} onChange={(e) => update({ key: Number(e.target.value) })}>
                  {table.columns.map((c, i) => (
                    <option key={i} value={i}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                In its column
                <select value={choice.match} onChange={(e) => update({ match: Number(e.target.value) })}>
                  {other.columns.map((c, i) => (
                    <option key={i} value={i}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <fieldset>
                <legend>Bring in</legend>
                {other.columns.map((c, i) => (
                  <label key={i} className="lookup-take">
                    <input type="checkbox" checked={choice.take.includes(i)} onChange={(e) => update({ take: e.target.checked ? [...choice.take, i].sort((a, b) => a - b) : choice.take.filter((x) => x !== i) })} />
                    {c.name}
                  </label>
                ))}
              </fieldset>
            </>
          )}
        </section>
        <section className="output" aria-label="Result">
          <div className="examples" role="region" tabIndex={0} aria-label="Preview">
            {found && choice && added.length ? (
              <table className="summary-table">
                <thead>
                  <tr>
                    {[table.columns[choice.key], ...added].map((c, i) => (
                      <th key={i} className={c.kind}>
                        {c.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: Math.min(PREVIEW_ROWS, table.rowCount) }, (_, r) => (
                    <tr key={r}>
                      {[table.columns[choice.key], ...added].map((c, i) => (
                        <td key={i} className={c.kind}>
                          {textAt(c, r) ? i ? <span>{textAt(c, r)}</span> : textAt(c, r) : <em>blank</em>}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="quiet">
                {!found ? status || 'This file has no other sheet. Choose another file to look in.' : found.matched ? 'Tick at least one column to bring in.' : 'No values match between these two columns. Try a different pair.'}
              </p>
            )}
          </div>
          <footer>
            <span role="status">
              {found && (
                <>
                  Found {found.matched.toLocaleString('en-US')} of {plural(found.matched + found.missing, 'row')}.
                  {found.missing > 0 && ` Not found, and left blank: ${found.missed.slice(0, SHOWN).join(', ')}${found.missed.length > SHOWN ? ` and ${plural(found.missed.length - SHOWN, 'other value')}` : ''}.`}
                  {found.repeated > 0 && ` ${plural(found.repeated, 'value')} ${found.repeated === 1 ? 'is' : 'are'} listed there more than once; the first is used.`}
                </>
              )}
            </span>
            <button
              className="solid"
              disabled={!found?.changed}
              onClick={() => {
                onApply(found!, `Look up ${table.columns[choice!.key].name} in ${chosen!.source.name}`)
                dialog.current!.close()
              }}
            >
              Add {plural(Math.max(1, choice?.take.length ?? 1), 'column')}
            </button>
          </footer>
        </section>
      </div>
    </dialog>
  )
}
