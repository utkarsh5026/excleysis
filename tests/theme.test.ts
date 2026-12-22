import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { nextTheme, parseTheme, THEME_KEY } from '../src/theme'

describe('theme', () => {
  it('reads only known themes back from storage', () => {
    expect(parseTheme('light')).toBe('light')
    expect(parseTheme('dark')).toBe('dark')
    for (const junk of [null, undefined, '', 'Dark', 'blue', 1]) expect(parseTheme(junk)).toBe('system')
  })

  it('changes what is on screen with the first press, then comes back to the system theme', () => {
    expect([nextTheme('system', false), nextTheme('dark', false), nextTheme('light', false)]).toEqual(['dark', 'light', 'system'])
    expect([nextTheme('system', true), nextTheme('light', true), nextTheme('dark', true)]).toEqual(['light', 'dark', 'system'])
  })

  it('uses the same storage key as the script that runs before the page draws', () => {
    expect(readFileSync(new URL('../public/theme.js', import.meta.url), 'utf8')).toContain(`'${THEME_KEY}'`)
  })

  it('defines the same dark colors for the system setting and for a picked dark theme', () => {
    const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
    const block = (selector: string) => {
      const start = css.indexOf(selector)
      expect(start).toBeGreaterThan(-1)
      return css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start)).replace(/\s+/g, ' ').trim()
    }
    const system = block(":root:not([data-theme='light'])")
    expect(system).toContain('--bg:')
    expect(block(":root[data-theme='dark']")).toBe(system)
  })
})
