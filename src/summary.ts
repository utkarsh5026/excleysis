import { build, percentText, redraw, tidy } from './clean'
import { compare, extract, isPercent, textAt, type Column, type Kind, type Table, type Value } from './table'

export type How = 'group' | 'sum' | 'average' | 'min' | 'max' | 'count' | 'different'

export const HOWS: Record<How, string> = { group: 'Group by', sum: 'Sum', average: 'Average', min: 'Smallest', max: 'Largest', count: 'Count filled', different: 'Count different' }

/** Adding up dates or words means nothing, so those columns only offer what does. */
export function howsFor(kind: Kind): How[] {
  if (kind === 'number') return ['group', 'sum', 'average', 'min', 'max', 'count', 'different']
  return kind === 'date' ? ['group', 'min', 'max', 'count', 'different'] : ['group', 'count', 'different']
}

function measureColumn(c: Column, how: Exclude<How, 'group'>, groups: number[][]): Column {
  const name = { sum: 'Sum of', average: 'Average of', min: 'Smallest', max: 'Largest', count: 'Filled', different: 'Different' }[how] + ` ${c.name}`
  if (how === 'count' || how === 'different') {
    const values = groups.map((rows) => {
      const filled = rows.map((r) => textAt(c, r)).filter((t) => t.trim())
      return how === 'count' ? filled.length : new Set(filled).size
    })
    return build(name, { values, text: null, format: null })
  }
  // An amount already on the sheet shows how new ones should look, such as "$1,200.50".
  // The longest one is most likely to show thousands separators.
  const sample = c.text?.reduce<string | null>((best, t, r) => (t !== null && Number(c.values[r]) > 0 && t.length > (best?.length ?? 0) ? t : best), null) ?? null
  const draw = (n: number) => {
    const short = how === 'average' ? +n.toFixed(isPercent(c) ? 4 : 2) : n
    if (isPercent(c)) return percentText(short)
    const like = redraw(sample, Math.abs(short), true)
    return like === null ? (short === n ? null : String(short)) : short < 0 ? `-${like}` : like
  }
  const values: Value[] = []
  const text: (string | null)[] = []
  for (const rows of groups) {
    const filled = rows.filter((r) => typeof c.values[r] === 'number')
    const at = (r: number) => c.values[r] as number
    if (!filled.length) {
      values.push(null)
      text.push(null)
    } else if (how === 'min' || how === 'max') {
      const best = filled.reduce((a, b) => (how === 'min' ? at(b) < at(a) : at(b) > at(a)) ? b : a)
      values.push(at(best))
      text.push(c.text?.[best] ?? null)
    } else {
      const sum = filled.reduce((n, r) => n + at(r), 0)
      const n = tidy(how === 'sum' ? sum : sum / filled.length)
      values.push(n)
      text.push(draw(n))
    }
  }
  return build(name, { values, text, format: c.format })
}

/** One row per combination of the grouping columns, or a single total row when there are none. */
export function summarize(table: Table, rows: number[], uses: { col: number; how: How }[]): Table {
  const by = uses.filter((u) => u.how === 'group').map((u) => u.col)
  const found = new Map<string, number[]>()
  for (const r of rows) {
    const key = JSON.stringify(by.map((c) => table.columns[c].values[r]))
    const group = found.get(key)
    if (group) group.push(r)
    else found.set(key, [r])
  }
  const groups = [...found.values()].sort((a, b) => {
    for (const c of by) {
      const [x, y] = [table.columns[c].values[a[0]], table.columns[c].values[b[0]]]
      // Blanks go last, as when sorting the sheet.
      const order = x === null || y === null ? Number(x === null) - Number(y === null) : compare(x, y)
      if (order) return order
    }
    return 0
  })
  const labels = extract(table, by, groups.map((g) => g[0]))
  const measures = uses.flatMap((u) => (u.how === 'group' ? [] : [measureColumn(table.columns[u.col], u.how, groups)]))
  const count = build('Rows', { values: groups.map((g) => g.length), text: null, format: null })
  return { ...labels, columns: [...labels.columns, count, ...measures] }
}
