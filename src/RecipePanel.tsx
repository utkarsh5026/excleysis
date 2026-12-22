import { useEffect, useMemo, useRef, useState } from 'react'
import { FORMATS } from './convert'
import { Icon } from './Icon'
import { copyTable, downloadTable } from './output'
import type { CleanStep } from './clean'
import { previewText, runRecipe, type Swaps } from './recipe'
import { deleteRecipe, loadRecipes } from './recipeStore'
import { plural, type Table, type View } from './table'

interface Props {
  /** The sheet as read from the file, before any clean-up: the recipe brings its own. */
  table: Table
  fileName: string
  sheetName: string
  onShow: (view: View, cleanup: CleanStep[]) => void
  onClose: () => void
}

export function RecipePanel({ table, fileName, sheetName, onShow, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [recipes, setRecipes] = useState(loadRecipes)
  const [id, setId] = useState<string | undefined>(recipes[0]?.id)
  // Switched-off steps and stand-in columns apply to this run only; the saved recipe never changes here.
  const [off, setOff] = useState<string[]>([])
  const [swaps, setSwaps] = useState<Swaps>({})
  const [status, setStatus] = useState('')
  const [deleting, setDeleting] = useState(false)

  useEffect(() => dialog.current!.showModal(), [])

  const recipe = recipes.find((r) => r.id === id)
  const run = useMemo(() => recipe && runRecipe(table, recipe, off, swaps), [table, recipe, off, swaps])
  const preview = useMemo(() => (recipe && run?.output ? previewText(run.output, recipe.format, recipe.options) : ''), [recipe, run])
  const info = FORMATS.find((f) => f.id === recipe?.format)

  const choose = (next: string | undefined) => {
    setId(next)
    setOff([])
    setSwaps({})
    setDeleting(false)
    setStatus('')
  }
  const finish = async (work: Promise<string>) => {
    setStatus(await work)
    setTimeout(() => setStatus(''), 2500)
  }
  const remove = () => {
    try {
      deleteRecipe(id!)
    } catch {
      setStatus('The browser refused to delete it.')
      return
    }
    const rest = loadRecipes()
    setRecipes(rest)
    choose(rest[0]?.id)
  }
  const { format, options, name } = recipe ?? {}
  // Settled columns stay listed, so a choice can be changed.
  const asked = [...new Set([...Object.keys(swaps), ...(run?.problems.map((p) => p.column) ?? [])])].map((column) => ({ column, problem: run?.problems.find((p) => p.column === column) }))

  return (
    <dialog ref={dialog} className="convert" aria-labelledby="recipes-title" onClose={onClose}>
      <header>
        <h2 id="recipes-title">Recipes</h2>
        <span className="recipe-on">Running on {fileName}, {sheetName}</span>
        <button className="icon" aria-label="Close" onClick={() => dialog.current!.close()}>
          <Icon name="close" />
        </button>
      </header>
      {!recipe || !run || !format || !options || !name ? (
        <div className="recipes-empty">
          <h3>No recipes yet</h3>
          <p>A recipe remembers your clean-up steps, filters, columns, names and format, so you can repeat them on another file. Set up a selection, press Convert, then “Save as recipe”.</p>
        </div>
      ) : (
        <div className="convert-body">
          <nav className="fields recipe-list" aria-label="Saved recipes">
            {recipes.map((r) => (
              <button key={r.id} aria-current={r.id === id ? 'true' : undefined} onClick={() => choose(r.id)}>
                <strong>{r.name}</strong>
                <span>
                  {r.cleanup.length > 0 && `${plural(r.cleanup.length, 'clean-up step')}, `}
                  {plural(r.fields.length, 'column')} to {FORMATS.find((f) => f.id === r.format)!.label}
                </span>
              </button>
            ))}
          </nav>
          <section className="output" aria-label="Recipe">
            <ol className="steps">
              <li>
                <span className="step-name">Start with {sheetName}</span>
                <span>{plural(table.rowCount, 'row')}</span>
              </li>
              {run.steps.map((s) => (
                <li key={s.id} className={s.off ? 'off' : ''}>
                  <label className="step-name">
                    <input type="checkbox" checked={!s.off} onChange={() => setOff(s.off ? off.filter((x) => x !== s.id) : [...off, s.id])} />
                    <span>
                      {s.label}
                      {s.note && <small className="step-note">{s.note}</small>}
                    </span>
                  </label>
                  <span>{s.off ? 'Skipped' : plural(s.rows, 'row')}</span>
                </li>
              ))}
            </ol>
            {asked.length > 0 && (
              <div className="asks" role="group" aria-label="Columns to settle">
                <strong>{run.problems.length ? 'This sheet does not match the recipe. Choose what to use:' : 'Using these stand-ins:'}</strong>
                {asked.map(({ column, problem }) => (
                  <label key={column}>
                    <span>
                      {column} {problem?.reason === 'text' ? 'holds text here, not numbers or dates' : problem ? 'is missing' : ''}
                    </span>
                    <select
                      value={problem || !Object.hasOwn(swaps, column) ? '' : swaps[column] === null ? 'none' : String(swaps[column])}
                      onChange={(e) => {
                        const { [column]: _, ...rest } = swaps
                        setSwaps(e.target.value === '' ? rest : { ...rest, [column]: e.target.value === 'none' ? null : Number(e.target.value) })
                      }}
                    >
                      <option value="">Choose…</option>
                      <option value="none">Leave it out</option>
                      {table.columns.map((c, i) => (
                        <option key={c.name} value={i}>
                          Use {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            )}
            <pre tabIndex={0} aria-label="Preview">
              {preview || (run.problems.length ? 'Settle the columns above to see the result.' : run.cols.length ? 'No rows are left. Untick a step to see where they went.' : 'No columns are left.')}
            </pre>
            <footer>
              <span role="status">{status || (run.output ? `${plural(run.output.rowCount, 'row')}, ${plural(run.output.columns.length, 'column')}` : '')}</span>
              {deleting ? (
                <>
                  <button className="link" onClick={() => setDeleting(false)}>
                    Keep it
                  </button>
                  <button className="outline" onClick={remove}>
                    Delete “{name}”
                  </button>
                </>
              ) : (
                <button className="link" onClick={() => setDeleting(true)}>
                  Delete recipe
                </button>
              )}
              <button
                className="outline"
                disabled={!run.output}
                onClick={() => {
                  onShow(run.view, run.cleanup)
                  dialog.current!.close()
                }}
              >
                Show in sheet
              </button>
              {format !== 'excel' && (
                <button className="outline" disabled={!run.output} onClick={() => finish(copyTable(run.output!, format, options))}>
                  Copy
                </button>
              )}
              <button className="solid" disabled={!run.output} onClick={() => finish(downloadTable(run.output!, format, options, name))}>
                Download .{info!.ext}
              </button>
            </footer>
          </section>
        </div>
      )}
    </dialog>
  )
}
