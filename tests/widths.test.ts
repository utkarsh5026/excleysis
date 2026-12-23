import { describe, expect, it } from 'vitest'
import { clampWidth, fitWidth, layOut } from '../src/widths'

const columns = [
  { name: 'a', width: 100 },
  { name: 'b', width: 100 },
]

describe('layOut', () => {
  it('shares out spare room up to a limit, and never squeezes', () => {
    expect(layOut(columns, {}, 50, 350)).toEqual([50, 200, 350])
    expect(layOut(columns, {}, 50, 5000)).toEqual([50, 230, 410])
    expect(layOut(columns, {}, 50, 100)).toEqual([50, 150, 250])
  })

  it('keeps a hand-set width exactly and leaves the others alone', () => {
    expect(layOut(columns, { a: 77 }, 50, 350)).toEqual([50, 127, 277])
  })

  it('is not confused by a column named like a built-in property', () => {
    expect(layOut([{ name: 'constructor', width: 100 }], {}, 0, 100)).toEqual([0, 100])
  })
})

it('fits the widest text, within limits', () => {
  const measure = (t: string) => t.length * 10
  expect(fitWidth(80, ['abc', '', 'abcdefghij'], measure, 24)).toBe(124)
  expect(fitWidth(200, ['abc'], measure, 24)).toBe(200)
  expect(fitWidth(80, ['x'.repeat(5000)], measure, 24)).toBe(640)
  expect([clampWidth(-5), clampWidth(99.6), clampWidth(1e9)]).toEqual([48, 100, 2000])
})
