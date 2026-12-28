import { useRef } from 'react'

/** How long to wait for a second click before copying, so that selecting a column leaves the clipboard alone. */
const WAIT = 250

/**
 * One click on a column's name copies it, and a double click selects it.
 * `count` is the click's `detail`: 0 from the keyboard, then 1, 2, 3… for quick clicks in one place.
 */
export function useColumnClick(onCopy: (col: number) => void, onSelect: (col: number) => void) {
  const waiting = useRef<{ col: number; timer: number } | null>(null)
  return (col: number, count: number) => {
    const before = waiting.current
    clearTimeout(before?.timer)
    waiting.current = null
    if (count === 0) return onCopy(col)
    // Some touch screens count every tap as a first one, so a tap soon after another also makes a pair.
    if (count === 2 || before?.col === col) return onSelect(col)
    if (count > 2) return
    const timer = window.setTimeout(() => {
      waiting.current = null
      onCopy(col)
    }, WAIT)
    waiting.current = { col, timer }
  }
}
