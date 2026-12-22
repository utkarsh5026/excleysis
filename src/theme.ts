import { useSyncExternalStore } from 'react'

/** 'system' follows the device; 'light' and 'dark' are the reader's own pick. */
export type Theme = 'system' | 'light' | 'dark'

// public/theme.js reads the same key before the page draws, so keep the two in step.
export const THEME_KEY = 'excleysis-theme'
export const THEME_LABEL: Record<Theme, string> = { system: 'Match system', light: 'Light', dark: 'Dark' }

export const parseTheme = (value: unknown): Theme => (value === 'light' || value === 'dark' ? value : 'system')

/** The next theme on each press. The first press always changes what is on screen. */
export function nextTheme(theme: Theme, systemDark: boolean): Theme {
  const order: Theme[] = systemDark ? ['system', 'light', 'dark'] : ['system', 'dark', 'light']
  return order[(order.indexOf(theme) + 1) % order.length]
}

/** The theme on the page right now, as public/theme.js or the last press left it. */
export const currentTheme = (): Theme => parseTheme(document.documentElement.dataset.theme)

export function savedTheme(): Theme {
  try {
    return parseTheme(localStorage.getItem(THEME_KEY))
  } catch {
    return 'system'
  }
}

export function setTheme(theme: Theme) {
  const root = document.documentElement
  if (theme === 'system') delete root.dataset.theme
  else root.dataset.theme = theme
  try {
    if (theme === 'system') localStorage.removeItem(THEME_KEY)
    else localStorage.setItem(THEME_KEY, theme)
  } catch {
    // Storage can be off in private windows; the theme still applies until the page closes.
  }
}

const darkQuery = () => matchMedia('(prefers-color-scheme: dark)')
const watchSystem = (change: () => void) => {
  const query = darkQuery()
  query.addEventListener('change', change)
  return () => query.removeEventListener('change', change)
}

/** Whether the device asks for dark, updated live when it changes. */
export const useSystemDark = () => useSyncExternalStore(watchSystem, () => darkQuery().matches)
