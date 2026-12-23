/** What is on screen: the tabs shown side by side, and the one that clicking a sheet name changes. */
export interface Shown {
  panes: number[]
  /** Always one of `panes`, unless nothing is open yet. */
  active: number
}

export const MAX_PANES = 4
/** Narrower than this, a sheet's buttons take more room than its cells. */
const MIN_WIDTH = 480

/** Puts a tab in the pane being used, or moves to its pane if it is already on screen. */
export function showTab({ panes, active }: Shown, id: number): Shown {
  if (panes.includes(id)) return { panes, active: id }
  return { panes: panes.length ? panes.map((p) => (p === active ? id : p)) : [id], active: id }
}

/** Adds a pane for a tab, leaving the one being used alone. */
export function addBeside(shown: Shown, id: number): Shown {
  if (!shown.panes.length) return showTab(shown, id)
  return shown.panes.includes(id) || shown.panes.length >= MAX_PANES ? shown : { ...shown, panes: [...shown.panes, id] }
}

/** Takes tabs off the screen. `fallback` is shown if that leaves nothing. */
export function remove({ panes, active }: Shown, gone: number[], fallback: number): Shown {
  const left = panes.filter((p) => !gone.includes(p))
  if (!left.length) left.push(fallback)
  return { panes: left, active: left.includes(active) ? active : left[0] }
}

/** Which tabs to compare with the one in use: one from each other file, or the next sheet when only one file is open. */
export function companions(tabs: { id: number; book: number; table: unknown }[], active: number): number[] {
  const at = tabs.findIndex((t) => t.id === active)
  const books = [...new Set(tabs.map((t) => t.book))].filter((b) => b !== tabs[at].book)
  // A sheet that was opened before is the likelier one to want again.
  const others = books.map((b) => (tabs.find((t) => t.book === b && t.table) ?? tabs.find((t) => t.book === b)!).id)
  if (!others.length && tabs.length > 1) others.push(tabs[(at + 1) % tabs.length].id)
  return others.slice(0, MAX_PANES - 1)
}

/** How many panes go in a row. The rest go underneath. */
export function paneColumns(count: number, width: number): number {
  const fit = Math.max(1, Math.floor(width / MIN_WIDTH))
  return count <= fit ? count : Math.min(fit, 2)
}
