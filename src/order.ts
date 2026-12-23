/** Column indexes in the order to show them. `order` lists names, so it survives Undo; columns it does not mention go last. */
export function arrange(columns: { name: string }[], order: string[]): number[] {
  const place = new Map(order.map((name, i) => [name, i]))
  const at = (i: number) => place.get(columns[i].name) ?? order.length
  return columns.map((_, i) => i).sort((a, b) => at(a) - at(b) || a - b)
}

/**
 * Moves `col` within `all` to the gap `slot` between the columns in view: 0 is before the first of them.
 * Columns that are hidden stay where they are.
 */
export function moveColumn(all: number[], shown: number[], col: number, slot: number): number[] {
  const from = shown.indexOf(col)
  if (slot === from || slot === from + 1) return all
  const rest = all.filter((c) => c !== col)
  const at = slot < shown.length ? rest.indexOf(shown[slot]) : rest.indexOf(shown[shown.length - 1]) + 1
  return rest.toSpliced(at, 0, col)
}

/** The gap nearest to `x`, given where each column starts and where the last one ends. */
export function slotAt(lefts: number[], x: number): number {
  let slot = 0
  while (slot < lefts.length - 1 && x > (lefts[slot] + lefts[slot + 1]) / 2) slot++
  return slot
}
