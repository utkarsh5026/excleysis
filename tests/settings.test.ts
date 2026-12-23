import { describe, expect, it } from 'vitest'
import { defaults, layoutOf, parseSettings } from '../src/settings'

describe('settings', () => {
  it('reads saved settings back', () => {
    const saved = { ...defaults, spacing: 'roomy', freeze: '2', stripes: true }
    expect(parseSettings(JSON.stringify(saved))).toEqual(saved)
  })

  it('keeps what it knows and uses the default for the rest', () => {
    expect(parseSettings('{"size":"large","spacing":"huge","lines":2,"gridlines":"toString","stripes":"yes","old":1}')).toEqual({ ...defaults, size: 'large' })
    for (const junk of [null, '', 'nope', 'null', '3', '[]']) expect(parseSettings(junk)).toEqual(defaults)
  })

  it('makes rows taller for more space, bigger text and more lines', () => {
    const height = (change: object) => layoutOf({ ...defaults, ...change }).rowHeight
    expect([height({ spacing: 'tight' }), height({}), height({ lines: '3' })]).toEqual([27, 37, 77])
    // Rows that fit their text start from the height of one line.
    expect(layoutOf({ ...defaults, lines: 'all' })).toMatchObject({ fit: true, rowHeight: 37 })
    expect(height({ spacing: 'extra' })).toBeGreaterThan(height({ spacing: 'roomy' }))
    expect(height({ size: 'large' })).toBeGreaterThan(height({}))
  })
})
