import { describe, expect, it } from 'vitest'
import { windowOf } from '../src/scroll'

describe('windowOf', () => {
  it('draws only what is on screen, plus a few spare', () => {
    const w = windowOf(1000, 40, 400, 4000)
    expect([w.length, w.first, w.last, w.at(100)]).toEqual([40_000, 96, 114, 4000])
  })

  it('draws everything when it all fits, or nothing when there is nothing', () => {
    expect(windowOf(3, 40, 400, 0)).toMatchObject({ length: 120, first: 0, last: 3 })
    expect(windowOf(0, 40, 400, 0)).toMatchObject({ length: 0, first: 0, last: 0 })
  })

  it('reaches both ends when the real length is more than a browser allows', () => {
    const count = 1_000_000
    const start = windowOf(count, 240, 1000, 0)
    expect([start.first, start.at(0)]).toEqual([0, 0])
    const end = windowOf(count, 240, 1000, start.length - 1000)
    expect(end.length).toBeLessThan(count * 240)
    expect(end.last).toBe(count)
    expect(end.at(count)).toBeCloseTo(end.length, 3)
  })

  it('places items of different sizes, and finds its way back to one', () => {
    const starts = Float64Array.from({ length: 101 }, (_, i) => i * 40 + Math.floor(i / 2) * 60)
    const w = windowOf(100, starts, 400, 3520)
    expect([w.length, w.first, w.last, w.at(50), w.sizeOf(50), w.sizeOf(51)]).toEqual([7000, 46, 60, 3500, 40, 100])
    expect([w.place, w.scrollTo(w.place), w.scrollTo(51.5)]).toEqual([50.5, 3520, 3590])
    expect(windowOf(0, new Float64Array(1), 400, 0)).toMatchObject({ length: 0, first: 0, last: 0 })
  })
})
