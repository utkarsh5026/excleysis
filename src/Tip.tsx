import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { isClipped, placeBy } from './popup'

interface Shown {
  el: HTMLElement
  text: string
  /** Set for a sheet cell: its column and row. */
  from?: string
  /** Long text gets a wider box than a hint. */
  full: boolean
}

// The card fades out after a few lines, so there is no use in laying out more than this.
const MOST = 1500

/** What to show for the element under the pointer: hidden text first, or else its hint. */
function find(target: EventTarget | null): Shown | null {
  if (!(target instanceof Element)) return null
  const full = target.closest<HTMLElement>('[data-full]')
  if (full && isClipped(full)) return { el: full, text: full.textContent!.trim().slice(0, MOST), from: full.dataset.from, full: true }
  const hint = target.closest<HTMLElement>('[data-tip]')
  return hint && { el: hint, text: hint.dataset.tip!, full: false }
}

/**
 * One hover card for the whole page, in place of the browser's own tooltips.
 * `data-tip="…"` gives an element a hint; `data-full` shows the element's own text whenever some of it is cut off.
 */
export function Tip() {
  const box = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState<Shown | null>(null)

  useEffect(() => {
    let over: HTMLElement | null = null
    let timer = 0
    let tabbed = false
    const hide = () => {
      clearTimeout(timer)
      setShown(null)
    }
    const show = (next: Shown | null, wait: number) => {
      if ((next?.el ?? null) === over) return
      over = next?.el ?? null
      hide()
      if (next) timer = window.setTimeout(() => next.el.isConnected && setShown(next), wait)
    }
    const enter = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      const next = find(e.target)
      show(next, next?.full ? 300 : 700)
    }
    const leave = () => show(null, 0)
    const key = (e: KeyboardEvent) => {
      tabbed = e.key === 'Tab'
      hide()
    }
    // Only when tabbing: focus also moves when a panel closes, and a card then would be in the way.
    const focus = (e: FocusEvent) => tabbed && show(find(e.target), 0)
    const listen: [EventTarget, string, EventListener][] = [
      [document, 'pointerover', enter as EventListener],
      [document.documentElement, 'pointerleave', leave],
      [document, 'pointerdown', hide],
      [document, 'keydown', key as EventListener],
      [document, 'focusin', focus as EventListener],
      [document, 'scroll', leave],
    ]
    for (const [on, type, fn] of listen) on.addEventListener(type, fn, true)
    return () => {
      clearTimeout(timer)
      for (const [on, type, fn] of listen) on.removeEventListener(type, fn, true)
    }
  }, [])

  // As a popover it also draws above open dialogs.
  useLayoutEffect(() => {
    if (!shown) return
    const el = box.current!
    el.showPopover()
    placeBy(el, shown.el.getBoundingClientRect())
    shown.el.setAttribute('aria-describedby', 'tip')
    return () => {
      shown.el.removeAttribute('aria-describedby')
      el.hidePopover()
    }
  }, [shown])

  return (
    <div ref={box} id="tip" role="tooltip" popover="manual" className={`tip ${shown?.full ? 'full' : ''}`}>
      {shown?.from && <strong>{shown.from}</strong>}
      <p>{shown?.text}</p>
      {shown?.from && <small>Click to read it all or copy it</small>}
    </div>
  )
}
