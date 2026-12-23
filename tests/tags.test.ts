import { describe, expect, it } from 'vitest'
import { summarise, tagColor, type Column, type Value } from '../src/table'

const column = (values: Value[]): Column => {
  const part = { name: 'Status', kind: 'text' as const, values, text: null, format: null }
  return { ...part, summary: summarise(part), width: 100 }
}

describe('tag colors', () => {
  it('colors a few short repeated values, most common first', () => {
    const c = column(['Open', 'Closed', 'Closed', null])
    expect(c.summary.tags).toEqual(['Closed', 'Open'])
    expect(tagColor(c, 'Open')).toBe('var(--c1)')
    expect(tagColor(c, '')).toBeUndefined()
  })

  it('leaves unique, long, single and many-valued columns plain', () => {
    const many = Array.from({ length: 18 }, (_, i) => `v${i % 9}`)
    for (const values of [['a', 'b', 'c'], ['x'.repeat(30), 'y', 'y'], ['a', 'a'], many]) expect(column(values).summary.tags).toBeUndefined()
  })
})
