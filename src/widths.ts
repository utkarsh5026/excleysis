/** Column widths set by hand, by column name. A name survives cleaning and Undo, which can add or remove columns. */
export type Widths = Record<string, number>

const MIN = 48
const MAX = 2000
/** Fitting stops here, so one long note cannot push the other columns away. Dragging can still go wider. */
const FIT_MAX = 640

export const clampWidth = (width: number) => Math.round(Math.min(MAX, Math.max(MIN, width)))

/**
 * Where each column starts, then where the last one ends.
 * Spare room is shared out so a narrow table still fills the screen. Columns sized by hand keep exactly that size,
 * and do not change the share of the others, so nothing else changes size while one is dragged.
 */
export function layOut(columns: { name: string; width: number }[], sized: Widths, start: number, room: number): number[] {
  const natural = columns.reduce((n, c) => n + c.width, 0)
  const stretch = Math.min(1.8, Math.max(1, (room - start) / (natural || 1)))
  const out = [start]
  for (const c of columns) out.push(out[out.length - 1] + (Object.hasOwn(sized, c.name) ? sized[c.name] : Math.floor(c.width * stretch)))
  return out
}

/** The width that shows every text in full. `measure` gives the drawn width of one text; `padding` is the space around it. */
export function fitWidth(least: number, texts: Iterable<string>, measure: (text: string) => number, padding: number): number {
  let width = least
  for (const text of texts) {
    if (width >= FIT_MAX) break
    if (text) width = Math.max(width, measure(text) + padding)
  }
  return clampWidth(Math.min(FIT_MAX, Math.ceil(width)))
}
