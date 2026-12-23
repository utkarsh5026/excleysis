import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from 'react'
import { slotAt } from './order'

/** How far the pointer travels before a press on a name becomes a drag. */
const SLACK = 5
/** Dragging this close to a side scrolls the sheet that way. */
const NEAR = 48

/**
 * Lets a column be dragged by its name. The handlers go on the whole heading row, because the heading itself
 * leaves the page when the sheet scrolls away from it. Touch is left alone, since there a drag scrolls the sheet.
 */
export function useColumnMove(box: RefObject<HTMLElement | null>, cols: number[], lefts: number[], frozen: number, onMove: (col: number, slot: number) => void) {
  const label = useRef<HTMLDivElement>(null)
  const press = useRef<{ col: number; startX: number; startY: number; x: number; y: number } | null>(null)
  const dragged = useRef(false)
  const [col, setCol] = useState<number | null>(null)
  const [slot, setSlot] = useState(0)
  const [scrolled, setScrolled] = useState(0)

  const slotNow = () => {
    const el = box.current!
    const x = Math.max(lefts[0], Math.min(el.clientWidth, press.current!.x - el.getBoundingClientRect().left))
    // Frozen columns do not move with the scrolling.
    return slotAt(lefts, x < lefts[frozen] ? x : x + el.scrollLeft)
  }
  const stop = () => {
    press.current = null
    setCol(null)
  }

  useEffect(() => {
    if (col === null) return
    let frame = 0
    const step = () => {
      const p = press.current
      if (!p) return
      const el = box.current!
      const edge = el.getBoundingClientRect()
      const over = p.x - (edge.left + el.clientWidth - NEAR)
      const side = edge.left + lefts[frozen]
      const under = side + NEAR - p.x
      if (over > 0) el.scrollLeft += Math.min(24, 2 + over / 4)
      // Over frozen columns the sheet holds still, so a column can be dropped among them.
      else if (under > 0 && !(frozen && p.x < side)) el.scrollLeft -= Math.min(24, 2 + under / 4)
      label.current!.style.transform = `translate(${p.x + 12}px, ${p.y + 14}px)`
      setSlot(slotNow())
      setScrolled(el.scrollLeft)
      frame = requestAnimationFrame(step)
    }
    step()
    const key = (e: KeyboardEvent) => e.key === 'Escape' && stop()
    window.addEventListener('keydown', key)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('keydown', key)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [col, lefts, frozen])

  const from = col === null ? -1 : cols.indexOf(col)
  return {
    /** The column being dragged, or null. */
    col,
    /** Where the drop line goes, or null when letting go would change nothing. */
    line: from < 0 || slot === from || slot === from + 1 ? null : lefts[slot] + (frozen && slot <= frozen ? scrolled : 0),
    label,
    handlers: {
      onPointerDown: (e: PointerEvent) => {
        dragged.current = false
        const name = (e.target as Element).closest<HTMLElement>('.head-name')
        if (!name || e.button !== 0 || e.pointerType === 'touch') return
        press.current = { col: Number(name.dataset.col), startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY }
      },
      onPointerMove: (e: PointerEvent) => {
        const p = press.current
        if (!p) return
        // The button was let go outside the headings before the drag began.
        if (!e.buttons) return stop()
        p.x = e.clientX
        p.y = e.clientY
        if (dragged.current || Math.hypot(p.x - p.startX, p.y - p.startY) < SLACK) return
        dragged.current = true
        e.currentTarget.setPointerCapture(e.pointerId)
        setCol(p.col)
      },
      onPointerUp: (e: PointerEvent) => {
        const p = press.current
        if (!p) return
        if (dragged.current) {
          p.x = e.clientX
          onMove(p.col, slotNow())
        }
        stop()
      },
      onLostPointerCapture: () => press.current && dragged.current && stop(),
      // The click that ends a drag must not also highlight the column.
      onClickCapture: (e: MouseEvent) => {
        // A click with no count comes from the keyboard.
        if (!dragged.current || !e.detail) return
        dragged.current = false
        e.stopPropagation()
      },
    },
  }
}
